import {recordApproval} from '../common/admin-approval';
import {SchedulingPreferencesDto} from './dto/scheduling-preferences.dto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isValidIanaTimezone } from '../class-sessions/session-time';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';

const organizationTimezoneSelect = { id: true, name: true, timezone: true } satisfies Prisma.OrganizationSelect;

@Injectable()
export class OrganizationTimezoneService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  async get() {
    const id = await this.demoOrganization.getId();
    return this.prisma.organization.findUniqueOrThrow({ where: { id }, select: organizationTimezoneSelect });
  }

  async preferences(){const id=await this.demoOrganization.getId();const org=await this.prisma.organization.findUniqueOrThrow({where:{id},select:{acceptMakeUpBookingsByDefault:true,makeUpEligibilityCriteria:true}});return {acceptMakeUpBookingsByDefault:org.acceptMakeUpBookingsByDefault,eligibleReplacementCriteria:org.makeUpEligibilityCriteria};}
  async savePreferences(dto:SchedulingPreferencesDto){const id=await this.demoOrganization.getId();return this.prisma.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM organizations WHERE id=${id}::uuid FOR UPDATE`;
   const before=await tx.organization.findUniqueOrThrow({where:{id}});
   if(before.acceptMakeUpBookingsByDefault!==dto.acceptMakeUpBookingsByDefault||JSON.stringify(before.makeUpEligibilityCriteria)!==JSON.stringify(dto.eligibleReplacementCriteria)){
    await tx.organization.update({where:{id},data:{acceptMakeUpBookingsByDefault:dto.acceptMakeUpBookingsByDefault,makeUpEligibilityCriteria:dto.eligibleReplacementCriteria}});
    await recordApproval(tx,id,'SCHEDULING_PREFERENCES',id,{operatorName:'Local organization administrator',approvalReference:'Organization Profile save'},undefined,{before:{default:before.acceptMakeUpBookingsByDefault,criteria:before.makeUpEligibilityCriteria},after:dto},true);
   }
   return {acceptMakeUpBookingsByDefault:dto.acceptMakeUpBookingsByDefault,eligibleReplacementCriteria:dto.eligibleReplacementCriteria};
  });}

  async update(timezone: string) {
    if (!isValidIanaTimezone(timezone)) {
      throw new BadRequestException({
        message: 'Validation failed',
        fields: { timezone: 'Use a valid IANA timezone identifier.' }
      });
    }

    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      // Schedule creation takes this same row lock, so a timezone change cannot
      // race past the existing rule that schedules block timezone changes.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException('Organization not found');

      const organization = await tx.organization.findUnique({
        where: { id: organizationId }, select: organizationTimezoneSelect
      });
      if (!organization) throw new NotFoundException('Organization not found');
      if (!isValidIanaTimezone(organization.timezone)) {
        throw new ConflictException({
          message: 'Organization timezone history is inconsistent',
          fields: { timezone: 'Resolve the invalid current organization timezone before changing it.' }
        });
      }

      const history = await tx.organizationTimezoneVersion.findMany({
        where: { organizationId }, orderBy: { effectiveFrom: 'asc' }
      });
      let activeVersion = history.filter((version) => version.effectiveTo === null);
      if (activeVersion.length > 1) {
        throw this.inconsistentHistory('More than one open timezone version exists.');
      }

      if (history.length === 0) {
        // This covers organizations created after the migration or by a local
        // development fixture. It is a technical snapshot, not an inferred
        // historical business-effective date.
        const baselineAt = await this.databaseInstant(tx);
        const baseline = await tx.organizationTimezoneVersion.create({
          data: {
            organizationId,
            timezone: organization.timezone,
            effectiveFrom: baselineAt,
            provenance: 'INITIAL_SNAPSHOT'
          }
        });
        history.push(baseline);
        activeVersion = [baseline];
      }

      if (activeVersion.length !== 1 || activeVersion[0].timezone !== organization.timezone) {
        throw this.inconsistentHistory('The open timezone version does not match the organization timezone mirror.');
      }

      if (organization.timezone === timezone) return organization;

      const recurringScheduleCount = await tx.recurringSchedule.count({ where: { organizationId } });
      if (recurringScheduleCount > 0) {
        throw new BadRequestException({
          message: 'The organization timezone cannot be changed while recurring schedules exist',
          fields: { timezone: 'Remove all existing recurring schedules before changing the organization timezone.' }
        });
      }

      // One database timestamp is the exact UTC boundary: the old interval is
      // half-open [effectiveFrom, boundary), and the new interval starts at it.
      const effectiveAt = await this.databaseInstant(tx);
      if (effectiveAt.getTime() <= activeVersion[0].effectiveFrom.getTime()) {
        throw this.inconsistentHistory('The database clock is not after the current timezone version start.');
      }

      await tx.organizationTimezoneVersion.update({
        where: { id: activeVersion[0].id }, data: { effectiveTo: effectiveAt }
      });
      await tx.organizationTimezoneVersion.create({
        data: {
          organizationId,
          timezone,
          effectiveFrom: effectiveAt,
          provenance: 'PROVIDER_CONFIRMED'
        }
      });

      return tx.organization.update({
        where: { id: organizationId }, data: { timezone }, select: organizationTimezoneSelect
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async databaseInstant(tx: Prisma.TransactionClient): Promise<Date> {
    const rows = await tx.$queryRaw<Array<{ instant: Date }>>`SELECT clock_timestamp() AS "instant"`;
    if (!rows[0]?.instant) throw new ConflictException('Unable to read a database timestamp for timezone versioning');
    return rows[0].instant;
  }

  private inconsistentHistory(detail: string) {
    return new ConflictException({
      message: 'Organization timezone history is inconsistent',
      fields: { timezone: detail }
    });
  }
}
