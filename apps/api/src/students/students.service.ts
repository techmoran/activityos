import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { ListStudentsQueryDto } from './dto/list-students-query.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { normalizeStudentEmail, normalizeStudentPhone } from '@activityos/student-validation';
import { lockOrganizationStudent } from '../common/student-row-lock';

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  async list(query: ListStudentsQueryDto = {}) {
    const organizationId = await this.demoOrganization.getId();
    const searchTerms = query.search?.split(/\s+/).filter(Boolean) ?? [];
    const where: Prisma.StudentWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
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
    const students = await this.prisma.student.findMany({
      where, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true,
        enrollments: { where: { status: 'ACTIVE' }, select: { classGroup: { select: { id: true, name: true } } } } }
    });
    return { data: students };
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
    const student = await this.prisma.student.create({
      data: {
        organizationId,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        email: normalizeStudentEmail(dto.email)?.toLowerCase() ?? null,
        phone: normalizeStudentPhone(dto.phone) ?? null
      },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true }
    });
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
