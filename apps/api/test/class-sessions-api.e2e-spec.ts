import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { getIsoWeekday, resolveLocalDateTime } from '../src/class-sessions/session-time';
import { PrismaService } from '../src/prisma/prisma.service';
import { OccurrenceResolverService } from '../src/class-groups/occurrence-resolver.service';

describe('Class session management API (PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let foreignOrganizationId: string;
  let instructorAId: string;
  let instructorBId: string;
  let foreignInstructorId: string;
  let groupAId: string;
  let groupBId: string;
  let foreignGroupId: string;
  let timezoneVersionId: string;
  let originalSlug: string | undefined;
  const organizationIds: string[] = [];
  const timezone = 'America/Los_Angeles';

  beforeAll(async () => {
    originalSlug = process.env.DEMO_ORGANIZATION_SLUG;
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

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const organization = await prisma.organization.create({
      data: { name: 'Temporary Session API Test Org', slug: `integration-session-api-${suffix}`, timezone }
    });
    organizationId = organization.id;
    organizationIds.push(organization.id);
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;
    timezoneVersionId = (await prisma.organizationTimezoneVersion.create({ data: {
      organizationId, timezone, effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'INITIAL_SNAPSHOT'
    } })).id;
    const foreignOrganization = await prisma.organization.create({
      data: { name: 'Temporary Foreign Session API Org', slug: `integration-session-api-foreign-${suffix}`, timezone }
    });
    foreignOrganizationId = foreignOrganization.id;
    organizationIds.push(foreignOrganization.id);

    const [instructorA, instructorB, foreignInstructor] = await Promise.all([
      prisma.instructor.create({ data: { organizationId, firstName: 'Session', lastName: 'Alpha' } }),
      prisma.instructor.create({ data: { organizationId, firstName: 'Session', lastName: 'Beta' } }),
      prisma.instructor.create({ data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Session' } })
    ]);
    instructorAId = instructorA.id;
    instructorBId = instructorB.id;
    foreignInstructorId = foreignInstructor.id;
    const [groupA, groupB, foreignGroup] = await Promise.all([
      prisma.classGroup.create({ data: { organizationId, instructorId: instructorAId, name: 'Session API Group Alpha' } }),
      prisma.classGroup.create({ data: { organizationId, instructorId: instructorAId, name: 'Session API Group Beta' } }),
      prisma.classGroup.create({ data: { organizationId: foreignOrganizationId, instructorId: foreignInstructorId, name: 'Foreign Session API Group' } })
    ]);
    groupAId = groupA.id;
    groupBId = groupB.id;
    foreignGroupId = foreignGroup.id;
    await prisma.classGroupInstructorAssignment.createMany({ data: [
      { organizationId, classGroupId: groupAId, instructorId: instructorAId, effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'PROVIDER_CREATED' },
      { organizationId, classGroupId: groupBId, instructorId: instructorAId, effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'PROVIDER_CREATED' }
    ] });
  });

  afterAll(async () => {
    if (prisma && organizationIds.length) {
      await prisma.$transaction(async (tx) => {
        await tx.classSessionHistory.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds }, rescheduledFromSessionId: { not: null } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroupInstructorAssignment.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedulePause.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringScheduleVersion.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.organization.deleteMany({ where: { id: { in: organizationIds } } });
      });
    }
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app?.close();
  });

  function createSession(data: {
    classGroupId?: string; instructorId?: string; sessionDate: string;
    startTime?: string; endTime?: string; ambiguousTimeResolution?: string;
  }) {
    return request(app.getHttpServer()).post('/api/v1/class-sessions').send({
      classGroupId: groupAId,
      instructorId: instructorAId,
      startTime: '17:00',
      endTime: '18:00',
      ...data
    });
  }

  async function createScheduleVersion(schedule: { id: string; classGroupId: string; dayOfWeek: number; startTime: string; endTime: string }, anchorDate: string) {
    return prisma.recurringScheduleVersion.create({ data: {
      scheduleId: schedule.id, organizationId, classGroupId: schedule.classGroupId, timezoneVersionId,
      effectiveFrom: new Date(`${anchorDate}T00:00:00.000Z`), anchorLocalDate: new Date(`${anchorDate}T00:00:00.000Z`),
      anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED', frequency: 'WEEKLY', interval: 1,
      pattern: 'WEEKLY_DAYS', weekdayMask: 1 << (schedule.dayOfWeek - 1),
      startTime: schedule.startTime, endTime: schedule.endTime, ambiguousTimeResolution: 'EARLIER'
    } });
  }

  it('creates one-time sessions with timezone snapshots, computed instants, and CREATED history', async () => {
    const response = await createSession({ sessionDate: '2030-01-07' }).expect(201);
    const session = response.body.data;
    expect(session).toMatchObject({
      classGroupId: groupAId, instructorId: instructorAId, recurringScheduleId: null,
      sessionDate: '2030-01-07', startTime: '17:00', endTime: '18:00', timeZone: timezone, status: 'SCHEDULED'
    });
    const resolvedStart = resolveLocalDateTime('2030-01-07', '17:00', timezone);
    const resolvedEnd = resolveLocalDateTime('2030-01-07', '18:00', timezone);
    if (resolvedStart.kind !== 'RESOLVED' || resolvedEnd.kind !== 'RESOLVED') throw new Error('Unexpected DST transition in test fixture.');
    expect(new Date(session.startsAt).getTime()).toBe(resolvedStart.instant.getTime());
    expect(new Date(session.endsAt).getTime()).toBe(resolvedEnd.instant.getTime());
    expect(session.history).toHaveLength(1);
    expect(session.history[0]).toMatchObject({ changeType: 'CREATED', actorId: null, previousValues: null });
    expect(await prisma.classSession.count({ where: { id: session.id, organizationId, recurringScheduleId: null } })).toBe(1);
  });

  it('lists by local session date, group, instructor, status and stable pagination, and returns scoped details', async () => {
    const created = await createSession({ sessionDate: '2030-01-14' }).expect(201);
    await createSession({ classGroupId: groupBId, sessionDate: '2030-01-15', startTime: '09:00', endTime: '10:00' }).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/cancel`).send({ reason: 'Test cancellation' }).expect(201);

    const byRange = await request(app.getHttpServer()).get('/api/v1/class-sessions')
      .query({ fromDate: '2030-01-14', toDate: '2030-01-15', classGroupId: groupAId, status: 'CANCELLED' }).expect(200);
    expect(byRange.body.data).toHaveLength(1);
    expect(byRange.body.data[0]).toMatchObject({ id: created.body.data.id, sessionDate: '2030-01-14' });
    expect(byRange.body.meta).toMatchObject({ page: 1, pageSize: 25, total: 1, pageCount: 1 });
    const byInstructor = await request(app.getHttpServer()).get('/api/v1/class-sessions')
      .query({ instructorId: instructorAId, page: 1, pageSize: 1 }).expect(200);
    expect(byInstructor.body.data).toHaveLength(1);
    expect(byInstructor.body.meta.total).toBeGreaterThan(1);

    const detail = await request(app.getHttpServer()).get(`/api/v1/class-sessions/${created.body.data.id}`).expect(200);
    expect(detail.body.data).toMatchObject({
      id: created.body.data.id, classGroup: { id: groupAId }, instructor: { id: instructorAId },
      recurringSchedule: null, status: 'CANCELLED', cancellationReason: 'Test cancellation'
    });
    expect(detail.body.data.history.map((entry: { changeType: string }) => entry.changeType)).toEqual(['CREATED', 'CANCELLED']);
  });

  it('keeps historical sessions visible when their recurring source is archived', async () => {
    const date = '2030-01-21';
    const schedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupAId, dayOfWeek: getIsoWeekday(date), startTime: '17:00', endTime: '18:00' }
    });
    const start = resolveLocalDateTime(date, '17:00', timezone);
    const end = resolveLocalDateTime(date, '18:00', timezone);
    if (start.kind !== 'RESOLVED' || end.kind !== 'RESOLVED') throw new Error('Unexpected DST transition in fixture.');
    const session = await prisma.classSession.create({
      data: {
        organizationId, classGroupId: groupAId, instructorId: instructorAId,
        recurringScheduleId: schedule.id, sessionDate: new Date(`${date}T00:00:00Z`),
        startTime: '17:00', endTime: '18:00', timeZone: timezone,
        startsAt: start.instant, endsAt: end.instant, status: 'SCHEDULED'
      }
    });
    await prisma.recurringSchedule.update({ where: { id: schedule.id }, data: { archivedAt: new Date() } });
    const list = await request(app.getHttpServer()).get('/api/v1/class-sessions')
      .query({ fromDate: date, toDate: date, classGroupId: groupAId }).expect(200);
    expect(list.body.data.map((entry: { id: string }) => entry.id)).toContain(session.id);
    expect(list.body.data.find((entry: { id: string }) => entry.id === session.id).recurringSchedule).toMatchObject({ id: schedule.id });
    const detail = await request(app.getHttpServer()).get(`/api/v1/class-sessions/${session.id}`).expect(200);
    expect(detail.body.data.recurringSchedule).toMatchObject({ id: schedule.id, archivedAt: expect.any(String) });
  });

  it('validates local date/time, timezone ambiguity, group/instructor ownership, and active state', async () => {
    await createSession({ sessionDate: '2030-02-30' }).expect(400);
    await createSession({ sessionDate: '2030-02-04', startTime: '25:00' }).expect(400);
    await createSession({ sessionDate: '2027-03-14', startTime: '02:30', endTime: '03:30' }).expect(400);
    await createSession({ sessionDate: '2027-11-07', startTime: '01:30', endTime: '02:30' }).expect(400);
    await createSession({ sessionDate: '2027-11-07', startTime: '01:30', endTime: '02:30', ambiguousTimeResolution: 'EARLIER' }).expect(201);
    const later = await createSession({ classGroupId: groupBId, instructorId: instructorBId, sessionDate: '2027-11-07', startTime: '01:30', endTime: '02:30', ambiguousTimeResolution: 'LATER' }).expect(201);
    expect(later.body.data.startsAt).toBe('2027-11-07T09:30:00.000Z');
    await createSession({ classGroupId: foreignGroupId, sessionDate: '2030-02-04' }).expect(404);
    await createSession({ instructorId: foreignInstructorId, sessionDate: '2030-02-04' }).expect(400);
    await prisma.classGroup.update({ where: { id: groupAId }, data: { status: 'INACTIVE' } });
    await createSession({ sessionDate: '2030-02-05' }).expect(400);
    await prisma.classGroup.update({ where: { id: groupAId }, data: { status: 'ACTIVE' } });
    await prisma.instructor.update({ where: { id: instructorBId }, data: { status: 'INACTIVE' } });
    await createSession({ instructorId: instructorBId, sessionDate: '2030-02-06' }).expect(400);
    await prisma.instructor.update({ where: { id: instructorBId }, data: { status: 'ACTIVE' } });
  });

  it('rejects overlaps with sessions and recurring templates while allowing adjacent times', async () => {
    const date = '2030-04-02';
    const schedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupAId, dayOfWeek: getIsoWeekday(date), startTime: '17:00', endTime: '18:00' }
    });
    await createScheduleVersion(schedule, date); // Valid structured recurrence, not an orphan legacy template.
    await createSession({ sessionDate: date, startTime: '17:30', endTime: '18:30' })
      .expect(process.env.SCHEDULING_SAFETY_ENABLED === 'true' ? 409 : 400).expect((response) => {
        if (process.env.SCHEDULING_SAFETY_ENABLED === 'true') { expect(response.body.error.reasonCode).toBe('SCHEDULING_CONFLICT'); expect(JSON.stringify(response.body.error.conflicts)).toContain(schedule.id); }
        else expect(response.body.error.fields.instructorId).toContain(schedule.id);
      });
    const adjacent = await createSession({ sessionDate: date, startTime: '18:00', endTime: '19:00' }).expect(201);
    await createSession({ classGroupId: groupBId, sessionDate: date, startTime: '18:30', endTime: '19:30' })
      .expect(400).expect((response) => expect(response.body.error.fields.instructorId).toContain(adjacent.body.data.id));
    await createSession({ classGroupId: groupBId, sessionDate: date, startTime: '19:00', endTime: '20:00' }).expect(201);
    await prisma.recurringScheduleVersion.deleteMany({ where: { scheduleId: schedule.id, organizationId } });
    await prisma.recurringSchedule.delete({ where: { id: schedule.id } });
  });

  it('edits eligible sessions in place and keeps original values in history', async () => {
    const created = await createSession({ sessionDate: '2030-05-06' }).expect(201);
    const before = created.body.data;
    const edited = await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${before.id}`)
      .send({ sessionDate: '2030-05-07', startTime: '16:00', endTime: '17:00', instructorId: instructorBId }).expect(200);
    expect(edited.body.data).toMatchObject({
      id: before.id, classGroupId: groupAId, instructorId: instructorBId,
      recurringScheduleId: null, sessionDate: '2030-05-07', startTime: '16:00', endTime: '17:00', timeZone: timezone
    });
    expect(edited.body.data.history).toHaveLength(2);
    expect(edited.body.data.history[1]).toMatchObject({
      changeType: 'UPDATED', previousValues: { sessionDate: '2030-05-06', startTime: '17:00', instructorId: instructorAId },
      newValues: { sessionDate: '2030-05-07', startTime: '16:00', instructorId: instructorBId }
    });
    expect(await prisma.classSession.findUniqueOrThrow({ where: { id: before.id } })).toMatchObject({ instructorId: instructorBId });
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${before.id}`).send({ organizationId: foreignOrganizationId }).expect(400);
  });

  it('cancels without deleting and rejects later ordinary edits', async () => {
    const created = await createSession({ sessionDate: '2030-06-03' }).expect(201);
    const cancelled = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/cancel`)
      .send({ reason: 'Instructor unavailable' }).expect(201);
    expect(cancelled.body.data).toMatchObject({ id: created.body.data.id, status: 'CANCELLED', cancellationReason: 'Instructor unavailable' });
    expect(await prisma.classSession.findUnique({ where: { id: created.body.data.id } })).not.toBeNull();
    expect(cancelled.body.data.history.at(-1)).toMatchObject({ changeType: 'CANCELLED', previousValues: { status: 'SCHEDULED' } });
    await createSession({ classGroupId: groupBId, sessionDate: '2030-06-03' }).expect(201);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${created.body.data.id}`).send({ startTime: '18:00' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/cancel`).send({ reason: 'Again' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/reschedule`)
      .send({ sessionDate: '2030-06-04', startTime: '17:00', endTime: '18:00' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/cancel`).send({ reason: ' ' }).expect(400);

    const completed = await createSession({ sessionDate: '2030-06-04' }).expect(201);
    await prisma.classSession.update({ where: { id: completed.body.data.id }, data: { status: 'COMPLETED' } });
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${completed.body.data.id}`).send({ startTime: '18:00' }).expect(400);
    await createSession({ classGroupId: groupBId, sessionDate: '2030-06-04' }).expect(201);
  });

  it('reschedules atomically to a linked one-time replacement and records both histories', async () => {
    const created = await createSession({ sessionDate: '2030-07-01' }).expect(201);
    const response = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/reschedule`)
      .send({ sessionDate: '2030-07-03', startTime: '18:00', endTime: '19:00', instructorId: instructorBId }).expect(201);
    const { original, replacement } = response.body.data;
    expect(original).toMatchObject({ id: created.body.data.id, status: 'CANCELLED', rescheduledTo: { id: replacement.id } });
    expect(replacement).toMatchObject({
      status: 'SCHEDULED', classGroupId: groupAId,
      instructorId: instructorBId, recurringScheduleId: null, rescheduledFromSessionId: original.id,
      sessionDate: '2030-07-03', startTime: '18:00', endTime: '19:00'
    });
    expect(replacement.id).not.toBe(original.id);
    expect(original.history.at(-1)).toMatchObject({ changeType: 'RESCHEDULED', newValues: { replacementSessionId: replacement.id } });
    expect(replacement.history).toHaveLength(1);
    expect(replacement.history[0]).toMatchObject({ changeType: 'RESCHEDULED', previousValues: null, newValues: { sourceSessionId: original.id } });
    expect(await prisma.classSession.count({ where: { organizationId, rescheduledFromSessionId: original.id } })).toBe(1);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.body.data.id}/reschedule`)
      .send({ sessionDate: '2030-07-04', startTime: '18:00', endTime: '19:00' }).expect(400);
  });

  it('rolls back failed rescheduling and serializes concurrent reschedule retries', async () => {
    const source = await createSession({ sessionDate: '2030-08-05' }).expect(201);
    await createSession({ classGroupId: groupBId, sessionDate: '2030-08-07', startTime: '17:30', endTime: '18:30' }).expect(201);
    const failed = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${source.body.data.id}/reschedule`)
      .send({ sessionDate: '2030-08-07', startTime: '17:45', endTime: '18:15' }).expect(400);
    expect(failed.body.error.fields.instructorId).toContain('session');
    expect(await prisma.classSession.findUniqueOrThrow({ where: { id: source.body.data.id } })).toMatchObject({ status: 'SCHEDULED' });
    expect(await prisma.classSession.count({ where: { organizationId, rescheduledFromSessionId: source.body.data.id } })).toBe(0);

    const concurrentSource = await createSession({ sessionDate: '2030-08-12' }).expect(201);
    const attempts = await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/class-sessions/${concurrentSource.body.data.id}/reschedule`).send({ sessionDate: '2030-08-14', startTime: '17:00', endTime: '18:00' }),
      request(app.getHttpServer()).post(`/api/v1/class-sessions/${concurrentSource.body.data.id}/reschedule`).send({ sessionDate: '2030-08-15', startTime: '17:00', endTime: '18:00' })
    ]);
    expect(attempts.map((attempt) => attempt.status).sort()).toEqual([201, 400]);
    expect(await prisma.classSession.count({ where: { organizationId, rescheduledFromSessionId: concurrentSource.body.data.id } })).toBe(1);
  });

  it('serializes concurrent overlapping creations so only one scheduled session commits', async () => {
    const results = await Promise.all([
      createSession({ classGroupId: groupAId, sessionDate: '2030-09-02', startTime: '12:00', endTime: '13:00' }),
      createSession({ classGroupId: groupBId, sessionDate: '2030-09-02', startTime: '12:30', endTime: '13:30' })
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);
    expect(await prisma.classSession.count({
      where: { organizationId, sessionDate: new Date('2030-09-02T00:00:00Z'), instructorId: instructorAId, status: 'SCHEDULED' }
    })).toBe(1);
  });

  it('projects the active weekly timetable and prefers persisted recurring and one-time occurrences without writes', async () => {
    const monday = '2040-01-02';
    const tuesday = '2040-01-03';
    const wednesday = '2040-01-04';
    const thursday = '2040-01-05';
    const groupC = await prisma.classGroup.create({
      data: { organizationId, instructorId: instructorBId, name: 'Session API Group Gamma' }
    });
    await prisma.classGroupInstructorAssignment.create({ data: {
      organizationId, classGroupId: groupC.id, instructorId: instructorBId,
      effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'PROVIDER_CREATED'
    } });
    const inactiveGroup = await prisma.classGroup.create({
      data: { organizationId, instructorId: instructorAId, name: 'Inactive Projection Group', status: 'INACTIVE' }
    });
    await prisma.classGroupInstructorAssignment.create({ data: {
      organizationId, classGroupId: inactiveGroup.id, instructorId: instructorAId,
      effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'PROVIDER_CREATED'
    } });
    const mondaySchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupAId, dayOfWeek: getIsoWeekday(monday), startTime: '15:00', endTime: '16:00' }
    });
    const tuesdaySchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupC.id, dayOfWeek: getIsoWeekday(tuesday), startTime: '17:00', endTime: '18:00' }
    });
    const thursdaySchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupC.id, dayOfWeek: getIsoWeekday(thursday), startTime: '17:00', endTime: '18:00' }
    });
    const fridaySchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupAId, dayOfWeek: getIsoWeekday('2040-01-06'), startTime: '19:00', endTime: '20:00' }
    });
    await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: inactiveGroup.id, dayOfWeek: getIsoWeekday(wednesday), startTime: '10:00', endTime: '11:00' }
    });
    const archivedSchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupAId, dayOfWeek: getIsoWeekday('2040-01-06'), startTime: '10:00', endTime: '11:00', archivedAt: new Date() }
    });
    await Promise.all([
      createScheduleVersion(mondaySchedule, '2040-01-02'), createScheduleVersion(tuesdaySchedule, '2040-01-03'),
      createScheduleVersion(thursdaySchedule, '2040-01-02'), createScheduleVersion(fridaySchedule, '2040-01-02')
    ]);
    await prisma.recurringSchedule.update({ where: { id: fridaySchedule.id }, data: { dayOfWeek: 3, startTime: '08:00', endTime: '09:00' } });
    const sundaySchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupBId, dayOfWeek: getIsoWeekday('2040-01-08'), startTime: '09:00', endTime: '10:00' }
    });
    const sundayOverlap = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupBId, dayOfWeek: getIsoWeekday('2040-01-08'), startTime: '09:30', endTime: '10:30' }
    });
    const saturdayPauseSchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupBId, dayOfWeek: getIsoWeekday('2040-01-07'), startTime: '11:00', endTime: '12:00' }
    });
    await Promise.all([
      createScheduleVersion(sundaySchedule, '2040-01-02'), createScheduleVersion(sundayOverlap, '2040-01-02'),
      createScheduleVersion(saturdayPauseSchedule, '2040-01-02')
    ]);
    await prisma.recurringSchedulePause.create({ data: {
      organizationId, classGroupId: groupBId, scheduleId: saturdayPauseSchedule.id,
      startsOn: new Date('2040-01-07T00:00:00.000Z'), endsBefore: new Date('2040-01-08T00:00:00.000Z')
    } });
    await prisma.organizationTimezoneVersion.update({ where: { id: timezoneVersionId }, data: { effectiveTo: new Date('2039-12-01T00:00:00.000Z') } });
    await prisma.organizationTimezoneVersion.create({ data: {
      organizationId, timezone: 'America/New_York', effectiveFrom: new Date('2039-12-01T00:00:00.000Z'), provenance: 'PROVIDER_CONFIRMED'
    } });

    const mondayStart = resolveLocalDateTime(monday, '18:00', timezone);
    const mondayEnd = resolveLocalDateTime(monday, '19:00', timezone);
    const cancelledStart = resolveLocalDateTime(tuesday, '17:00', timezone);
    const cancelledEnd = resolveLocalDateTime(tuesday, '18:00', timezone);
    const oneTimeStart = resolveLocalDateTime(wednesday, '09:00', timezone);
    const oneTimeEnd = resolveLocalDateTime(wednesday, '10:00', timezone);
    if (mondayStart.kind !== 'RESOLVED' || mondayEnd.kind !== 'RESOLVED' || cancelledStart.kind !== 'RESOLVED' ||
      cancelledEnd.kind !== 'RESOLVED' || oneTimeStart.kind !== 'RESOLVED' || oneTimeEnd.kind !== 'RESOLVED') {
      throw new Error('Unexpected DST transition in calendar fixture.');
    }
    const editedOccurrence = await prisma.classSession.create({
      data: {
        organizationId, classGroupId: groupAId, instructorId: instructorBId, recurringScheduleId: mondaySchedule.id,
        sessionDate: new Date(`${monday}T00:00:00Z`), startTime: '18:00', endTime: '19:00', timeZone: timezone,
        startsAt: mondayStart.instant, endsAt: mondayEnd.instant, status: 'SCHEDULED'
      }
    });
    const cancelledOccurrence = await prisma.classSession.create({
      data: {
        organizationId, classGroupId: groupC.id, instructorId: instructorAId, recurringScheduleId: tuesdaySchedule.id,
        sessionDate: new Date(`${tuesday}T00:00:00Z`), startTime: '17:00', endTime: '18:00', timeZone: timezone,
        startsAt: cancelledStart.instant, endsAt: cancelledEnd.instant, status: 'CANCELLED', cancellationReason: 'Fixture cancellation'
      }
    });
    const rescheduledSource = await prisma.classSession.create({ data: {
      organizationId, classGroupId: groupBId, instructorId: instructorAId, recurringScheduleId: sundaySchedule.id,
      sessionDate: new Date(`${'2040-01-08'}T00:00:00Z`), startTime: '09:00', endTime: '10:00', timeZone: timezone,
      startsAt: new Date('2040-01-08T17:00:00.000Z'), endsAt: new Date('2040-01-08T18:00:00.000Z'),
      status: 'CANCELLED', cancellationReason: 'Rescheduled to replacement'
    } });
    const replacement = await prisma.classSession.create({ data: {
      organizationId, classGroupId: groupBId, instructorId: instructorAId, recurringScheduleId: null,
      rescheduledFromSessionId: rescheduledSource.id, sessionDate: new Date(`${wednesday}T00:00:00Z`),
      startTime: '08:00', endTime: '09:00', timeZone: timezone,
      startsAt: new Date('2040-01-04T16:00:00.000Z'), endsAt: new Date('2040-01-04T17:00:00.000Z'), status: 'SCHEDULED'
    } });
    const completedOccurrence = await prisma.classSession.create({ data: {
      organizationId, classGroupId: groupBId, instructorId: instructorAId, recurringScheduleId: sundayOverlap.id,
      sessionDate: new Date('2040-01-08T00:00:00.000Z'), startTime: '09:30', endTime: '10:30', timeZone: timezone,
      startsAt: new Date('2040-01-08T17:30:00.000Z'), endsAt: new Date('2040-01-08T18:30:00.000Z'), status: 'COMPLETED'
    } });
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${editedOccurrence.id}`)
      .send({ startTime: '18:30', endTime: '19:30' }).expect(200);
    const oneTime = await prisma.classSession.create({
      data: {
        organizationId, classGroupId: groupAId, instructorId: instructorAId, recurringScheduleId: null,
        sessionDate: new Date(`${wednesday}T00:00:00Z`), startTime: '09:00', endTime: '10:00', timeZone: timezone,
        startsAt: oneTimeStart.instant, endsAt: oneTimeEnd.instant, status: 'SCHEDULED'
      }
    });

    const before = {
      sessions: await prisma.classSession.count({ where: { organizationId } }),
      schedules: await prisma.recurringSchedule.count({ where: { organizationId } }),
      history: await prisma.classSessionHistory.count({ where: { organizationId } }),
      assignments: await prisma.classGroupInstructorAssignment.count({ where: { organizationId } }),
      timezoneVersions: await prisma.organizationTimezoneVersion.count({ where: { organizationId } })
    };
    await prisma.classGroup.update({ where: { id: groupAId }, data: { instructorId: instructorBId } });
    const mirrorBeforeRead = (await prisma.classGroup.findUniqueOrThrow({ where: { id: groupAId }, select: { instructorId: true } })).instructorId;
    const resolverBatch = jest.spyOn(app.get(OccurrenceResolverService), 'resolveOccurrencesBatch');
    const response = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: monday, toDate: '2040-01-08' }).expect(200);
    expect(resolverBatch).toHaveBeenCalledTimes(1);
    expect(resolverBatch.mock.calls[0][0]).toEqual(expect.arrayContaining([groupAId, groupBId, groupC.id]));
    resolverBatch.mockRestore();
    expect(response.body.data.timeZone).toBe(timezone);
    expect(response.body.data).toEqual(expect.objectContaining({ pauseSuppressedOccurrences: expect.any(Array), unresolvedOccurrences: expect.any(Array), diagnostics: expect.any(Array) }));
    const entries = response.body.data.entries;
    expect(entries).toHaveLength(8);
    expect(entries.find((entry: { id: string }) => entry.id === editedOccurrence.id)).toMatchObject({
      entryType: 'PERSISTED', sessionDate: monday, startTime: '18:30', endTime: '19:30', instructorId: instructorBId
    });
    expect(entries.find((entry: { id: string }) => entry.id === cancelledOccurrence.id)).toMatchObject({ entryType: 'PERSISTED', status: 'CANCELLED' });
    expect(entries.find((entry: { id: string }) => entry.id === replacement.id)).toMatchObject({ entryType: 'PERSISTED', rescheduledFromSessionId: rescheduledSource.id });
    expect(entries.find((entry: { id: string }) => entry.id === rescheduledSource.id)).toMatchObject({ entryType: 'PERSISTED', status: 'CANCELLED' });
    expect(entries.find((entry: { id: string }) => entry.id === completedOccurrence.id)).toMatchObject({ entryType: 'PERSISTED', status: 'COMPLETED' });
    expect(entries.find((entry: { id: string }) => entry.id === oneTime.id)).toMatchObject({ entryType: 'PERSISTED', recurringScheduleId: null });
    expect(entries.find((entry: { scheduleId: string }) => entry.scheduleId === thursdaySchedule.id)).toMatchObject({
      entryType: 'PROJECTED', sessionDate: thursday, startTime: '17:00', endTime: '18:00'
    });
    expect(entries.find((entry: { scheduleId: string }) => entry.scheduleId === fridaySchedule.id)).toMatchObject({
      entryType: 'PROJECTED', sessionDate: '2040-01-06', classGroupId: groupAId,
      startTime: '19:00', timeZone: 'America/New_York', startsAt: '2040-01-07T00:00:00.000Z', timezoneVersionId: expect.any(String)
    });
    expect(entries.some((entry: { scheduleId?: string }) => entry.scheduleId === mondaySchedule.id || entry.scheduleId === tuesdaySchedule.id || entry.scheduleId === archivedSchedule.id)).toBe(false);
    expect(entries.some((entry: { classGroupId: string }) => entry.classGroupId === inactiveGroup.id)).toBe(false);

    const byInstructor = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: monday, toDate: '2040-01-08', instructorId: instructorBId }).expect(200);
    expect(byInstructor.body.data.entries.map((entry: { id: string }) => entry.id).sort()).toEqual([editedOccurrence.id, `projection:${thursdaySchedule.id}:${thursday}`].sort());
    const byGroup = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: monday, toDate: '2040-01-08', classGroupId: groupAId }).expect(200);
    expect(byGroup.body.data.entries.map((entry: { id: string }) => entry.id).sort()).toEqual([editedOccurrence.id, oneTime.id, `projection:${fridaySchedule.id}:2040-01-06`].sort());
    const byStatus = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: monday, toDate: '2040-01-08', status: 'CANCELLED' }).expect(200);
    expect(byStatus.body.data.entries.map((entry: { id: string }) => entry.id).sort()).toEqual([cancelledOccurrence.id, rescheduledSource.id].sort());
    expect(byInstructor.body.data.entries.some((entry: { scheduleId?: string }) => entry.scheduleId === fridaySchedule.id)).toBe(false);
    expect(response.body.data.pauseSuppressedOccurrences).toEqual(expect.arrayContaining([
      expect.objectContaining({ scheduleId: saturdayPauseSchedule.id, localDate: '2040-01-07' })
    ]));
    expect(response.body.data.unresolvedOccurrences.some((occurrence: { reasonCodes: string[] }) => occurrence.reasonCodes.includes('OVERLAPPING_OCCURRENCES'))).toBe(true);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupAId }, select: { instructorId: true } })).instructorId).toBe(mirrorBeforeRead);
    const foreignCalendar = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: monday, toDate: '2040-01-08', classGroupId: foreignGroupId }).expect(200);
    expect(foreignCalendar.body.data.entries).toHaveLength(0);
    const after = {
      sessions: await prisma.classSession.count({ where: { organizationId } }),
      schedules: await prisma.recurringSchedule.count({ where: { organizationId } }),
      history: await prisma.classSessionHistory.count({ where: { organizationId } }),
      assignments: await prisma.classGroupInstructorAssignment.count({ where: { organizationId } }),
      timezoneVersions: await prisma.organizationTimezoneVersion.count({ where: { organizationId } })
    };
    expect(after).toEqual(before);
    await prisma.classGroup.update({ where: { id: groupAId }, data: { instructorId: instructorAId } });
  });

  it('projects ambiguous fall-back times and reports nonexistent spring-forward timetable times', async () => {
    const ambiguousDate = '2030-11-03';
    const nonexistentDate = '2030-03-10';
    const fallSchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupAId, dayOfWeek: 7, startTime: '01:30', endTime: '02:30' }
    });
    const springSchedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupBId, dayOfWeek: 7, startTime: '02:30', endTime: '03:30' }
    });
    await Promise.all([createScheduleVersion(fallSchedule, '2030-01-01'), createScheduleVersion(springSchedule, '2030-01-01')]);
    const fall = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: ambiguousDate, toDate: ambiguousDate }).expect(200);
    expect(fall.body.data.entries.find((entry: { scheduleId?: string }) => entry.scheduleId === fallSchedule.id)).toMatchObject({
      entryType: 'PROJECTED', dstAmbiguous: true, sessionDate: ambiguousDate
    });
    const spring = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: nonexistentDate, toDate: nonexistentDate }).expect(200);
    expect(spring.body.data.entries.some((entry: { scheduleId?: string }) => entry.scheduleId === springSchedule.id)).toBe(false);
    expect(spring.body.data.skippedOccurrences).toContainEqual(expect.objectContaining({
      scheduleId: springSchedule.id, sessionDate: nonexistentDate, reason: 'NONEXISTENT_LOCAL_TIME'
    }));
  });

  it('hides sessions and filters belonging to another organization', async () => {
    const foreign = await prisma.classSession.create({
      data: {
        organizationId: foreignOrganizationId, classGroupId: foreignGroupId, instructorId: foreignInstructorId,
        recurringScheduleId: null, sessionDate: new Date('2030-10-01T00:00:00Z'),
        startTime: '09:00', endTime: '10:00', timeZone: timezone,
        startsAt: new Date('2030-10-01T16:00:00Z'), endsAt: new Date('2030-10-01T17:00:00Z'), status: 'SCHEDULED'
      }
    });
    await request(app.getHttpServer()).get(`/api/v1/class-sessions/${foreign.id}`).expect(404);
    const list = await request(app.getHttpServer()).get('/api/v1/class-sessions').query({ classGroupId: foreignGroupId }).expect(200);
    expect(list.body.data).toHaveLength(0);
    const calendar = await request(app.getHttpServer()).get('/api/v1/class-sessions/calendar')
      .query({ fromDate: '2030-10-01', toDate: '2030-10-07', classGroupId: foreignGroupId }).expect(200);
    expect(calendar.body.data.entries).toHaveLength(0);
    await createSession({ classGroupId: foreignGroupId, sessionDate: '2030-10-02' }).expect(404);
  });
});
