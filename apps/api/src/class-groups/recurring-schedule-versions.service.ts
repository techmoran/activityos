import { Optional } from '@nestjs/common';
import { SchedulingSafetyService, schedulingTransaction } from './scheduling-safety.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getCalendarDates, getTodayInTimezone } from '../class-sessions/session-time';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CalculateOccurrencesQueryDto, CreateRecurringScheduleVersionDto } from './dto/create-recurring-schedule-version.dto';
import { calculateOccurrences } from './recurrence-calculator';
import { normalizeRecurrenceRule } from './recurrence-rule';

const versionSelect = {
  id: true,
  scheduleId: true,
  organizationId: true,
  classGroupId: true,
  timezoneVersionId: true,
  effectiveFrom: true,
  effectiveTo: true,
  anchorLocalDate: true,
  anchorProvenance: true,
  provenance: true,
  frequency: true,
  interval: true,
  pattern: true,
  weekdayMask: true,
  dayOfMonth: true,
  ordinal: true,
  weekday: true,
  startTime: true,
  endTime: true,
  ambiguousTimeResolution: true,
  createdAt: true
} satisfies Prisma.RecurringScheduleVersionSelect;

type ScheduleVersionRow = Prisma.RecurringScheduleVersionGetPayload<{ select: typeof versionSelect }>;

function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function toView(version: ScheduleVersionRow) {
  const { weekdayMask, effectiveFrom, effectiveTo, anchorLocalDate, ...fields } = version;
  const weekdays = weekdayMask === null
    ? []
    : Array.from({ length: 7 }, (_value, index) => index + 1).filter((weekday) => (weekdayMask & (1 << (weekday - 1))) !== 0);
  return {
    ...fields,
    effectiveFrom: dateOnly(effectiveFrom),
    effectiveTo: dateOnly(effectiveTo),
    anchorLocalDate: dateOnly(anchorLocalDate),
    weekdays
  };
}

@Injectable()
export class RecurringScheduleVersionsService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService,
    @Optional() private readonly schedulingSafety?: SchedulingSafetyService
  ) {}

  async list(classGroupId: string, scheduleId: string) {
    const organizationId = await this.demoOrganization.getId();
    const schedule = await this.prisma.recurringSchedule.findFirst({
      where: { id: scheduleId, classGroupId, organizationId },
      select: { id: true }
    });
    if (!schedule) throw new NotFoundException('Recurring schedule not found');

    const versions = await this.prisma.recurringScheduleVersion.findMany({
      where: { scheduleId, classGroupId, organizationId },
      orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
      select: versionSelect
    });
    return { data: { versions: versions.map(toView) } };
  }

  async calculate(classGroupId: string, scheduleId: string, versionId: string, query: CalculateOccurrencesQueryDto) {
    const organizationId = await this.demoOrganization.getId();
    const version = await this.prisma.recurringScheduleVersion.findFirst({
      where: { id: versionId, scheduleId, classGroupId, organizationId },
      include: { timezoneVersion: { select: { timezone: true } } }
    });
    if (!version) throw new NotFoundException('Recurring schedule version not found');
    try {
      getCalendarDates(query.fromDate, query.toDate, version.timezoneVersion.timezone, 56);
      const pauses = await this.prisma.recurringSchedulePause.findMany({
        where: {
          organizationId,
          classGroupId,
          scheduleId,
          cancelledAt: null,
          startsOn: { lte: this.toDatabaseDate(query.toDate) },
          OR: [{ endsBefore: null }, { endsBefore: { gt: this.toDatabaseDate(query.fromDate) } }]
        },
        orderBy: { startsOn: 'asc' },
        select: { id: true, startsOn: true, endsBefore: true }
      });
      const result = calculateOccurrences({
        frequency: version.frequency,
        pattern: version.pattern,
        interval: version.interval,
        weekdayMask: version.weekdayMask,
        dayOfMonth: version.dayOfMonth,
        ordinal: version.ordinal,
        weekday: version.weekday,
        anchorLocalDate: dateOnly(version.anchorLocalDate)!,
        effectiveFrom: dateOnly(version.effectiveFrom)!,
        effectiveTo: dateOnly(version.effectiveTo),
        startTime: version.startTime,
        endTime: version.endTime,
        ambiguousTimeResolution: version.ambiguousTimeResolution
      }, query.fromDate, query.toDate, version.timezoneVersion.timezone, pauses.map((pause) => ({
        id: pause.id,
        startsOn: dateOnly(pause.startsOn)!,
        endsBefore: dateOnly(pause.endsBefore)
      })));
      return {
        data: {
          versionId,
          timeZone: version.timezoneVersion.timezone,
          pauses: pauses.map((pause) => ({ id: pause.id, startsOn: dateOnly(pause.startsOn), endsBefore: dateOnly(pause.endsBefore) })),
          ...result
        }
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The recurrence could not be calculated.';
      const field = message.includes('timezone') ? 'timezone' : message.includes('toDate') ? 'toDate' : 'fromDate';
      throw this.validationError(field, message);
    }
  }

  async create(classGroupId: string, scheduleId: string, dto: CreateRecurringScheduleVersionDto) {
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.effectiveFrom].filter((value): value is string => !!value), async (tx) => {
      // Keep the established schedule-write lock order, then lock the stable
      // parent row. The parent lock serializes concurrent version transitions.
      const organization = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE
      `;
      if (organization.length === 0) throw new NotFoundException('Organization not found');

      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'class-group:' + classGroupId})) IS NULL
      `;

      const lockedSchedule = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "recurring_schedules"
        WHERE "id" = ${scheduleId}::uuid
          AND "class_group_id" = ${classGroupId}::uuid
          AND "organization_id" = ${organizationId}::uuid
          AND "archived_at" IS NULL
        FOR UPDATE
      `;
      if (lockedSchedule.length === 0) throw new NotFoundException('Recurring schedule not found');

      const group = await tx.classGroup.findFirst({
        where: { id: classGroupId, organizationId },
        select: { id: true, organization: { select: { timezone: true } } }
      });
      if (!group) throw new NotFoundException('Class group not found');

      this.validateDate(dto.effectiveFrom, 'effectiveFrom', group.organization.timezone);
      if (dto.anchorLocalDate) this.validateDate(dto.anchorLocalDate, 'anchorLocalDate', group.organization.timezone);
      if (dto.effectiveTo) this.validateDate(dto.effectiveTo, 'effectiveTo', group.organization.timezone);
      const today = getTodayInTimezone(group.organization.timezone);
      if (dto.effectiveFrom < today) {
        throw this.validationError('effectiveFrom', 'A new schedule version cannot be backdated before today in the organization timezone.');
      }
      if (dto.effectiveTo && dto.effectiveTo <= dto.effectiveFrom) {
        throw this.validationError('effectiveTo', 'effectiveTo must be later than effectiveFrom.');
      }
      if (dto.endTime <= dto.startTime) {
        throw this.validationError('endTime', 'End time must be later than start time.');
      }
      const recurrence = normalizeRecurrenceRule(dto);

      const timezoneVersions = await tx.organizationTimezoneVersion.findMany({
        where: { organizationId, effectiveTo: null },
        orderBy: { effectiveFrom: 'desc' },
        select: { id: true, timezone: true }
      });
      if (timezoneVersions.length !== 1 || timezoneVersions[0].timezone !== group.organization.timezone) {
        throw new ConflictException({
          message: 'Organization timezone history is inconsistent',
          fields: { timezone: 'Resolve the organization timezone version before editing this schedule.' }
        });
      }

      const history = await tx.recurringScheduleVersion.findMany({
        where: { scheduleId, classGroupId, organizationId },
        orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
        select: versionSelect
      });
      const openVersions = history.filter((version) => version.effectiveTo === null);
      if (openVersions.length > 1) {
        throw new ConflictException({ message: 'Recurring schedule version history is inconsistent' });
      }

      const previous = history.at(-1);
      const inheritedAnchor = previous ? dateOnly(previous.anchorLocalDate)! : undefined;
      const anchorLocalDate = dto.anchorLocalDate ?? inheritedAnchor;
      if (!anchorLocalDate) {
        throw this.validationError('anchorLocalDate', 'Provide an explicit recurrence anchor for the first provider-confirmed version.');
      }
      this.validateDate(anchorLocalDate, 'anchorLocalDate', group.organization.timezone);
      if (anchorLocalDate > dto.effectiveFrom) {
        throw this.validationError('anchorLocalDate', 'The recurrence anchor cannot be later than effectiveFrom.');
      }

      if (previous) {
        const previousFrom = dateOnly(previous.effectiveFrom)!;
        const previousTo = dateOnly(previous.effectiveTo);
        if (dto.effectiveFrom <= previousFrom) {
          throw this.validationError('effectiveFrom', 'A new version must begin after the most recent version start date.');
        }
        if (previousTo && dto.effectiveFrom < previousTo) {
          throw this.validationError('effectiveFrom', 'The new version overlaps the previous version.');
        }
        const anchorChanged = anchorLocalDate !== inheritedAnchor;
        if (previous.anchorProvenance === 'MIGRATION_INFERRED' && dto.confirmAnchor !== true) {
          throw this.validationError('confirmAnchor', 'Explicitly confirm the inferred legacy recurrence anchor before creating this version.');
        }
        if (anchorChanged && dto.resetAnchor !== true) {
          throw this.validationError('anchorLocalDate', 'Changing the recurrence anchor requires resetAnchor: true.');
        }
      }

      if (previous && previous.effectiveTo === null) {
        await tx.recurringScheduleVersion.update({
          where: { id: previous.id },
          data: { effectiveTo: this.toDatabaseDate(dto.effectiveFrom) }
        });
      }

      const version = await tx.recurringScheduleVersion.create({
        data: {
          scheduleId,
          organizationId,
          classGroupId,
          timezoneVersionId: timezoneVersions[0].id,
          effectiveFrom: this.toDatabaseDate(dto.effectiveFrom),
          effectiveTo: dto.effectiveTo ? this.toDatabaseDate(dto.effectiveTo) : null,
          anchorLocalDate: this.toDatabaseDate(anchorLocalDate),
          anchorProvenance: previous?.anchorProvenance === 'MIGRATION_INFERRED' || dto.confirmAnchor === true
            ? 'PROVIDER_CONFIRMED'
            : (previous?.anchorProvenance ?? 'PROVIDER_CONFIRMED'),
          provenance: 'PROVIDER_CREATED',
          frequency: recurrence.frequency,
          interval: recurrence.interval,
          pattern: recurrence.pattern,
          weekdayMask: recurrence.weekdayMask,
          dayOfMonth: recurrence.dayOfMonth,
          ordinal: recurrence.ordinal,
          weekday: recurrence.weekday,
          startTime: dto.startTime,
          endTime: dto.endTime,
          ambiguousTimeResolution: dto.ambiguousTimeResolution ?? 'EARLIER'
        },
        select: versionSelect
      });
      return { data: { version: toView(version) } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private validateDate(value: string, field: 'effectiveFrom' | 'effectiveTo' | 'anchorLocalDate', timezone: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw this.validationError(field, 'Use a valid YYYY-MM-DD calendar date.');
    }
    try {
      getCalendarDates(value, value, timezone, 1);
    } catch {
      throw this.validationError(field, 'Use a valid YYYY-MM-DD calendar date.');
    }
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private validationError(field: string, message: string) {
    return new BadRequestException({ message: 'Invalid recurring schedule version', fields: { [field]: message } });
  }
}
