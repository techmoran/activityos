import { SectionsService } from '../sections/sections.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { EnrollmentStatus, Prisma } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEnrollmentDto } from './dto/create-enrollment.dto';
import { ListEnrollmentsQueryDto } from './dto/list-enrollments-query.dto';
import { TransferEnrollmentDto } from './dto/transfer-enrollment.dto';
import { UpdateEnrollmentDto } from './dto/update-enrollment.dto';
import { lockOrganizationStudent } from '../common/student-row-lock';
import { lockOrganizationRow } from '../common/organization-row-lock';

const enrollmentSelect = {
  id: true, status: true, enrolledAt: true, endedAt: true, endReason: true,
  transferToEnrollmentId: true, createdAt: true, updatedAt: true,
  student: { select: { id: true, firstName: true, lastName: true, email: true, status: true } },
  classGroup: {
    select: {
      id: true, name: true, status: true, capacity: true,
      instructor: { select: { id: true, firstName: true, lastName: true, status: true } },
      organization: { select: { timezone: true } },
      recurringSchedules: { orderBy: [{ dayOfWeek: 'asc' as const }, { startTime: 'asc' as const }], select: { id: true, dayOfWeek: true, startTime: true, endTime: true } },
      _count: { select: { enrollments: { where: { status: 'ACTIVE' as const } } } }
    }
  },
  transferFrom: { select: { id: true, classGroup: { select: { id: true, name: true } } } }
} satisfies Prisma.EnrollmentSelect;

@Injectable()
export class EnrollmentsService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService, @Optional() private readonly sections?:SectionsService) {}

  async create(dto: CreateEnrollmentDto) {
    const organizationId = await this.demoOrganization.getId();
    try {
      const enrollment = await this.prisma.$transaction(async (tx) => {
        await lockOrganizationRow(tx, organizationId);
        await lockOrganizationStudent(tx, organizationId, dto.studentId);
        await this.lockClassGroup(tx, organizationId, dto.classGroupId);
        const [student, group] = await Promise.all([
          tx.student.findFirst({ where: { id: dto.studentId, organizationId }, select: { id: true, status: true } }),
          tx.classGroup.findFirst({ where: { id: dto.classGroupId, organizationId }, select: { id: true, status: true, capacity: true } })
        ]);
        if (!student) throw new NotFoundException('Student not found');
        if (!group) throw new NotFoundException('Class group not found');
        this.requireActiveStudent(student.status);
        this.requireActiveGroup(group.status);
        const existing = await tx.enrollment.findFirst({ where: { organizationId, studentId: dto.studentId, classGroupId: dto.classGroupId, status: 'ACTIVE' }, select: { id: true } });
        if (existing) throw this.duplicateActiveError();
        await this.assertCapacity(tx, organizationId, dto.classGroupId, group.capacity);
        const created=await tx.enrollment.create({ data: { organizationId, studentId: dto.studentId, classGroupId: dto.classGroupId }, select: enrollmentSelect });
        if(dto.sectionId&&!this.sections)throw new BadRequestException('Section administration is unavailable');if(dto.sectionId)await this.sections!.initialWithin(tx,organizationId,created.id,dto.sectionId);return created;
      });
      return { data: this.withCapacity(enrollment) };
    } catch (error) { this.rethrowUnique(error); }
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
    const enrollment = await this.prisma.enrollment.findFirst({ where: { id, organizationId }, select: enrollmentSelect });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    return { data: this.withCapacity(enrollment) };
  }

  async listByClassGroup(classGroupId: string, query: ListEnrollmentsQueryDto = {}) {
    const organizationId = await this.demoOrganization.getId();
    const group = await this.prisma.classGroup.findFirst({ where: { id: classGroupId, organizationId }, select: { id: true } });
    if (!group) throw new NotFoundException('Class group not found');
    const enrollments = await this.prisma.enrollment.findMany({
      where: { organizationId, classGroupId, ...(query.status && query.status !== 'ALL' ? { status: query.status } : {}),
        ...(query.search?.trim() ? { student: { OR: [
          { firstName: { contains: query.search.trim(), mode: 'insensitive' } },
          { lastName: { contains: query.search.trim(), mode: 'insensitive' } },
          { email: { contains: query.search.trim(), mode: 'insensitive' } }
        ] } } : {}) },
      orderBy: [{ enrolledAt: 'desc' }, { createdAt: 'desc' }], select: enrollmentSelect
    });
    return { data: enrollments.map((enrollment) => this.withCapacity(enrollment)) };
  }

  async listByStudent(studentId: string, query: ListEnrollmentsQueryDto = {}) {
    const organizationId = await this.demoOrganization.getId();
    const student = await this.prisma.student.findFirst({ where: { id: studentId, organizationId }, select: { id: true } });
    if (!student) throw new NotFoundException('Student not found');
    const enrollments = await this.prisma.enrollment.findMany({
      where: { organizationId, studentId, ...(query.status && query.status !== 'ALL' ? { status: query.status } : {}),
        ...(query.search?.trim() ? { classGroup: { name: { contains: query.search.trim(), mode: 'insensitive' } } } : {}) },
      orderBy: [{ enrolledAt: 'desc' }, { createdAt: 'desc' }], select: enrollmentSelect
    });
    return { data: enrollments.map((enrollment) => this.withCapacity(enrollment)) };
  }

  async update(id: string, dto: UpdateEnrollmentDto) {
    const organizationId = await this.demoOrganization.getId();
    if (dto.status === EnrollmentStatus.ACTIVE) {
      throw new BadRequestException({ message: 'Use a new enrollment period to re-enroll', fields: { status: 'Create a new enrollment to preserve the previous period.' } });
    }
    const enrollment = await this.prisma.$transaction(async (tx) => {
      await lockOrganizationRow(tx, organizationId);
      const current = await tx.enrollment.findFirst({ where: { id, organizationId }, select: { id: true, studentId: true, classGroupId: true, status: true } });
      if (!current) throw new NotFoundException('Enrollment not found');
      await lockOrganizationStudent(tx, organizationId, current.studentId);
      await this.lockClassGroup(tx, organizationId, current.classGroupId);
      const locked = await tx.enrollment.findFirst({ where: { id, organizationId }, select: { id: true, classGroupId: true, status: true } });
      if (!locked) throw new NotFoundException('Enrollment not found');
      if (locked.status === 'INACTIVE') return tx.enrollment.findFirstOrThrow({ where: { id, organizationId }, select: enrollmentSelect });
      await tx.enrollment.updateMany({ where: { id, organizationId, status: 'ACTIVE' }, data: { status: 'INACTIVE', endedAt: new Date(), endReason: 'DEACTIVATED' } });
      return tx.enrollment.findFirstOrThrow({ where: { id, organizationId }, select: enrollmentSelect });
    });
    return { data: this.withCapacity(enrollment) };
  }

  async transfer(id: string, dto: TransferEnrollmentDto) {
    const organizationId = await this.demoOrganization.getId();
    const sourceSnapshot = await this.prisma.enrollment.findFirst({ where: { id, organizationId }, select: { id: true, studentId: true, classGroupId: true } });
    if (!sourceSnapshot) throw new NotFoundException('Enrollment not found');
    const destinationId = dto.destinationClassGroupId.toLowerCase();
    if (sourceSnapshot.classGroupId === destinationId) {
      throw new BadRequestException({ message: 'Choose a different destination class group', fields: { destinationClassGroupId: 'A student cannot transfer to the same class group.' } });
    }
    const lockIds = [sourceSnapshot.classGroupId, destinationId].sort();
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        await lockOrganizationRow(tx, organizationId);
        await lockOrganizationStudent(tx, organizationId, sourceSnapshot.studentId);
        for (const groupId of lockIds) await this.lockClassGroup(tx, organizationId, groupId);
        const source = await tx.enrollment.findFirst({ where: { id, organizationId }, select: { id: true, studentId: true, classGroupId: true, status: true } });
        if (!source) throw new NotFoundException('Enrollment not found');
        if (source.status !== 'ACTIVE') throw new BadRequestException({ message: 'Only active enrollments can be transferred', fields: { status: 'This enrollment is not active.' } });
        const [student, destination] = await Promise.all([
          tx.student.findFirst({ where: { id: source.studentId, organizationId }, select: { id: true, status: true } }),
          tx.classGroup.findFirst({ where: { id: dto.destinationClassGroupId, organizationId }, select: { id: true, status: true, capacity: true } })
        ]);
        if (!student) throw new NotFoundException('Student not found');
        if (!destination) throw new NotFoundException('Destination class group not found');
        this.requireActiveStudent(student.status);
        this.requireActiveGroup(destination.status);
        const duplicate = await tx.enrollment.findFirst({ where: { organizationId, studentId: source.studentId, classGroupId: destination.id, status: 'ACTIVE' }, select: { id: true } });
        if (duplicate) throw new ConflictException({ reasonCode: 'ENROLLMENT_ALREADY_ACTIVE', message: 'Student is already active in the destination group', fields: { destinationClassGroupId: 'This student already has an active enrollment in that group.' } });
        await this.assertCapacity(tx, organizationId, destination.id, destination.capacity);
        const next = await tx.enrollment.create({ data: { organizationId, studentId: source.studentId, classGroupId: destination.id }, select: { id: true } });
        if(dto.destinationSectionId&&!this.sections)throw new BadRequestException('Section administration unavailable');if(dto.destinationSectionId)await this.sections!.initialWithin(tx,organizationId,next.id,dto.destinationSectionId);
        const ended = await tx.enrollment.updateMany({ where: { id: source.id, organizationId }, data: { status: 'INACTIVE', endedAt: new Date(), endReason: 'TRANSFERRED', transferToEnrollmentId: next.id } });
        if (ended.count === 0) throw new NotFoundException('Enrollment not found');
        return tx.enrollment.findFirstOrThrow({ where: { id: next.id, organizationId }, select: enrollmentSelect });
      });
      return { data: this.withCapacity(result) };
    } catch (error) { this.rethrowUnique(error); }
  }

  private async lockClassGroup(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "class_groups"
      WHERE "id" = ${classGroupId}::uuid AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) throw new NotFoundException('Class group not found');
  }

  private async assertCapacity(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string, capacity: number) {
    const activeCount = await tx.enrollment.count({ where: { organizationId, classGroupId, status: 'ACTIVE' } });
    if (activeCount >= capacity) {
      throw new BadRequestException({ message: 'Class group is at capacity', fields: { classGroupId: `This group has no remaining capacity (${activeCount}/${capacity}).` } });
    }
  }

  private requireActiveStudent(status: string) {
    if (status !== 'ACTIVE') throw new BadRequestException({ message: 'Inactive students cannot be enrolled', fields: { studentId: 'Choose an active student.' } });
  }
  private requireActiveGroup(status: string) {
    if (status !== 'ACTIVE') throw new BadRequestException({ message: 'Inactive class groups cannot accept enrollments', fields: { classGroupId: 'Choose an active class group.' } });
  }
  private duplicateActiveError() {
    return new ConflictException({ reasonCode: 'ENROLLMENT_ALREADY_ACTIVE', message: 'Student already has an active enrollment in this class group', fields: { classGroupId: 'This student is already enrolled in the selected group.' } });
  }
  private rethrowUnique(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw this.duplicateActiveError();
    throw error;
  }
  private withCapacity<T extends { classGroup: { capacity: number; _count: { enrollments: number } } }>(row: T) {
    const { _count, ...classGroup } = row.classGroup;
    const activeEnrollmentCount = _count.enrollments;
    return { ...row, classGroup: { ...classGroup, activeEnrollmentCount, remainingCapacity: Math.max(0, classGroup.capacity - activeEnrollmentCount), isFull: activeEnrollmentCount >= classGroup.capacity } };
  }
}
