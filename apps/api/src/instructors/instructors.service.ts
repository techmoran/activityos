import { SchedulingSafetyService, schedulingTransaction } from '../class-groups/scheduling-safety.service';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { normalizeStudentEmail, normalizeStudentName, normalizeStudentPhone } from '@activityos/student-validation';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInstructorDto } from './dto/create-instructor.dto';
import { ListInstructorsQueryDto } from './dto/list-instructors-query.dto';
import { UpdateInstructorDto } from './dto/update-instructor.dto';
import { ClassGroupInstructorAssignmentsService } from '../class-groups/class-group-instructor-assignments.service';
import { paginationSkip, withPagination } from '../common/pagination';

@Injectable()
export class InstructorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demoOrganization: DemoOrganizationService,
    @Optional() private readonly instructorAssignments?: ClassGroupInstructorAssignmentsService,
    @Optional() private readonly schedulingSafety?: SchedulingSafetyService
  ) {}

  async list(query: Partial<ListInstructorsQueryDto> = {}) {
    const organizationId = await this.demoOrganization.getId();
    await this.instructorAssignments?.synchronizeCurrentMirrors(organizationId);
    const { where, orderBy } = this.instructorQuery(organizationId, query);
    const [data, totalRecords] = await this.prisma.$transaction(async (tx) => Promise.all([
      tx.instructor.findMany({
        where, orderBy, skip: paginationSkip(query), take: query.pageSize ?? 25,
        select: {
          id: true, firstName: true, lastName: true, email: true, phone: true, status: true,
          classGroups: { where: { organizationId }, orderBy: { name: 'asc' }, select: { id: true, name: true, status: true } },
          _count: { select: { classGroups: { where: { status: 'ACTIVE' } } } }
        }
      }),
      tx.instructor.count({ where })
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return withPagination(data, totalRecords, query);
  }

  async lookup(query: Partial<ListInstructorsQueryDto> = {}) {
    const organizationId = await this.demoOrganization.getId();
    const { where, orderBy } = this.instructorQuery(organizationId, query);
    const [data, totalRecords] = await this.prisma.$transaction(async (tx) => Promise.all([
      tx.instructor.findMany({
        where, orderBy, skip: paginationSkip(query), take: query.pageSize ?? 25,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true }
      }),
      tx.instructor.count({ where })
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return withPagination(data, totalRecords, query);
  }

  private instructorQuery(organizationId: string, query: Partial<ListInstructorsQueryDto>) {
    const terms = query.search?.split(/\s+/).filter(Boolean) ?? [];
    const where: Prisma.InstructorWhereInput = {
      organizationId,
      status: query.status && query.status !== 'ALL' ? query.status : query.status === 'ALL' ? undefined : 'ACTIVE',
      ...(query.id ? { id: query.id } : {}),
      ...(terms.length ? { AND: terms.map((term) => ({ OR: [
        { firstName: { contains: term, mode: 'insensitive' as const } },
        { lastName: { contains: term, mode: 'insensitive' as const } },
        { email: { contains: term, mode: 'insensitive' as const } }
      ] })) } : {})
    };
    const orderBy: Prisma.InstructorOrderByWithRelationInput[] = query.sortBy === 'firstName'
      ? [{ firstName: query.sortOrder ?? 'asc' }, { lastName: 'asc' }, { id: 'asc' }]
      : query.sortBy === 'createdAt'
        ? [{ createdAt: query.sortOrder ?? 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }]
        : [{ lastName: query.sortOrder ?? 'asc' }, { firstName: 'asc' }, { id: 'asc' }];
    return { where, orderBy };
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
    await this.instructorAssignments?.synchronizeCurrentMirrors(organizationId);
    const instructor = await this.prisma.instructor.findFirst({
      where: { id, organizationId },
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true, updatedAt: true,
        organization: { select: { timezone: true } },
        classGroups: {
          where: { organizationId }, orderBy: { name: 'asc' },
          select: {
            id: true, name: true, status: true, capacity: true,
            _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } }
          }
        }
      }
    });
    if (!instructor) throw new NotFoundException('Instructor not found');
    return { data: { ...instructor, classGroups: instructor.classGroups.map(({ _count, ...group }) => ({ ...group, activeEnrollmentCount: _count.enrollments })) } };
  }

  async create(dto: CreateInstructorDto) {
    const organizationId = await this.demoOrganization.getId();
    const instructor = await this.prisma.instructor.create({
      data: {
        organizationId, firstName: normalizeStudentName(dto.firstName), lastName: normalizeStudentName(dto.lastName),
        email: normalizeStudentEmail(dto.email)?.toLowerCase() ?? null,
        phone: normalizeStudentPhone(dto.phone) ?? null
      },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true, updatedAt: true }
    });
    return { data: instructor };
  }

  async update(id: string, dto: UpdateInstructorDto) {
    const organizationId = await this.demoOrganization.getId();
    const existing = await this.prisma.instructor.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!existing) throw new NotFoundException('Instructor not found');
    const data: Prisma.InstructorUpdateInput = {};
    if (dto.firstName !== undefined) data.firstName = normalizeStudentName(dto.firstName);
    if (dto.lastName !== undefined) data.lastName = normalizeStudentName(dto.lastName);
    if (dto.email !== undefined) data.email = normalizeStudentEmail(dto.email)?.toLowerCase() ?? null;
    if (dto.phone !== undefined) data.phone = normalizeStudentPhone(dto.phone) ?? null;
    if (dto.status !== undefined) data.status = dto.status;
    if (Object.keys(data).length === 0) throw new BadRequestException('Provide at least one field to update');
    const instructor = await schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [], async tx => tx.instructor.update({
      where: { id_organizationId: { id, organizationId } }, data,
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true, updatedAt: true }
    }));
    return { data: instructor };
  }
}
