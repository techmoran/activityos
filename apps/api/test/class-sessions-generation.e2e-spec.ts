import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { getGenerationDates, getIsoWeekday, getTodayInTimezone, resolveLocalDateTime } from '../src/class-sessions/session-time';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Recurring class session generation API (PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let foreignOrganizationId: string;
  let foreignInstructorId: string;
  let foreignGroupId: string;
  let foreignScheduleId: string;
  let originalOrganizationSlug: string | undefined;
  const timeZone = 'America/Los_Angeles';

  beforeAll(async () => {
    originalOrganizationSlug = process.env.DEMO_ORGANIZATION_SLUG;
    const suffix = Date.now();
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) => new BadRequestException({
        message: 'Validation failed',
        fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]))
      })
    }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);

    const organization = await prisma.organization.create({
      data: { name: 'Temporary Session Generation Test Org', slug: `integration-session-generation-${suffix}`, timezone: timeZone }
    });
    organizationId = organization.id;
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;
    await prisma.organizationTimezoneVersion.create({
      data: { organizationId, timezone: timeZone, effectiveFrom: new Date(), provenance: 'INITIAL_SNAPSHOT' }
    });

    const foreignOrganization = await prisma.organization.create({
      data: { name: 'Temporary Foreign Session Generation Org', slug: `integration-session-generation-foreign-${suffix}`, timezone: timeZone }
    });
    foreignOrganizationId = foreignOrganization.id;
    const foreignInstructor = await prisma.instructor.create({
      data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Instructor' }
    });
    foreignInstructorId = foreignInstructor.id;
    const foreignGroup = await prisma.classGroup.create({
      data: { organizationId: foreignOrganizationId, instructorId: foreignInstructorId, name: 'Foreign Session Group' }
    });
    foreignGroupId = foreignGroup.id;
    const foreignSchedule = await prisma.recurringSchedule.create({
      data: { organizationId: foreignOrganizationId, classGroupId: foreignGroupId, dayOfWeek: 1, startTime: '17:00', endTime: '18:00' }
    });
    foreignScheduleId = foreignSchedule.id;
  });

  afterAll(async () => {
    if (organizationId && foreignOrganizationId) {
      await prisma.$transaction(async (tx) => {
        await tx.classSessionHistory.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] }, rescheduledFromSessionId: { not: null } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.recurringScheduleVersion.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: [organizationId, foreignOrganizationId] } } });
        await tx.organization.deleteMany({ where: { id: { in: [organizationId, foreignOrganizationId] } } });
      });
    }
    if (originalOrganizationSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalOrganizationSlug;
    await app.close();
  });

  async function makeGroup(name: string, instructorId?: string) {
    const instructor = instructorId ? undefined : await prisma.instructor.create({
      data: { organizationId, firstName: 'Session', lastName: `Instructor ${Date.now()}` }
    });
    return prisma.classGroup.create({
      data: { organizationId, instructorId: instructorId ?? instructor!.id, name }
    });
  }

  async function makeSchedule(classGroupId: string, dayOfWeek: number, startTime = '17:00', endTime = '18:00') {
    return prisma.recurringSchedule.create({ data: { organizationId, classGroupId, dayOfWeek, startTime, endTime } });
  }

  function weekdayDates(dayOfWeek: number, count: number) {
    const today = getTodayInTimezone(timeZone);
    const dates = getGenerationDates(today, new Date(Date.parse(`${today}T00:00:00Z`) + 55 * 86400000).toISOString().slice(0, 10), timeZone, today);
    return dates.filter((date) => getIsoWeekday(date) === dayOfWeek).slice(0, count);
  }

  function generate(classGroupId: string, scheduleId: string, fromDate: string, toDate: string, body: Record<string, unknown> = {}) {
    return request(app.getHttpServer())
      .post(`/api/v1/class-groups/${classGroupId}/schedules/${scheduleId}/generate`)
      .send({ fromDate, toDate, ...body });
  }

  it('generates local-weekday sessions with timezone snapshots, audit rows, idempotency, and concurrency safety', async () => {
    const group = await makeGroup('Generation idempotency group');
    const schedule = await makeSchedule(group.id, 1, '17:00', '18:00');
    const dates = weekdayDates(1, 3);
    expect(dates).toHaveLength(3);

    const first = await generate(group.id, schedule.id, dates[0], dates[2]).expect(201);
    expect(first.body.data).toMatchObject({ createdCount: 3, alreadyExistingCount: 0, skippedCount: 0, conflictCount: 0, timeZone });
    const sessions = await prisma.classSession.findMany({
      where: { organizationId, recurringScheduleId: schedule.id }, orderBy: { sessionDate: 'asc' }
    });
    expect(sessions).toHaveLength(3);
    expect(sessions.map((session) => session.sessionDate.toISOString().slice(0, 10))).toEqual(dates);
    for (const session of sessions) {
      const start = resolveLocalDateTime(session.sessionDate.toISOString().slice(0, 10), '17:00', timeZone);
      const end = resolveLocalDateTime(session.sessionDate.toISOString().slice(0, 10), '18:00', timeZone);
      expect(session).toMatchObject({ organizationId, classGroupId: group.id, instructorId: group.instructorId, recurringScheduleId: schedule.id, timeZone });
      if (start.kind === 'RESOLVED' && end.kind === 'RESOLVED') {
        expect(session.startsAt.getTime()).toBe(start.instant.getTime());
        expect(session.endsAt.getTime()).toBe(end.instant.getTime());
      }
    }
    expect(await prisma.classSessionHistory.count({ where: { organizationId } })).toBe(3);

    const retry = await generate(group.id, schedule.id, dates[0], dates[2]).expect(201);
    expect(retry.body.data).toMatchObject({ createdCount: 0, alreadyExistingCount: 3, skippedCount: 0 });

    const adjacent = await makeSchedule(group.id, 1, '18:00', '19:00');
    const concurrent = await Promise.all([
      generate(group.id, adjacent.id, dates[0], dates[2]).then((response) => response),
      generate(group.id, adjacent.id, dates[0], dates[2]).then((response) => response)
    ]);
    expect(concurrent.map((response) => response.status)).toEqual([201, 201]);
    expect(concurrent.map((response) => response.body.data.createdCount).sort()).toEqual([0, 3]);
    expect(await prisma.classSession.count({ where: { organizationId, recurringScheduleId: adjacent.id } })).toBe(3);
  });

  it('preserves generated session snapshots after schedule edits and archives referenced schedules', async () => {
    const group = await makeGroup('Session archival group');
    const schedule = await makeSchedule(group.id, 3);
    const date = weekdayDates(3, 1)[0];
    await generate(group.id, schedule.id, date, date).expect(201);
    const before = await prisma.classSession.findFirstOrThrow({ where: { organizationId, recurringScheduleId: schedule.id } });

    await request(app.getHttpServer()).patch(`/api/v1/class-groups/${group.id}/schedules/${schedule.id}`)
      .send({ startTime: '16:30', endTime: '17:30' }).expect(409);
    const effectiveFrom = getTodayInTimezone(timeZone);
    const nextDate = new Date(`${effectiveFrom}T00:00:00.000Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 14);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules/${schedule.id}/versions`).send({
      effectiveFrom: nextDate.toISOString().slice(0, 10), anchorLocalDate: effectiveFrom,
      confirmAnchor: true, weekdays: [3], startTime: '16:30', endTime: '17:30'
    }).expect(201);
    const afterEdit = await prisma.classSession.findUniqueOrThrow({ where: { id: before.id } });
    expect(afterEdit).toMatchObject({
      sessionDate: before.sessionDate, startTime: '17:00', endTime: '18:00', timeZone,
      startsAt: before.startsAt, endsAt: before.endsAt, instructorId: before.instructorId
    });

    const removed = await request(app.getHttpServer()).delete(`/api/v1/class-groups/${group.id}/schedules/${schedule.id}`).expect(200);
    expect(removed.body.data).toMatchObject({ id: schedule.id, deleted: false, archived: true });
    expect((await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: schedule.id } })).archivedAt).toBeInstanceOf(Date);
    expect(await prisma.classSession.findUnique({ where: { id: before.id } })).not.toBeNull();
    const list = await request(app.getHttpServer()).get(`/api/v1/class-groups/${group.id}/schedules`).expect(200);
    expect(list.body.data.schedules.map((entry: { id: string }) => entry.id)).not.toContain(schedule.id);
    expect(list.body.data.archivedSchedules.map((entry: { id: string }) => entry.id)).toContain(schedule.id);
    await generate(group.id, schedule.id, date, date).expect(400);

    const unreferencedGroup = await makeGroup('Unreferenced schedule deletion group');
    const unreferenced = await makeSchedule(unreferencedGroup.id, 5, '15:00', '16:00');
    const deleted = await request(app.getHttpServer()).delete(`/api/v1/class-groups/${unreferencedGroup.id}/schedules/${unreferenced.id}`).expect(200);
    expect(deleted.body.data).toMatchObject({ deleted: true, archived: false });
    expect(await prisma.recurringSchedule.findUnique({ where: { id: unreferenced.id } })).toBeNull();
  });

  it('reports same-group and cross-group recurring instructor conflicts', async () => {
    const group = await makeGroup('Conflicting generation group');
    const target = await makeSchedule(group.id, 4, '17:00', '18:00');
    const dates = weekdayDates(4, 2);

    const sameGroupSchedule = await makeSchedule(group.id, 4, '17:30', '18:30');
    const sameGroupResponse = await generate(group.id, target.id, dates[0], dates[1]).expect(201);
    expect(sameGroupResponse.body.data).toMatchObject({ createdCount: 0, conflictCount: 2, skippedCount: 2 });
    expect(sameGroupResponse.body.data.conflicts[0]).toMatchObject({
      type: 'RECURRING_SCHEDULE', conflictingScheduleId: sameGroupSchedule.id,
      conflictingClassGroupId: group.id, conflictingClassGroupName: group.name
    });
    expect(await prisma.classSession.count({ where: { organizationId, recurringScheduleId: target.id } })).toBe(0);

    await prisma.recurringSchedule.delete({ where: { id: sameGroupSchedule.id } });
    await prisma.recurringSchedule.delete({ where: { id: target.id } });
    const otherGroup = await makeGroup('Overlapping weekly template group', group.instructorId);
    const other = await makeSchedule(otherGroup.id, 4, '17:30', '18:30');
    const otherTargetGroup = await makeGroup('Cross-group generation target', group.instructorId);
    const otherTarget = await makeSchedule(otherTargetGroup.id, 4, '17:00', '18:00');
    const crossGroupResponse = await generate(otherTargetGroup.id, otherTarget.id, dates[0], dates[1]).expect(201);
    expect(crossGroupResponse.body.data.conflicts[0]).toMatchObject({
      type: 'RECURRING_SCHEDULE', conflictingScheduleId: other.id,
      conflictingClassGroupId: otherGroup.id, conflictingClassGroupName: otherGroup.name
    });
  });

  it('reports generated-session overlaps but permits adjacent sessions', async () => {
    const group = await makeGroup('Generated-session conflict group');
    const target = await makeSchedule(group.id, 5, '17:00', '18:00');
    const otherGroup = await makeGroup('Existing session conflict group', group.instructorId);
    const date = weekdayDates(5, 1)[0];
    const start = resolveLocalDateTime(date, '17:30', timeZone);
    const end = resolveLocalDateTime(date, '18:30', timeZone);
    if (start.kind !== 'RESOLVED' || end.kind !== 'RESOLVED') throw new Error('Test date unexpectedly falls in a DST transition.');
    const conflictingSession = await prisma.classSession.create({
      data: {
        organizationId, classGroupId: otherGroup.id, instructorId: group.instructorId, recurringScheduleId: null,
        sessionDate: new Date(`${date}T00:00:00.000Z`), startTime: '17:30', endTime: '18:30', timeZone,
        startsAt: start.instant, endsAt: end.instant
      }
    });
    const response = await generate(group.id, target.id, date, date).expect(201);
    expect(response.body.data).toMatchObject({ createdCount: 0, conflictCount: 1, conflicts: [{ type: 'CLASS_SESSION', conflictingSessionId: conflictingSession.id }] });

    const adjacentGroup = await makeGroup('Adjacent generated-session group', group.instructorId);
    const adjacentSchedule = await makeSchedule(adjacentGroup.id, 5, '18:30', '19:30');
    const adjacent = await generate(adjacentGroup.id, adjacentSchedule.id, date, date).expect(201);
    expect(adjacent.body.data).toMatchObject({ createdCount: 1, conflictCount: 0 });
  });

  it('blocks generation for inactive groups and instructors and hides cross-organization schedules', async () => {
    const group = await makeGroup('Inactive generation group');
    const schedule = await makeSchedule(group.id, 6);
    const date = weekdayDates(6, 1)[0];
    await prisma.classGroup.update({ where: { id: group.id }, data: { status: 'INACTIVE' } });
    const inactiveGroup = await generate(group.id, schedule.id, date, date).expect(400);
    expect(inactiveGroup.body.error.fields.classGroupId).toContain('Activate');
    await prisma.classGroup.update({ where: { id: group.id }, data: { status: 'ACTIVE' } });
    await prisma.instructor.update({ where: { id: group.instructorId }, data: { status: 'INACTIVE' } });
    const inactiveInstructor = await generate(group.id, schedule.id, date, date).expect(400);
    expect(inactiveInstructor.body.error.fields.instructorId).toContain('active instructor');
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${foreignGroupId}/schedules/${foreignScheduleId}/generate`)
      .send({ fromDate: date, toDate: date }).expect(404);
  });

  it('rolls back all session inserts when PostgreSQL rejects a generated row', async () => {
    const group = await makeGroup('Rollback generation group');
    const schedule = await makeSchedule(group.id, 7);
    const dates = weekdayDates(7, 2);
    const triggerName = 'activityos_test_fail_class_session_generation_trigger';
    const functionName = 'activityos_test_fail_class_session_generation';
    try {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${triggerName} ON "class_sessions"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${functionName}()`);
      await prisma.$executeRawUnsafe(
        `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $function$ BEGIN RAISE EXCEPTION 'forced class session insert failure'; END; $function$`
      );
      await prisma.$executeRawUnsafe(`CREATE TRIGGER ${triggerName} BEFORE INSERT ON "class_sessions" FOR EACH ROW EXECUTE FUNCTION ${functionName}()`);
      await generate(group.id, schedule.id, dates[0], dates[1]).expect(500);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${triggerName} ON "class_sessions"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${functionName}()`);
    }
    expect(await prisma.classSession.count({ where: { organizationId, recurringScheduleId: schedule.id } })).toBe(0);
    expect(await prisma.classSessionHistory.count({
      where: { organizationId, classSession: { recurringScheduleId: schedule.id } }
    })).toBe(0);
  });
});
