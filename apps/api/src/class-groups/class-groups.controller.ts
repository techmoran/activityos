import { Controller, Get } from '@nestjs/common';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('class-groups')
export class ClassGroupsController {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  @Get()
  async list() {
    const organizationId = await this.demoOrganization.getId();
    const groups = await this.prisma.classGroup.findMany({
      where: { organizationId, status: 'ACTIVE' }, orderBy: { name: 'asc' },
      select: { id: true, name: true, description: true, capacity: true, status: true,
        instructor: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } }
    });
    return { data: groups.map((group) => ({ ...group, enrolledCount: group._count.enrollments })) };
  }
}
