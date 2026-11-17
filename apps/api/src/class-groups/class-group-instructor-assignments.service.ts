import { Optional } from '@nestjs/common';
import { SchedulingSafetyService, schedulingTransaction } from './scheduling-safety.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RecurrenceVersionProvenance } from '@prisma/client';
import { getCalendarDates, getTodayInTimezone } from '../class-sessions/session-time';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInstructorAssignmentDto } from './dto/create-instructor-assignment.dto';

function dateOnly(value: Date): string { return value.toISOString().slice(0, 10); }

@Injectable()
export class ClassGroupInstructorAssignmentsService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService,
    @Optional() private readonly schedulingSafety?: SchedulingSafetyService
  ) {}

  async list(classGroupId: string) {
    const organizationId = await this.demoOrganization.getId();
    await this.synchronizeCurrentMirrors(organizationId, classGroupId);
    const group = await this.prisma.classGroup.findFirst({
      where: { id: classGroupId, organizationId },
      select: { id: true, instructorId: true, instructor: { select: { id: true, firstName: true, lastName: true, email: true, status: true } }, organization: { select: { timezone: true } } }
    });
    if (!group) throw new NotFoundException('Class group not found');
    const today = getTodayInTimezone(group.organization.timezone);
    const assignments = await this.prisma.classGroupInstructorAssignment.findMany({
      where: { organizationId, classGroupId },
      orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
      include: { instructor: { select: { id: true, firstName: true, lastName: true, email: true, status: true } } }
    });
    const rows = assignments.map((assignment) => ({
      ...assignment,
      effectiveFrom: dateOnly(assignment.effectiveFrom),
      effectiveTo: assignment.effectiveTo ? dateOnly(assignment.effectiveTo) : null,
      status: assignment.effectiveFrom.toISOString().slice(0, 10) > today ? 'UPCOMING'
        : assignment.effectiveTo && assignment.effectiveTo.toISOString().slice(0, 10) <= today ? 'ENDED' : 'CURRENT'
    }));
    return { data: { timezone: group.organization.timezone, compatibilityInstructor: group.instructor, assignments: rows } };
  }

  async create(classGroupId: string, dto: CreateInstructorAssignmentDto) {
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.effectiveFrom], async (tx) => {
      const { timezone } = await this.lockGroup(tx, organizationId, classGroupId);
      return this.transitionWithinTransaction(tx, organizationId, classGroupId, dto, timezone);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  /** Used by class-group creation so the compatibility field and initial history row commit together. */
  async createInitialWithinTransaction(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string, instructorId: string, timezone: string) {
    const effectiveFrom = getTodayInTimezone(timezone);
    const instructor = await this.lockAndValidateInstructor(tx, organizationId, instructorId);
    return tx.classGroupInstructorAssignment.create({
      data: {
        organizationId, classGroupId, instructorId: instructor.id,
        effectiveFrom: this.toDatabaseDate(effectiveFrom), provenance: RecurrenceVersionProvenance.PROVIDER_CREATED
      }
    });
  }

  /** Used inside the existing class-group PATCH transaction to preserve atomic updates. */
  async transitionWithinTransaction(
    tx: Prisma.TransactionClient,
    organizationId: string,
    classGroupId: string,
    dto: CreateInstructorAssignmentDto,
    timezone: string
  ) {
    this.validateDate(dto.effectiveFrom, timezone);
    const today = getTodayInTimezone(timezone);
    if (dto.effectiveFrom < today) throw this.fieldError('effectiveFrom', 'Choose today or a future local date. Past assignment history cannot be rewritten.');

    const group = await tx.classGroup.findFirst({
      where: { id: classGroupId, organizationId }, select: { id: true, instructorId: true }
    });
    if (!group) throw new NotFoundException('Class group not found');
    const instructor = await this.lockAndValidateInstructor(tx, organizationId, dto.instructorId);
    const assignments = await tx.classGroupInstructorAssignment.findMany({
      where: { organizationId, classGroupId }, orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }]
    });
    const latest = assignments[0];
    if (!latest) throw new ConflictException('The class group has no instructor assignment baseline. Create a verified assignment baseline before changing instructors.');
    const latestFrom = dateOnly(latest.effectiveFrom);
    const latestTo = latest.effectiveTo ? dateOnly(latest.effectiveTo) : null;
    if (dto.effectiveFrom === latestFrom && latest.instructorId === instructor.id) {
      return { data: { assignment: { ...latest, effectiveFrom: latestFrom, effectiveTo: latestTo }, endedAssignment: null, created: false, compatibilityMirrorUpdated: group.instructorId === instructor.id } };
    }
    if (latest.instructorId === instructor.id) {
      throw this.fieldError('instructorId', 'This instructor is already assigned for the latest effective period.');
    }
    if (dto.effectiveFrom <= latestFrom || (latestTo !== null && dto.effectiveFrom < latestTo)) {
      throw this.fieldError('effectiveFrom', `Choose a date after the latest assignment begins (${latestFrom}). Future assignments are retained and cannot be silently replaced.`);
    }
    if (latestTo !== null) throw new ConflictException('The latest instructor assignment is already closed; resolve the assignment timeline before adding another.');

    const boundary = this.toDatabaseDate(dto.effectiveFrom);
    const endedAssignment = await tx.classGroupInstructorAssignment.update({
      where: { id: latest.id }, data: { effectiveTo: boundary }
    });
    const assignment = await tx.classGroupInstructorAssignment.create({
      data: {
        organizationId, classGroupId, instructorId: instructor.id,
        effectiveFrom: boundary, provenance: RecurrenceVersionProvenance.PROVIDER_CREATED
      },
      include: { instructor: { select: { id: true, firstName: true, lastName: true, email: true, status: true } } }
    });
    const compatibilityMirrorUpdated = dto.effectiveFrom <= today;
    if (compatibilityMirrorUpdated) {
      await tx.classGroup.update({ where: { id_organizationId: { id: classGroupId, organizationId } }, data: { instructorId: instructor.id } });
    }
    return { data: {
      assignment: { ...assignment, effectiveFrom: dateOnly(assignment.effectiveFrom), effectiveTo: assignment.effectiveTo ? dateOnly(assignment.effectiveTo) : null },
      endedAssignment: { ...endedAssignment, effectiveFrom: dateOnly(endedAssignment.effectiveFrom), effectiveTo: endedAssignment.effectiveTo ? dateOnly(endedAssignment.effectiveTo) : null },
      created: true, compatibilityMirrorUpdated
    } };
  }

  /** Synchronizes due mirrors on group/assignment reads, so a future assignment takes effect deterministically on the first read after its local date. */
  async synchronizeCurrentMirrors(organizationId: string, classGroupId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.findFirst({ where: { id: organizationId }, select: { id: true, timezone: true } });
      if (!organization) throw new NotFoundException('Organization not found');
      const groupLocks = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "class_groups"
        WHERE "organization_id" = ${organizationId}::uuid
          ${classGroupId ? Prisma.sql`AND "id" = ${classGroupId}::uuid` : Prisma.empty}
        ORDER BY "id" FOR UPDATE
      `;
      if (classGroupId && groupLocks.length === 0) throw new NotFoundException('Class group not found');
      const today = getTodayInTimezone(organization.timezone);
      const active = await tx.classGroupInstructorAssignment.findMany({
        where: {
          organizationId, ...(classGroupId ? { classGroupId } : {}),
          effectiveFrom: { lte: this.toDatabaseDate(today) },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: this.toDatabaseDate(today) } }]
        }, select: { classGroupId: true, instructorId: true }
      });
      for (const assignment of active) {
        await tx.classGroup.updateMany({
          where: { id: assignment.classGroupId, organizationId, instructorId: { not: assignment.instructorId } },
          data: { instructorId: assignment.instructorId }
        });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async lockGroup(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    const organizations = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE
    `;
    if (!organizations.length) throw new NotFoundException('Organization not found');
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'class-group:' + classGroupId})) IS NULL`;
    const groups = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "class_groups" WHERE "id" = ${classGroupId}::uuid AND "organization_id" = ${organizationId}::uuid FOR UPDATE
    `;
    if (!groups.length) throw new NotFoundException('Class group not found');
    const group = await tx.classGroup.findFirst({ where: { id: classGroupId, organizationId }, select: { organization: { select: { timezone: true } } } });
    if (!group) throw new NotFoundException('Class group not found');
    return { timezone: group.organization.timezone };
  }

  private async lockAndValidateInstructor(tx: Prisma.TransactionClient, organizationId: string, instructorId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT "id", "status"::text AS "status" FROM "instructors"
      WHERE "id" = ${instructorId}::uuid AND "organization_id" = ${organizationId}::uuid FOR UPDATE
    `;
    if (!rows.length || rows[0].status !== 'ACTIVE') {
      throw new BadRequestException({ message: 'Instructor is unavailable for assignment', fields: { instructorId: 'Select an active instructor from this organization.' } });
    }
    return rows[0];
  }

  private validateDate(value: string, timezone: string) {
    try { getCalendarDates(value, value, timezone, 1); }
    catch { throw this.fieldError('effectiveFrom', 'Use a valid YYYY-MM-DD date in the organization timezone.'); }
  }

  private toDatabaseDate(value: string) { return new Date(`${value}T00:00:00.000Z`); }

  private fieldError(field: string, message: string) {
    return new BadRequestException({ message: 'Invalid instructor assignment', fields: { [field]: message } });
  }
}
