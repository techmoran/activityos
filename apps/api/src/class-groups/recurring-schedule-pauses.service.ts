import { Optional } from '@nestjs/common';
import { SchedulingSafetyService, schedulingTransaction } from './scheduling-safety.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getCalendarDates, getTodayInTimezone } from '../class-sessions/session-time';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRecurringSchedulePauseDto, ResumeRecurringSchedulePauseDto } from './dto/recurring-schedule-pause.dto';

type PauseRow = Prisma.RecurringSchedulePauseGetPayload<Record<string, never>>;

function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function view(pause: PauseRow, today: string) {
  const startsOn = dateOnly(pause.startsOn)!;
  const endsBefore = dateOnly(pause.endsBefore);
  const status = pause.cancelledAt ? 'CANCELLED'
    : endsBefore && endsBefore <= today ? 'ENDED'
      : startsOn <= today ? 'ACTIVE' : 'UPCOMING';
  return { ...pause, startsOn, endsBefore, status };
}

@Injectable()
export class RecurringSchedulePausesService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService,
    @Optional() private readonly schedulingSafety?: SchedulingSafetyService
  ) {}

  async list(classGroupId: string, scheduleId: string) {
    const organizationId = await this.demoOrganization.getId();
    const schedule = await this.prisma.recurringSchedule.findFirst({
      where: { id: scheduleId, classGroupId, organizationId },
      select: { id: true, organization: { select: { timezone: true } } }
    });
    if (!schedule) throw new NotFoundException('Recurring schedule not found');
    const pauses = await this.prisma.recurringSchedulePause.findMany({
      where: { scheduleId, classGroupId, organizationId },
      orderBy: [{ startsOn: 'asc' }, { id: 'asc' }]
    });
    return { data: { pauses: pauses.map((pause) => view(pause, getTodayInTimezone(schedule.organization.timezone))) } };
  }

  async create(classGroupId: string, scheduleId: string, dto: CreateRecurringSchedulePauseDto) {
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.startsOn, dto.endsBefore].filter((value): value is string => !!value), async (tx) => {
      const { timezone } = await this.lockSchedule(tx, organizationId, classGroupId, scheduleId, true);
      this.validateDate(dto.startsOn, 'startsOn', timezone);
      if (dto.endsBefore) this.validateDate(dto.endsBefore, 'endsBefore', timezone);
      const today = getTodayInTimezone(timezone);
      if (dto.startsOn < today) throw this.validationError('startsOn', 'A pause cannot be backdated before today in the schedule timezone.');
      if (dto.endsBefore && dto.endsBefore <= dto.startsOn) {
        throw this.validationError('endsBefore', 'The planned resume date must be later than the pause start date.');
      }
      const startsOn = this.toDatabaseDate(dto.startsOn);
      const endsBefore = dto.endsBefore ? this.toDatabaseDate(dto.endsBefore) : null;
      const existing = await tx.recurringSchedulePause.findFirst({
        where: { organizationId, classGroupId, scheduleId, startsOn, endsBefore, cancelledAt: null }
      });
      if (existing) return { data: { pause: view(existing, today), created: false } };

      const overlaps = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "recurring_schedule_pauses"
        WHERE "organization_id" = ${organizationId}::uuid
          AND "class_group_id" = ${classGroupId}::uuid
          AND "schedule_id" = ${scheduleId}::uuid
          AND "cancelled_at" IS NULL
          AND daterange("starts_on", "ends_before", '[)') && daterange(${startsOn}::date, ${endsBefore}::date, '[)')
        LIMIT 1
      `;
      if (overlaps.length) {
        throw new ConflictException({ message: 'Pause overlaps an existing active or planned pause', fields: { startsOn: 'Choose dates outside the existing pause interval.' } });
      }
      try {
        const pause = await tx.recurringSchedulePause.create({
          data: { organizationId, classGroupId, scheduleId, startsOn, endsBefore }
        });
        return { data: { pause: view(pause, today), created: true } };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2004' || error.code === 'P2002')) {
          throw new ConflictException({ message: 'Pause overlaps an existing active or planned pause', fields: { startsOn: 'Choose dates outside the existing pause interval.' } });
        }
        throw error;
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async resume(classGroupId: string, scheduleId: string, pauseId: string, dto: ResumeRecurringSchedulePauseDto) {
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.resumedOn].filter((value): value is string => !!value), async (tx) => {
      const { timezone } = await this.lockSchedule(tx, organizationId, classGroupId, scheduleId, false);
      const pause = await tx.recurringSchedulePause.findFirst({ where: { id: pauseId, scheduleId, classGroupId, organizationId } });
      if (!pause) throw new NotFoundException('Recurring schedule pause not found');
      if (pause.cancelledAt) throw new ConflictException('A cancelled pause cannot be resumed. Create a new pause instead.');
      const resumedOn = dto.resumedOn ?? getTodayInTimezone(timezone);
      this.validateDate(resumedOn, 'resumedOn', timezone);
      const startsOn = dateOnly(pause.startsOn)!;
      const currentEnd = dateOnly(pause.endsBefore);
      if (resumedOn <= startsOn) {
        throw this.validationError('resumedOn', 'Resume must be later than the pause start. Cancel a pause that has not started.');
      }
      if (currentEnd) {
        if (resumedOn === currentEnd) return { data: { pause: view(pause, getTodayInTimezone(timezone)), resumed: false } };
        if (resumedOn > currentEnd) throw new ConflictException('This pause already has an earlier planned or recorded resume date.');
      }
      const updated = await tx.recurringSchedulePause.update({
        where: { id: pauseId },
        data: { endsBefore: this.toDatabaseDate(resumedOn) }
      });
      return { data: { pause: view(updated, getTodayInTimezone(timezone)), resumed: true } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async cancel(classGroupId: string, scheduleId: string, pauseId: string) {
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [], async (tx) => {
      const { timezone } = await this.lockSchedule(tx, organizationId, classGroupId, scheduleId, false);
      const pause = await tx.recurringSchedulePause.findFirst({ where: { id: pauseId, scheduleId, classGroupId, organizationId } });
      if (!pause) throw new NotFoundException('Recurring schedule pause not found');
      const today = getTodayInTimezone(timezone);
      if (pause.cancelledAt) return { data: { pause: view(pause, today), cancelled: false } };
      if (dateOnly(pause.startsOn)! <= today) throw new ConflictException('Only a pause that has not started can be cancelled. Resume an active pause instead.');
      const updated = await tx.recurringSchedulePause.update({ where: { id: pauseId }, data: { cancelledAt: new Date() } });
      return { data: { pause: view(updated, today), cancelled: true } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async lockSchedule(
    tx: Prisma.TransactionClient,
    organizationId: string,
    classGroupId: string,
    scheduleId: string,
    requireActive: boolean
  ): Promise<{ timezone: string }> {
    const organization = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE
    `;
    if (organization.length === 0) throw new NotFoundException('Organization not found');
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'class-group:' + classGroupId})) IS NULL
    `;
    const schedule = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "recurring_schedules"
      WHERE "id" = ${scheduleId}::uuid AND "class_group_id" = ${classGroupId}::uuid
        AND "organization_id" = ${organizationId}::uuid
        ${requireActive ? Prisma.sql`AND "archived_at" IS NULL` : Prisma.empty}
      FOR UPDATE
    `;
    if (!schedule.length) throw new NotFoundException('Recurring schedule not found');
    const result = await tx.recurringSchedule.findFirst({
      where: { id: scheduleId, classGroupId, organizationId },
      select: { organization: { select: { timezone: true } } }
    });
    if (!result) throw new NotFoundException('Recurring schedule not found');
    return { timezone: result.organization.timezone };
  }

  private validateDate(value: string, field: string, timezone: string) {
    try {
      getCalendarDates(value, value, timezone, 1);
    } catch {
      throw this.validationError(field, 'Use a valid YYYY-MM-DD calendar date in the schedule timezone.');
    }
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private validationError(field: string, message: string) {
    return new BadRequestException({ message: 'Invalid recurring schedule pause', fields: { [field]: message } });
  }
}
