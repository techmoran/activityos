import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { getTodayInTimezone } from '../src/class-sessions/session-time';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Recurring schedule pause lifecycle (isolated PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let groupId: string;
  let scheduleId: string;
  let versionId: string;
  let otherOrganizationId: string;
  let originalSlug: string | undefined;
  const zone = 'America/Los_Angeles';

  const plusDays = (date: string, amount: number) => {
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + amount);
    return value.toISOString().slice(0, 10);
  };
  const path = (schedule = scheduleId) => `/api/v1/class-groups/${groupId}/schedules/${schedule}/pauses`;

  beforeAll(async () => {
    originalSlug = process.env.DEMO_ORGANIZATION_SLUG;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true, transform: true, forbidNonWhitelisted: true,
      exceptionFactory: (errors) => new BadRequestException({
        message: 'Validation failed',
        fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]))
      })
    }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const organization = await prisma.organization.create({ data: { name: 'Pause Lifecycle Test', slug: `pause-test-${suffix}`, timezone: zone } });
    organizationId = organization.id;
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;
    const timezone = await prisma.organizationTimezoneVersion.create({
      data: { organizationId, timezone: zone, effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'INITIAL_SNAPSHOT' }
    });
    const instructor = await prisma.instructor.create({ data: { organizationId, firstName: 'Test', lastName: 'Teacher' } });
    const group = await prisma.classGroup.create({ data: { organizationId, instructorId: instructor.id, name: 'Pause Test Group' } });
    groupId = group.id;
    const today = getTodayInTimezone(zone);
    const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay() || 7;
    const schedule = await prisma.recurringSchedule.create({ data: { organizationId, classGroupId: groupId, dayOfWeek: weekday, startTime: '17:00', endTime: '18:00' } });
    scheduleId = schedule.id;
    const version = await prisma.recurringScheduleVersion.create({
      data: {
        scheduleId, organizationId, classGroupId: groupId, timezoneVersionId: timezone.id,
        effectiveFrom: new Date(`${today}T00:00:00.000Z`), anchorLocalDate: new Date(`${today}T00:00:00.000Z`),
        anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED', frequency: 'WEEKLY', interval: 1,
        pattern: 'WEEKLY_DAYS', weekdayMask: 1 << (weekday - 1), startTime: '17:00', endTime: '18:00'
      }
    });
    versionId = version.id;
    const other = await prisma.organization.create({ data: { name: 'Other Pause Test', slug: `pause-foreign-${suffix}`, timezone: zone } });
    otherOrganizationId = other.id;
  });

  afterAll(async () => {
    if (prisma && organizationId) {
      const scopedOrganizationIds = [organizationId, otherOrganizationId];
      await prisma.$transaction(async (tx) => {
        await tx.recurringSchedulePause.deleteMany({ where: { organizationId: { in: scopedOrganizationIds } } });
        await tx.recurringScheduleVersion.deleteMany({ where: { organizationId: { in: scopedOrganizationIds } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: scopedOrganizationIds } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: scopedOrganizationIds } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: scopedOrganizationIds } } });
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId: { in: scopedOrganizationIds } } });
        await tx.organization.deleteMany({ where: { id: { in: scopedOrganizationIds } } });
      });
    }
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app?.close();
  });

  it('creates a planned pause, lists it, and makes an identical retry idempotent', async () => {
    const startsOn = plusDays(getTodayInTimezone(zone), 7);
    const endsBefore = plusDays(startsOn, 14);
    const created = await request(app.getHttpServer()).post(path()).send({ startsOn, endsBefore }).expect(201);
    expect(created.body.data).toMatchObject({ created: true, pause: { startsOn, endsBefore, status: 'UPCOMING' } });
    const retry = await request(app.getHttpServer()).post(path()).send({ startsOn, endsBefore }).expect(201);
    expect(retry.body.data).toMatchObject({ created: false, pause: { id: created.body.data.pause.id } });
    const listed = await request(app.getHttpServer()).get(path()).expect(200);
    expect(listed.body.data.pauses).toHaveLength(1);
    await request(app.getHttpServer()).post(`${path()}/${created.body.data.pause.id}/cancel`).send({}).expect(201);
  });

  it('rejects overlapping intervals and serializes concurrent conflicting requests', async () => {
    const today = getTodayInTimezone(zone);
    const [left, right] = await Promise.all([
      request(app.getHttpServer()).post(path()).send({ startsOn: plusDays(today, 30), endsBefore: plusDays(today, 40) }),
      request(app.getHttpServer()).post(path()).send({ startsOn: plusDays(today, 35), endsBefore: plusDays(today, 45) })
    ]);
    expect([left.status, right.status].sort()).toEqual([201, 409]);
    await request(app.getHttpServer()).post(path()).send({ startsOn: plusDays(today, 32), endsBefore: plusDays(today, 34) }).expect(409);
    expect(await prisma.recurringSchedulePause.count({ where: { organizationId, startsOn: { gte: new Date(`${plusDays(today, 30)}T00:00:00.000Z`) } } })).toBe(1);
    const winner = left.status === 201 ? left.body.data.pause : right.body.data.pause;
    await request(app.getHttpServer()).post(`${path()}/${winner.id}/cancel`).send({}).expect(201);
  });

  it('supports indefinite and immediate pauses, suppresses calculator results, and resumes on the half-open boundary', async () => {
    const today = getTodayInTimezone(zone);
    const sessionsBefore = await prisma.classSession.count({ where: { organizationId } });
    const created = await request(app.getHttpServer()).post(path()).send({ startsOn: today }).expect(201);
    expect(created.body.data.pause).toMatchObject({ startsOn: today, endsBefore: null, status: 'ACTIVE' });
    const projection = await request(app.getHttpServer())
      .get(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions/${versionId}/occurrences`)
      .query({ fromDate: today, toDate: plusDays(today, 55) }).expect(200);
    expect(projection.body.data.skipped.some((item: { reason: string; pauseId: string }) => item.reason === 'PAUSED' && item.pauseId === created.body.data.pause.id)).toBe(true);
    const resumeDate = plusDays(today, 1);
    const [firstResume, concurrentResume] = await Promise.all([
      request(app.getHttpServer()).post(`${path()}/${created.body.data.pause.id}/resume`).send({ resumedOn: resumeDate }),
      request(app.getHttpServer()).post(`${path()}/${created.body.data.pause.id}/resume`).send({ resumedOn: resumeDate })
    ]);
    expect([firstResume.status, concurrentResume.status]).toEqual([201, 201]);
    expect([firstResume.body.data.resumed, concurrentResume.body.data.resumed].sort()).toEqual([false, true]);
    expect(firstResume.body.data.pause.endsBefore).toBe(resumeDate);
    expect(await prisma.classSession.count({ where: { organizationId } })).toBe(sessionsBefore);
  });

  it('allows early resume of an active planned pause and cancellation before a planned pause starts', async () => {
    const today = getTodayInTimezone(zone);
    const earlyStart = plusDays(today, 1);
    const earlyEnd = plusDays(today, 25);
    const planned = await request(app.getHttpServer()).post(path()).send({ startsOn: earlyStart, endsBefore: earlyEnd }).expect(201);
    const resumedOn = plusDays(today, 3);
    const resumed = await request(app.getHttpServer()).post(`${path()}/${planned.body.data.pause.id}/resume`).send({ resumedOn }).expect(201);
    expect(resumed.body.data.pause.endsBefore).toBe(resumedOn);
    const cancellable = await request(app.getHttpServer()).post(path()).send({ startsOn: plusDays(today, 45), endsBefore: plusDays(today, 50) }).expect(201);
    const cancelled = await request(app.getHttpServer()).post(`${path()}/${cancellable.body.data.pause.id}/cancel`).send({}).expect(201);
    expect(cancelled.body.data.pause.status).toBe('CANCELLED');
    const retry = await request(app.getHttpServer()).post(`${path()}/${cancellable.body.data.pause.id}/cancel`).send({}).expect(201);
    expect(retry.body.data.cancelled).toBe(false);
  });

  it('validates date order and prevents cross-organization disclosure', async () => {
    const today = getTodayInTimezone(zone);
    await request(app.getHttpServer()).post(path()).send({ startsOn: plusDays(today, 3), endsBefore: plusDays(today, 2) }).expect(400);
    await request(app.getHttpServer()).post(path()).send({ startsOn: '2026-02-30' }).expect(400);
    const foreignInstructor = await prisma.instructor.create({ data: { organizationId: otherOrganizationId, firstName: 'Other', lastName: 'Teacher' } });
    const foreignGroup = await prisma.classGroup.create({ data: { organizationId: otherOrganizationId, instructorId: foreignInstructor.id, name: 'Foreign Group' } });
    const foreignSchedule = await prisma.recurringSchedule.create({ data: { organizationId: otherOrganizationId, classGroupId: foreignGroup.id, dayOfWeek: 1, startTime: '09:00', endTime: '10:00' } });
    await request(app.getHttpServer()).get(path(foreignSchedule.id)).expect(404);
  });
});
