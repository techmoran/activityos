import { Controller, Get } from '@nestjs/common';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('instructors')
export class InstructorsController {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  @Get()
  async list() {
    const organizationId = await this.demoOrganization.getId();
    const data = await this.prisma.instructor.findMany({
      where: { organizationId, status: 'ACTIVE' }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, email: true, status: true,
        _count: { select: { classGroups: { where: { status: 'ACTIVE' } } } } }
    });
    return { data };
  }
}
