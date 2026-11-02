import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { getIsoWeekday, resolveLocalDateTime } from '../src/class-sessions/session-time';
import { PrismaService } from '../src/prisma/prisma.service';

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
  });

  afterAll(async () => {
    if (prisma && organizationIds.length) {
      await prisma.$transaction(async (tx) => {
        await tx.classSessionHistory.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds }, rescheduledFromSessionId: { not: null } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: organizationIds } } });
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
    const later = await createSession({ instructorId: instructorBId, sessionDate: '2027-11-07', startTime: '01:30', endTime: '02:30', ambiguousTimeResolution: 'LATER' }).expect(201);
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
    await createSession({ sessionDate: date, startTime: '17:30', endTime: '18:30' })
      .expect(400).expect((response) => expect(response.body.error.fields.instructorId).toContain(schedule.id));
    const adjacent = await createSession({ sessionDate: date, startTime: '18:00', endTime: '19:00' }).expect(201);
    await createSession({ classGroupId: groupBId, sessionDate: date, startTime: '18:30', endTime: '19:30' })
      .expect(400).expect((response) => expect(response.body.error.fields.instructorId).toContain(adjacent.body.data.id));
    await createSession({ classGroupId: groupBId, sessionDate: date, startTime: '19:00', endTime: '20:00' }).expect(201);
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
    await createSession({ classGroupId: foreignGroupId, sessionDate: '2030-10-02' }).expect(404);
  });
});
