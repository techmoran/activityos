import { Injectable } from '@nestjs/common';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  async getSummary() {
    const organizationId = await this.demoOrganization.getId();
    const [studentCount, classGroupCount, instructorCount, recentStudents, classGroups] = await Promise.all([
      this.prisma.student.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.classGroup.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.instructor.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.student.findMany({
        where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 5,
        select: { id: true, firstName: true, lastName: true, email: true, status: true, createdAt: true,
          enrollments: { where: { status: 'ACTIVE' }, select: { classGroup: { select: { name: true } } } } }
      }),
      this.prisma.classGroup.findMany({
        where: { organizationId, status: 'ACTIVE' }, orderBy: { name: 'asc' },
        select: { id: true, name: true, capacity: true, instructor: { select: { firstName: true, lastName: true } },
          _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } }
      })
    ]);

    return {
      data: {
        organization: { name: (await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } })).name },
        counts: { students: studentCount, classGroups: classGroupCount, instructors: instructorCount },
        recentStudents,
        classGroups: classGroups.map((group) => ({
          id: group.id,
          name: group.name,
          capacity: group.capacity,
          instructorName: `${group.instructor.firstName} ${group.instructor.lastName}`,
          enrolledCount: group._count.enrollments
        }))
      }
    };
  }
}
