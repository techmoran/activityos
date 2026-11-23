import { lockOrganizationRow } from '../common/organization-row-lock';
import { SchedulingSafetyService, schedulingTransaction, safetyEnabled } from './scheduling-safety.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ClassGroupStatus, Prisma, RecurrenceFrequency } from '@prisma/client';
import { getIsoWeekday, getTodayInTimezone } from '../class-sessions/session-time';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateClassGroupDto } from './dto/create-class-group.dto';
import { ListClassGroupsQueryDto } from './dto/list-class-groups-query.dto';
import { CreateRecurringScheduleDto, UpdateRecurringScheduleDto } from './dto/recurring-schedule.dto';
import { UpdateClassGroupDto } from './dto/update-class-group.dto';
import { normalizeRecurrenceRule } from './recurrence-rule';
import { ClassGroupInstructorAssignmentsService } from './class-group-instructor-assignments.service';
import { paginationSkip, withPagination } from '../common/pagination';

const ISO_WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const classGroupSelect = {
  id: true, name: true, description: true, capacity: true, status: true, instructorId: true,
  createdAt: true, updatedAt: true,
  instructor: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true } },
  organization: { select: { timezone: true } },
  recurringSchedules: { where: { archivedAt: null }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }], select: { id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } },
  _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } }
} satisfies Prisma.ClassGroupSelect;

function toClassGroupView<T extends { _count: { enrollments: number }; capacity: number }>(group: T) {
  const { _count, ...fields } = group;
  const activeEnrollmentCount = _count.enrollments;
  return { ...fields, activeEnrollmentCount, enrolledCount: activeEnrollmentCount, remainingCapacity: Math.max(0, group.capacity - activeEnrollmentCount), isFull: activeEnrollmentCount >= group.capacity };
}

@Injectable()
export class ClassGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demoOrganization: DemoOrganizationService,
    @Optional() private readonly instructorAssignments?: ClassGroupInstructorAssignmentsService,
    @Optional() private readonly schedulingSafety?: SchedulingSafetyService
  ) {}

  async list(query: Partial<ListClassGroupsQueryDto> = {}) {
    const organizationId = await this.demoOrganization.getId();
    await this.instructorAssignments?.synchronizeCurrentMirrors(organizationId);
    return this.paginatedGroupQuery(organizationId, query);
  }

  async lookup(query: Partial<ListClassGroupsQueryDto> = {}) {
    const organizationId = await this.demoOrganization.getId();
    return this.paginatedGroupQuery(organizationId, query);
  }

  private async paginatedGroupQuery(organizationId: string, query: Partial<ListClassGroupsQueryDto>) {
    const terms = query.search?.split(/\s+/).filter(Boolean) ?? [];
    const where: Prisma.ClassGroupWhereInput = {
      organizationId,
      status: query.status && query.status !== 'ALL' ? query.status as ClassGroupStatus : query.status === 'ALL' ? undefined : 'ACTIVE',
      ...(query.id ? { id: query.id } : {}),
      ...(query.instructorId ? { instructorId: query.instructorId } : {}),
      ...(terms.length ? { AND: terms.map((term) => ({ OR: [
        { name: { contains: term, mode: 'insensitive' as const } },
        { description: { contains: term, mode: 'insensitive' as const } },
        { instructor: { firstName: { contains: term, mode: 'insensitive' as const } } },
        { instructor: { lastName: { contains: term, mode: 'insensitive' as const } } },
        { instructor: { email: { contains: term, mode: 'insensitive' as const } } }
      ] })) } : {})
    };
    const orderBy: Prisma.ClassGroupOrderByWithRelationInput[] = query.sortBy === 'createdAt'
      ? [{ createdAt: query.sortOrder ?? 'asc' }, { id: 'asc' }]
      : [{ name: query.sortOrder ?? 'asc' }, { id: 'asc' }];
    const [rows, totalRecords] = await this.prisma.$transaction(async (tx) => Promise.all([
      tx.classGroup.findMany({ where, orderBy, skip: paginationSkip(query), take: query.pageSize ?? 25, select: classGroupSelect }),
      tx.classGroup.count({ where })
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const data = rows.map((group) => ({ ...toClassGroupView(group), archivedSchedules: [] }));
    // The shared query contains no extra lookup queries; lookup() also skips compatibility-mirror synchronization.
    return withPagination(data, totalRecords, query);
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
    await this.instructorAssignments?.synchronizeCurrentMirrors(organizationId, id);
    const [group, archivedSchedules] = await Promise.all([
      this.prisma.classGroup.findFirst({ where: { id, organizationId }, select: classGroupSelect }),
      this.prisma.recurringSchedule.findMany({
        where: { classGroupId: id, organizationId, archivedAt: { not: null } },
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        select: { id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true }
      })
    ]);
    if (!group) throw new NotFoundException('Class group not found');
    return { data: { ...toClassGroupView(group), archivedSchedules } };
  }

  async create(dto: CreateClassGroupDto) {
    const organizationId = await this.demoOrganization.getId();
    await this.assertActiveInstructor(dto.instructorId, organizationId);
    const group = this.instructorAssignments
      ? await schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [], async (tx) => {
          const created = await tx.classGroup.create({
            data: {
              organizationId, instructorId: dto.instructorId, name: dto.name,
              description: dto.description?.trim() || null, capacity: dto.capacity ?? 20, status: dto.status ?? 'ACTIVE'
            }, select: classGroupSelect
          });
          await this.instructorAssignments!.createInitialWithinTransaction(tx, organizationId, created.id, dto.instructorId, created.organization.timezone);
          return created;
        })
      : await this.prisma.classGroup.create({
          data: {
            organizationId, instructorId: dto.instructorId, name: dto.name,
            description: dto.description?.trim() || null, capacity: dto.capacity ?? 20, status: dto.status ?? 'ACTIVE'
          }, select: classGroupSelect
        });
    return { data: toClassGroupView(group) };
  }

  async update(id: string, dto: UpdateClassGroupDto) {
    const organizationId = await this.demoOrganization.getId();
    const data: Prisma.ClassGroupUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.description !== undefined) data.description = dto.description?.trim() || null;
    if (dto.capacity !== undefined) data.capacity = dto.capacity;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.instructorId !== undefined && !this.instructorAssignments) data.instructor = { connect: { id_organizationId: { id: dto.instructorId, organizationId } } };
    if (Object.keys(data).length === 0 && dto.instructorId === undefined) throw new BadRequestException('Provide at least one field to update');

    const group = await schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [], async (tx) => {
      await lockOrganizationRow(tx, organizationId);
      // Instructor reassignment shares schedule's lock order: advisory lock first, row lock second.
      // Future enrollment writes that can change the ACTIVE count must also lock this row
      // before changing enrollment state; see README's capacity locking invariant.
      if (dto.instructorId !== undefined) {
        await this.lockOrganizationSchedules(tx, organizationId);
        await this.lockClassGroupSchedule(tx, organizationId, id);
      }
      await this.lockClassGroupForCapacity(tx, organizationId, id);

      const current = await tx.classGroup.findFirst({
        where: { id, organizationId }, select: { id: true, instructorId: true }
      });
      if (!current) throw new NotFoundException('Class group not found');

      if (dto.capacity !== undefined) {
        const activeCount = await tx.enrollment.count({ where: { organizationId, classGroupId: id, status: 'ACTIVE' } });
        if (dto.capacity < activeCount) {
          throw new BadRequestException({ message: 'Capacity is below the current active enrollment count', fields: { capacity: `Capacity cannot be less than ${activeCount} active enrollments.` } });
        }
      }

      if (dto.instructorId !== undefined && dto.instructorId !== current.instructorId) {
        await this.assertActiveInstructor(dto.instructorId, organizationId, tx);
        await this.lockInstructorSchedule(tx, organizationId, dto.instructorId);
        const schedules = await tx.recurringSchedule.findMany({ where: { classGroupId: id, organizationId, archivedAt: null } });
        for (const schedule of schedules) {
          await this.assertNoScheduleConflict(organizationId, id, dto.instructorId, schedule.dayOfWeek, schedule.startTime, schedule.endTime, schedule.id, tx);
        }
        if (this.instructorAssignments) {
          const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
          if (!organization) throw new NotFoundException('Organization not found');
          await this.instructorAssignments.transitionWithinTransaction(tx, organizationId, id, {
            instructorId: dto.instructorId, effectiveFrom: getTodayInTimezone(organization.timezone)
          }, organization.timezone);
        }
      }

      if (Object.keys(data).length === 0) {
        return tx.classGroup.findFirstOrThrow({ where: { id, organizationId }, select: classGroupSelect });
      }
      return tx.classGroup.update({ where: { id_organizationId: { id, organizationId } }, data, select: classGroupSelect });
    });
    if (this.instructorAssignments) {
      await this.instructorAssignments.synchronizeCurrentMirrors(organizationId, id);
      const synchronized = await this.prisma.classGroup.findFirst({ where: { id, organizationId }, select: classGroupSelect });
      if (!synchronized) throw new NotFoundException('Class group not found');
      return { data: toClassGroupView(synchronized) };
    }
    return { data: toClassGroupView(group) };
  }

  async listSchedules(classGroupId: string) {
    const organizationId = await this.demoOrganization.getId();
    const data = await this.prisma.$transaction(async (tx) => {
      const group = await tx.classGroup.findFirst({ where: { id: classGroupId, organizationId }, select: { id: true, organization: { select: { timezone: true } } } });
      if (!group) throw new NotFoundException('Class group not found');
      const [schedules, archivedSchedules] = await Promise.all([
        tx.recurringSchedule.findMany({
          where: { classGroupId, organizationId, archivedAt: null }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
          select: { id: true, classGroupId: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true, createdAt: true, updatedAt: true }
        }),
        tx.recurringSchedule.findMany({
          where: { classGroupId, organizationId, archivedAt: { not: null } }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
          select: { id: true, classGroupId: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true, createdAt: true, updatedAt: true }
        })
      ]);
      return { timezone: group.organization.timezone, schedules, archivedSchedules };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { data };
  }

  async createSchedule(classGroupId: string, dto: CreateRecurringScheduleDto) {
    const organizationId = await this.demoOrganization.getId();
    if (!(this.schedulingSafety && safetyEnabled())) await this.instructorAssignments?.synchronizeCurrentMirrors(organizationId, classGroupId);
    this.validateTimeRange(dto.startTime, dto.endTime);
    const recurrence = normalizeRecurrenceRule(dto, dto.dayOfWeek);
    if (dto.dayOfWeek !== undefined && recurrence.frequency === RecurrenceFrequency.WEEKLY && !recurrence.weekdays.includes(dto.dayOfWeek)) {
      throw new BadRequestException({ message: 'Invalid recurring schedule', fields: { weekdays: 'Include the primary dayOfWeek in the selected weekdays.' } });
    }
    let schedule;
    try {
      schedule = await schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [], async (tx) => {
        await this.lockOrganizationSchedules(tx, organizationId);
        await this.lockClassGroupSchedule(tx, organizationId, classGroupId);
        const group = await this.getGroupForSchedule(classGroupId, organizationId, tx);
        await this.lockInstructorSchedule(tx, organizationId, group.instructorId);
        const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
        if (!organization) throw new NotFoundException('Organization not found');
        const timezoneHistory = await tx.organizationTimezoneVersion.findMany({
          where: { organizationId }, orderBy: { effectiveFrom: 'asc' }, select: { id: true, timezone: true, effectiveTo: true }
        });
        let timezoneVersion = timezoneHistory.filter((version) => version.effectiveTo === null);
        if (timezoneHistory.length === 0) {
          const instantRows = await tx.$queryRaw<Array<{ instant: Date }>>`SELECT clock_timestamp() AS "instant"`;
          if (!instantRows[0]?.instant) throw new ConflictException('Unable to establish the organization timezone baseline');
          const baseline = await tx.organizationTimezoneVersion.create({
            data: { organizationId, timezone: organization.timezone, effectiveFrom: instantRows[0].instant, provenance: 'INITIAL_SNAPSHOT' },
            select: { id: true, timezone: true, effectiveTo: true }
          });
          timezoneVersion = [baseline];
        }
        if (timezoneVersion.length !== 1 || timezoneVersion[0].timezone !== organization.timezone) {
          throw new ConflictException({ message: 'Organization timezone history is inconsistent', fields: { timezone: 'Resolve the open timezone version before creating a schedule.' } });
        }

        const anchorDate = getTodayInTimezone(organization.timezone);
        const legacyDayOfWeek = dto.dayOfWeek ?? recurrence.weekdays[0] ?? recurrence.weekday ?? getIsoWeekday(anchorDate);
        // Monthly rules have no fixed weekday for day-of-month or last-day
        // patterns. Conservatively check all weekdays against the legacy
        // timetable until version-aware conflict detection is introduced.
        const conflictDays = recurrence.frequency === RecurrenceFrequency.MONTHLY
          ? (recurrence.weekday ? [recurrence.weekday] : [1, 2, 3, 4, 5, 6, 7])
          : recurrence.weekdays;
        for (const weekday of new Set([...conflictDays, legacyDayOfWeek])) {
          await this.assertNoScheduleConflict(organizationId, classGroupId, group.instructorId, weekday, dto.startTime, dto.endTime, undefined, tx);
        }

        const schedule = await tx.recurringSchedule.create({
          data: { organizationId, classGroupId, dayOfWeek: legacyDayOfWeek, startTime: dto.startTime, endTime: dto.endTime },
          select: { id: true, classGroupId: true, dayOfWeek: true, startTime: true, endTime: true, createdAt: true, updatedAt: true }
        });
        // A provider creating a new series anchors it at its first local date.
        // This is not a backfilled date for an existing legacy schedule.
        const localDate = new Date(`${anchorDate}T00:00:00.000Z`);
        await tx.recurringScheduleVersion.create({
          data: {
            scheduleId: schedule.id,
            organizationId,
            classGroupId,
            timezoneVersionId: timezoneVersion[0].id,
            effectiveFrom: localDate,
            anchorLocalDate: localDate,
            anchorProvenance: 'PROVIDER_CONFIRMED',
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
          }
        });
        return schedule;
      });
    } catch (error) { this.rethrowScheduleDuplicate(error); }
    return { data: schedule };
  }

  async updateSchedule(classGroupId: string, scheduleId: string, dto: UpdateRecurringScheduleDto) {
    void dto;
    const organizationId = await this.demoOrganization.getId();
    const schedule = await this.prisma.recurringSchedule.findFirst({
      where: { id: scheduleId, classGroupId, organizationId },
      select: { id: true }
    });
    if (!schedule) throw new NotFoundException('Recurring schedule not found');
    throw new ConflictException({
      message: 'Recurring schedule configuration is versioned and cannot be overwritten',
      fields: { version: 'Create a new version with POST /api/v1/class-groups/:id/schedules/:scheduleId/versions.' }
    });
  }

  async deleteSchedule(classGroupId: string, scheduleId: string) {
    const organizationId = await this.demoOrganization.getId();
    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lockOrganizationSchedules(tx, organizationId);
      await this.lockClassGroupSchedule(tx, organizationId, classGroupId);
      await this.lockClassGroupForCapacity(tx, organizationId, classGroupId);
      await this.getGroupForSchedule(classGroupId, organizationId, tx);
      const schedule = await tx.recurringSchedule.findFirst({
        where: { id: scheduleId, classGroupId, organizationId },
        select: { id: true, archivedAt: true }
      });
      if (!schedule) throw new NotFoundException('Recurring schedule not found');
      const sessionCount = await tx.classSession.count({ where: { organizationId, recurringScheduleId: scheduleId } });
      const versionCount = await tx.recurringScheduleVersion.count({ where: { organizationId, scheduleId, classGroupId } });
      if (sessionCount > 0 || versionCount > 0) {
        if (!schedule.archivedAt) {
          await tx.recurringSchedule.updateMany({
            where: { id: scheduleId, classGroupId, organizationId, archivedAt: null },
            data: { archivedAt: new Date() }
          });
        }
        return { id: scheduleId, deleted: false, archived: true };
      }
      const deleted = await tx.recurringSchedule.deleteMany({ where: { id: scheduleId, classGroupId, organizationId } });
      if (deleted.count === 0) throw new NotFoundException('Recurring schedule not found');
      return { id: scheduleId, deleted: true, archived: false };
    });
    return { data: outcome };
  }

  private async getGroupForSchedule(id: string, organizationId: string, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    const group = await client.classGroup.findFirst({ where: { id, organizationId }, select: { id: true, instructorId: true } });
    if (!group) throw new NotFoundException('Class group not found');
    return group;
  }

  private async assertActiveInstructor(id: string, organizationId: string, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    const instructor = await client.instructor.findFirst({ where: { id, organizationId, status: 'ACTIVE' }, select: { id: true } });
    if (!instructor) throw new BadRequestException({ message: 'Instructor is unavailable for assignment', fields: { instructorId: 'Select an active instructor from this organization.' } });
  }

  private validateTimeRange(startTime: string, endTime: string) {
    if (endTime <= startTime) {
      throw new BadRequestException({ message: 'End time must be after start time', fields: { endTime: 'End time must be later than start time.' } });
    }
  }

  private async assertNoScheduleConflict(organizationId: string, classGroupId: string, instructorId: string, dayOfWeek: number, startTime: string, endTime: string, excludeId?: string, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    if (this.schedulingSafety && safetyEnabled()) return; // Authoritative transaction-wide comparison replaces legacy weekly approximation.

    const existing = await client.recurringSchedule.findMany({
      where: {
        organizationId, dayOfWeek, archivedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        classGroup: { instructorId }
      }, select: {
        id: true, startTime: true, endTime: true,
        classGroup: { select: { id: true, name: true } }
      }
    });
    const conflict = existing.find((schedule) => startTime < schedule.endTime && schedule.startTime < endTime);
    if (!conflict) return;

    const weekday = ISO_WEEKDAY_NAMES[dayOfWeek - 1];
    const timeRange = `${conflict.startTime}–${conflict.endTime}`;
    const isExactDuplicate = conflict.classGroup.id === classGroupId
      && conflict.startTime === startTime && conflict.endTime === endTime;
    const description = isExactDuplicate
      ? `An exact schedule already exists in "${conflict.classGroup.name}" for ${weekday}, ${timeRange} (schedule ${conflict.id}).`
      : `Overlaps with "${conflict.classGroup.name}" on ${weekday}, ${timeRange} (schedule ${conflict.id}).`;
    throw new BadRequestException({
      message: isExactDuplicate ? 'This recurring schedule already exists' : 'The instructor has a conflicting recurring schedule',
      fields: { startTime: description }
    });
  }

  private async lockOrganizationSchedules(tx: Prisma.TransactionClient, organizationId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE
    `;
    if (rows.length === 0) throw new NotFoundException('Organization not found');
  }

  private async lockClassGroupSchedule(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'class-group:' + classGroupId})) IS NULL`;
  }

  private async lockClassGroupForCapacity(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "class_groups"
      WHERE "id" = ${classGroupId}::uuid AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) throw new NotFoundException('Class group not found');
  }

  private async lockInstructorSchedule(tx: Prisma.TransactionClient, organizationId: string, instructorId: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'instructor:' + instructorId})) IS NULL`;
  }

  private rethrowScheduleDuplicate(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new BadRequestException({ message: 'A matching weekly schedule already exists', fields: { startTime: 'This schedule duplicates an existing weekly entry.' } });
    }
    throw error;
  }
}
