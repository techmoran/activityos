import { BadRequestException, Body, Controller, Get, NotFoundException, Patch } from '@nestjs/common';
import { Prisma } from '@prisma/client';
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
    const data = await this.prisma.$transaction(async (tx) => {
      const lockedOrganizations = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "organizations" WHERE "id" = ${id}::uuid FOR UPDATE
      `;
      if (lockedOrganizations.length === 0) throw new NotFoundException('Organization not found');

      const current = await tx.organization.findUniqueOrThrow({
        where: { id }, select: { id: true, name: true, timezone: true }
      });
      if (current.timezone === dto.timezone) return current;

      const scheduleCount = await tx.recurringSchedule.count({ where: { organizationId: id } });
      if (scheduleCount > 0) {
        throw new BadRequestException({
          message: 'The organization timezone cannot be changed while recurring schedules exist',
          fields: { timezone: 'Remove all existing recurring schedules before changing the organization timezone.' }
        });
      }

      return tx.organization.update({
        where: { id }, data: { timezone: dto.timezone }, select: { id: true, name: true, timezone: true }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    return { data };
  }
}
