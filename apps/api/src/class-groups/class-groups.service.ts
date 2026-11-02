import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ClassGroupStatus, Prisma } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateClassGroupDto } from './dto/create-class-group.dto';
import { ListClassGroupsQueryDto } from './dto/list-class-groups-query.dto';
import { CreateRecurringScheduleDto, UpdateRecurringScheduleDto } from './dto/recurring-schedule.dto';
import { UpdateClassGroupDto } from './dto/update-class-group.dto';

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
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  async list(query: ListClassGroupsQueryDto = {}) {
    const organizationId = await this.demoOrganization.getId();
    const terms = query.search?.split(/\s+/).filter(Boolean) ?? [];
    const where: Prisma.ClassGroupWhereInput = {
      organizationId,
      status: query.status && query.status !== 'ALL' ? query.status as ClassGroupStatus : query.status === 'ALL' ? undefined : 'ACTIVE',
      ...(query.instructorId ? { instructorId: query.instructorId } : {}),
      ...(terms.length ? { AND: terms.map((term) => ({ OR: [
        { name: { contains: term, mode: 'insensitive' as const } },
        { description: { contains: term, mode: 'insensitive' as const } },
        { instructor: { firstName: { contains: term, mode: 'insensitive' as const } } },
        { instructor: { lastName: { contains: term, mode: 'insensitive' as const } } },
        { instructor: { email: { contains: term, mode: 'insensitive' as const } } }
      ] })) } : {})
    };
    const rows = await this.prisma.classGroup.findMany({ where, orderBy: { name: 'asc' }, select: classGroupSelect });
    return { data: rows.map((group) => ({ ...toClassGroupView(group), archivedSchedules: [] })) };
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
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
    const group = await this.prisma.classGroup.create({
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
    if (dto.instructorId !== undefined) data.instructor = { connect: { id_organizationId: { id: dto.instructorId, organizationId } } };
    if (Object.keys(data).length === 0) throw new BadRequestException('Provide at least one field to update');

    const group = await this.prisma.$transaction(async (tx) => {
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
      }

      return tx.classGroup.update({ where: { id_organizationId: { id, organizationId } }, data, select: classGroupSelect });
    });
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
    this.validateTimeRange(dto.startTime, dto.endTime);
    let schedule;
    try {
      schedule = await this.prisma.$transaction(async (tx) => {
        await this.lockOrganizationSchedules(tx, organizationId);
        await this.lockClassGroupSchedule(tx, organizationId, classGroupId);
        const group = await this.getGroupForSchedule(classGroupId, organizationId, tx);
        await this.lockInstructorSchedule(tx, organizationId, group.instructorId);
        await this.assertNoScheduleConflict(organizationId, classGroupId, group.instructorId, dto.dayOfWeek, dto.startTime, dto.endTime, undefined, tx);
        return tx.recurringSchedule.create({
          data: { organizationId, classGroupId, dayOfWeek: dto.dayOfWeek, startTime: dto.startTime, endTime: dto.endTime },
          select: { id: true, classGroupId: true, dayOfWeek: true, startTime: true, endTime: true, createdAt: true, updatedAt: true }
        });
      });
    } catch (error) { this.rethrowScheduleDuplicate(error); }
    return { data: schedule };
  }

  async updateSchedule(classGroupId: string, scheduleId: string, dto: UpdateRecurringScheduleDto) {
    const organizationId = await this.demoOrganization.getId();
    if (Object.keys(dto).length === 0) throw new BadRequestException('Provide at least one field to update');
    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        await this.lockOrganizationSchedules(tx, organizationId);
        await this.lockClassGroupSchedule(tx, organizationId, classGroupId);
        const group = await this.getGroupForSchedule(classGroupId, organizationId, tx);
        const existing = await tx.recurringSchedule.findFirst({ where: { id: scheduleId, classGroupId, organizationId, archivedAt: null } });
        if (!existing) throw new NotFoundException('Recurring schedule not found');
        const next = {
          dayOfWeek: dto.dayOfWeek ?? existing.dayOfWeek,
          startTime: dto.startTime ?? existing.startTime,
          endTime: dto.endTime ?? existing.endTime
        };
        this.validateTimeRange(next.startTime, next.endTime);
        await this.lockInstructorSchedule(tx, organizationId, group.instructorId);
        await this.assertNoScheduleConflict(organizationId, classGroupId, group.instructorId, next.dayOfWeek, next.startTime, next.endTime, scheduleId, tx);
        const result = await tx.recurringSchedule.updateMany({ where: { id: scheduleId, classGroupId, organizationId }, data: next });
        if (result.count === 0) throw new NotFoundException('Recurring schedule not found');
        return tx.recurringSchedule.findFirstOrThrow({
          where: { id: scheduleId, classGroupId, organizationId },
          select: { id: true, classGroupId: true, dayOfWeek: true, startTime: true, endTime: true, createdAt: true, updatedAt: true }
        });
      });
    }
    catch (error) { this.rethrowScheduleDuplicate(error); }
    return { data: updated };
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
      if (sessionCount > 0) {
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
