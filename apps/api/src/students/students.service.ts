import { GuardiansService } from '../families/guardians.service';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { ListStudentsQueryDto } from './dto/list-students-query.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { normalizeStudentEmail, normalizeStudentPhone } from '@activityos/student-validation';
import { lockOrganizationStudent } from '../common/student-row-lock';
import { paginationSkip, withPagination } from '../common/pagination';

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService, @Optional() private readonly guardians?: GuardiansService) {}

  async list(query: Partial<ListStudentsQueryDto> = {}) {
    const organizationId = await this.demoOrganization.getId();
    const where = this.studentWhere(organizationId, query);
    const orderBy = this.studentOrderBy(query);
    const [students, totalRecords] = await this.prisma.$transaction(async (tx) => Promise.all([
      tx.student.findMany({
        where, orderBy, skip: paginationSkip(query), take: query.pageSize ?? 25,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true,
          enrollments: { where: { status: 'ACTIVE' }, select: { classGroup: { select: { id: true, name: true } } } } }
      }),
      tx.student.count({ where })
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return withPagination(students, totalRecords, query);
  }

  async lookup(query: Partial<ListStudentsQueryDto> = {}) {
    const organizationId = await this.demoOrganization.getId();
    const where = this.studentWhere(organizationId, query);
    const orderBy = this.studentOrderBy(query);
    const [students, totalRecords] = await this.prisma.$transaction(async (tx) => Promise.all([
      tx.student.findMany({
        where, orderBy, skip: paginationSkip(query), take: query.pageSize ?? 25,
        select: { id: true, firstName: true, lastName: true, email: true, status: true }
      }),
      tx.student.count({ where })
    ]), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return withPagination(students, totalRecords, query);
  }

  private studentWhere(organizationId: string, query: Partial<ListStudentsQueryDto>): Prisma.StudentWhereInput {
    const searchTerms = query.search?.split(/\s+/).filter(Boolean) ?? [];
    return {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.id ? { id: query.id } : {}),
      ...(searchTerms.length > 0 ? {
        AND: searchTerms.map((term) => ({
          OR: [
            { firstName: { contains: term, mode: 'insensitive' as const } },
            { lastName: { contains: term, mode: 'insensitive' as const } },
            { email: { contains: term, mode: 'insensitive' as const } }
          ]
        }))
      } : {})
    };
  }

  private studentOrderBy(query: Partial<ListStudentsQueryDto>): Prisma.StudentOrderByWithRelationInput[] {
    if (query.sortBy === 'firstName') return [{ firstName: query.sortOrder ?? 'asc' }, { lastName: 'asc' }, { id: 'asc' }];
    if (query.sortBy === 'createdAt') return [{ createdAt: query.sortOrder ?? 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }];
    return [{ lastName: query.sortOrder ?? 'asc' }, { firstName: 'asc' }, { id: 'asc' }];
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
    const student = await this.prisma.student.findFirst({
      where: { id, organizationId },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true }
    });
    if (!student) throw new NotFoundException('Student not found');
    return { data: student };
  }

  async create(dto: CreateStudentDto) {
    const organizationId = await this.demoOrganization.getId();
    const create = (db: Prisma.TransactionClient) => db.student.create({
      data: {
        organizationId,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        email: normalizeStudentEmail(dto.email)?.toLowerCase() ?? null,
        phone: normalizeStudentPhone(dto.phone) ?? null
      },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true }
    });
    const student = dto.guardians?.length ? await this.prisma.$transaction(async tx => {
      await lockOrganizationRow(tx, organizationId);
      const created = await create(tx);
      for (const guardian of dto.guardians!) await this.guardians!.addWithin(tx, organizationId, created.id, guardian);
      return created;
    }) : await create(this.prisma);
    return { data: student };
  }

  async update(id: string, dto: UpdateStudentDto) {
    const organizationId = await this.demoOrganization.getId();
    const data: Prisma.StudentUpdateInput = {};
    if (dto.firstName !== undefined) data.firstName = dto.firstName.trim();
    if (dto.lastName !== undefined) data.lastName = dto.lastName.trim();
    if (dto.email !== undefined) data.email = normalizeStudentEmail(dto.email)?.toLowerCase() ?? null;
    if (dto.phone !== undefined) data.phone = normalizeStudentPhone(dto.phone) ?? null;
    if (dto.status !== undefined) data.status = dto.status;
    if (Object.keys(data).length === 0) throw new BadRequestException('Provide at least one field to update');

    const student = await this.prisma.$transaction(async (tx) => {
      await lockOrganizationStudent(tx, organizationId, id);
      const existing = await tx.student.findUnique({
        where: { id_organizationId: { id, organizationId } },
        select: { id: true, status: true }
      });
      if (!existing) throw new NotFoundException('Student not found');
      return tx.student.update({
        where: { id_organizationId: { id, organizationId } },
        data,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true, updatedAt: true }
      });
    });
    return { data: student };
  }
}
