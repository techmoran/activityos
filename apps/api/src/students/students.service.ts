import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStudentDto } from './dto/create-student.dto';

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  async list() {
    const organizationId = await this.demoOrganization.getId();
    const students = await this.prisma.student.findMany({
      where: { organizationId }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true,
        enrollments: { where: { status: 'ACTIVE' }, select: { classGroup: { select: { id: true, name: true } } } } }
    });
    return { data: students };
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
    const student = await this.prisma.student.findFirst({
      where: { id, organizationId },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true,
        enrollments: { select: { id: true, status: true, enrolledAt: true, classGroup: { select: { id: true, name: true } } } } }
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
        email: dto.email?.trim().toLowerCase() || null,
        phone: dto.phone?.trim() || null
      },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true }
    });
    return { data: student };
  }
}
