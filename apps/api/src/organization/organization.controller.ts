import { Body, Controller, Get, Patch } from '@nestjs/common';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateTimezoneDto } from './dto/update-timezone.dto';

@Controller('organization')
export class OrganizationController {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  @Get()
  async get() {
    const id = await this.demoOrganization.getId();
    const data = await this.prisma.organization.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, timezone: true } });
    return { data };
  }

  @Patch('timezone')
  async updateTimezone(@Body() dto: UpdateTimezoneDto) {
    const id = await this.demoOrganization.getId();
    const data = await this.prisma.organization.update({ where: { id }, data: { timezone: dto.timezone }, select: { id: true, name: true, timezone: true } });
    return { data };
  }
}
