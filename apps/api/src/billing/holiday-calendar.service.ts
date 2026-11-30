import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { PrismaService } from '../prisma/prisma.service';
import { calendarDate, federalHolidays } from './billing-calendar';

@Injectable()
export class HolidayCalendarService {
  constructor(private readonly db: PrismaService) {}

  async list(organizationId: string, year: number) {
    const from = calendarDate(`${year}-01-01`);
    const to = calendarDate(`${year}-12-31`);
    const [organization, closures] = await Promise.all([
      this.db.organization.findUniqueOrThrow({where: {id: organizationId}, select: {timezone: true}}),
      this.db.holidayClosure.findMany({
        where: {organizationId, OR: [{startsOn: {lte: to}, endsOn: {gte: from}}, {nominalDate: {gte: from, lte: to}}]},
        orderBy: [{startsOn: 'asc'}, {name: 'asc'}]
      })
    ]);
    return {timezone: organization.timezone, closures};
  }

  async import(organizationId: string, year: number) {
    await this.db.$transaction(async tx => {
      await lockOrganizationRow(tx, organizationId);
      await tx.holidayClosure.createMany({
        data: [year, year + 1].flatMap(federalHolidays)
          .filter(item => item.nominalDate.getUTCFullYear() === year || item.startsOn.getUTCFullYear() === year)
          .map(item => ({...item, organizationId})),
        skipDuplicates: true
      });
    });
    return this.list(organizationId, year);
  }

  async save(organizationId: string, input: {name: string; startsOn: string; endsOn: string; enabled: boolean}, id?: string) {
    const startsOn = calendarDate(input.startsOn);
    const endsOn = calendarDate(input.endsOn);
    if (endsOn < startsOn) throw new BadRequestException('The end date must be on or after the start date.');
    return this.db.$transaction(async tx => {
      await lockOrganizationRow(tx, organizationId);
      const current = id ? await tx.holidayClosure.findFirst({where: {id, organizationId}}) : null;
      if (id && !current) throw new NotFoundException('Closure not found.');
      const name = input.name.trim();
      if (!name) throw new BadRequestException('Enter a closure name.');
      const duplicate = await tx.holidayClosure.findFirst({where: {
        organizationId, ...(id ? {id: {not: id}} : {}),
        OR: [{name, startsOn, endsOn}, ...(input.enabled ? [{enabled: true, startsOn: {lte: endsOn}, endsOn: {gte: startsOn}}] : [])]
      }});
      if (duplicate) throw new ConflictException(`This range overlaps ${duplicate.name} or duplicates an existing closure.`);
      if (input.enabled) {
        const impacts = await tx.$queryRaw<Array<{id: string; group: string; day: string; bookings: string[]}>>`
          SELECT s.id, g.name AS "group", ((s.starts_at AT TIME ZONE o.timezone)::date)::text AS day,
            ARRAY(SELECT b.id::text FROM make_up_bookings b WHERE b.organization_id=s.organization_id
              AND b.status='CONFIRMED'
              AND make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id)=s.id) AS bookings
          FROM class_sessions s JOIN organizations o ON o.id=s.organization_id
          JOIN class_groups g ON g.id=s.class_group_id AND g.organization_id=s.organization_id
          WHERE s.organization_id=${organizationId}::uuid AND s.status='SCHEDULED' AND s.starts_at>=clock_timestamp()
            AND (s.starts_at AT TIME ZONE o.timezone)::date BETWEEN ${startsOn}::date AND ${endsOn}::date
          ORDER BY s.starts_at, s.id`;
        if (impacts.length) return {saved: false as const, impacts};
      }
      const data = {name, startsOn, endsOn, enabled: input.enabled};
      const closure = current
        ? await tx.holidayClosure.update({where: {id: current.id}, data})
        : await tx.holidayClosure.create({data: {...data, organizationId}});
      return {saved: true as const, closure};
    }, {isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted});
  }

  async remove(organizationId: string, id: string) {
    return this.db.$transaction(async tx => {
      await lockOrganizationRow(tx, organizationId);
      const deleted = await tx.holidayClosure.deleteMany({where: {organizationId, id}});
      if (!deleted.count) throw new NotFoundException('Closure not found.');
      return {deleted: true};
    });
  }
}
