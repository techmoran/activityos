import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { getTodayInTimezone } from '../src/class-sessions/session-time';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Recurring schedule version lifecycle (isolated PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let organizationSlug: string;
  let groupId: string;
  let scheduleId: string;
  let timezoneVersionId: string;
  let baselineVersionId: string;
  let foreignOrganizationId: string;
  let foreignGroupId: string;
  let foreignScheduleId: string;
  let originalSlug: string | undefined;
  const organizationIds: string[] = [];
  const zone = 'America/Los_Angeles';

  function plusDays(date: string, amount: number): string {
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + amount);
    return value.toISOString().slice(0, 10);
  }

  function versionBody(effectiveFrom: string, overrides: Record<string, unknown> = {}) {
    return {
      effectiveFrom,
      anchorLocalDate: getTodayInTimezone(zone),
      confirmAnchor: true,
      weekdays: [2, 4],
      intervalWeeks: 2,
      startTime: '17:30',
      endTime: '18:30',
      ...overrides
    };
  }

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

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const organization = await prisma.organization.create({
      data: { name: 'Schedule Version Test Organization', slug: `schedule-version-test-${suffix}`, timezone: zone }
    });
    organizationId = organization.id;
    organizationSlug = organization.slug;
    organizationIds.push(organization.id);
    process.env.DEMO_ORGANIZATION_SLUG = organizationSlug;
    const timezoneVersion = await prisma.organizationTimezoneVersion.create({
      data: { organizationId, timezone: zone, effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'INITIAL_SNAPSHOT' }
    });
    timezoneVersionId = timezoneVersion.id;
    const instructor = await prisma.instructor.create({ data: { organizationId, firstName: 'Version', lastName: 'Instructor' } });
    const group = await prisma.classGroup.create({ data: { organizationId, instructorId: instructor.id, name: 'Version Test Group' } });
    groupId = group.id;
    const schedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId: groupId, dayOfWeek: 2, startTime: '17:00', endTime: '18:00' }
    });
    scheduleId = schedule.id;
    const today = getTodayInTimezone(zone);
    const baseline = await prisma.recurringScheduleVersion.create({
      data: {
        scheduleId, organizationId, classGroupId: groupId, timezoneVersionId,
        effectiveFrom: new Date(`${today}T00:00:00.000Z`), anchorLocalDate: new Date(`${today}T00:00:00.000Z`),
        anchorProvenance: 'MIGRATION_INFERRED', provenance: 'MIGRATION_BASELINE',
        frequency: 'WEEKLY', interval: 1, pattern: 'WEEKLY_DAYS', weekdayMask: 2,
        startTime: '17:00', endTime: '18:00'
      }
    });
    baselineVersionId = baseline.id;

    const foreignOrganization = await prisma.organization.create({
      data: { name: 'Foreign Schedule Version Test Organization', slug: `schedule-version-foreign-${suffix}`, timezone: zone }
    });
    foreignOrganizationId = foreignOrganization.id;
    organizationIds.push(foreignOrganization.id);
    const foreignInstructor = await prisma.instructor.create({ data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Instructor' } });
    const foreignGroup = await prisma.classGroup.create({ data: { organizationId: foreignOrganizationId, instructorId: foreignInstructor.id, name: 'Foreign Version Group' } });
    foreignGroupId = foreignGroup.id;
    const foreignSchedule = await prisma.recurringSchedule.create({
      data: { organizationId: foreignOrganizationId, classGroupId: foreignGroupId, dayOfWeek: 3, startTime: '09:00', endTime: '10:00' }
    });
    foreignScheduleId = foreignSchedule.id;
  });

  afterAll(async () => {
    if (prisma && organizationIds.length) {
      await prisma.$transaction(async (tx) => {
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

  it('lists legacy baseline versions and creates a future version while preserving prior configuration', async () => {
    const baselineBefore = await prisma.recurringScheduleVersion.findUniqueOrThrow({ where: { id: baselineVersionId } });
    const versionsBefore = await request(app.getHttpServer()).get(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`).expect(200);
    expect(versionsBefore.body.data.versions).toHaveLength(1);
    expect(versionsBefore.body.data.versions[0]).toMatchObject({
      id: baselineVersionId, provenance: 'MIGRATION_BASELINE', anchorProvenance: 'MIGRATION_INFERRED', weekdays: [2]
    });

    const from = plusDays(getTodayInTimezone(zone), 10);
    const to = plusDays(from, 10);
    const created = await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody(from, { effectiveTo: to })).expect(201);
    expect(created.body.data.version).toMatchObject({
      scheduleId, organizationId, classGroupId: groupId, effectiveFrom: from, effectiveTo: to,
      anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED',
      frequency: 'WEEKLY', interval: 2, pattern: 'WEEKLY_DAYS', weekdays: [2, 4]
    });

    const baselineAfter = await prisma.recurringScheduleVersion.findUniqueOrThrow({ where: { id: baselineVersionId } });
    expect(baselineAfter).toMatchObject({
      id: baselineBefore.id,
      effectiveFrom: baselineBefore.effectiveFrom,
      anchorLocalDate: baselineBefore.anchorLocalDate,
      anchorProvenance: baselineBefore.anchorProvenance,
      provenance: baselineBefore.provenance,
      frequency: baselineBefore.frequency,
      interval: baselineBefore.interval,
      pattern: baselineBefore.pattern,
      weekdayMask: baselineBefore.weekdayMask,
      startTime: baselineBefore.startTime,
      endTime: baselineBefore.endTime,
      effectiveTo: new Date(`${from}T00:00:00.000Z`)
    });
    const legacySchedule = await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(legacySchedule).toMatchObject({ dayOfWeek: 2, startTime: '17:00', endTime: '18:00' });
  });

  it('calculates scoped weekly occurrences from the selected version without persisting sessions', async () => {
    const before = await prisma.classSession.count({ where: { organizationId } });
    const from = getTodayInTimezone(zone);
    const to = plusDays(from, 20);
    const response = await request(app.getHttpServer())
      .get(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions/${baselineVersionId}/occurrences`)
      .query({ fromDate: from, toDate: to }).expect(200);
    expect(response.body.data).toMatchObject({ versionId: baselineVersionId, timeZone: zone });
    expect(response.body.data.occurrences.length).toBeGreaterThan(0);
    expect(response.body.data.occurrences.every((item: { date: string }) => {
      const day = new Date(`${item.date}T00:00:00.000Z`).getUTCDay();
      return day === 2;
    })).toBe(true);
    expect(await prisma.classSession.count({ where: { organizationId } })).toBe(before);
  });

  it('allows contiguous half-open versions and rejects invalid or overlapping ranges', async () => {
    const prior = await prisma.recurringScheduleVersion.findFirstOrThrow({
      where: { scheduleId, organizationId }, orderBy: { effectiveFrom: 'desc' }
    });
    const boundary = prior.effectiveTo!.toISOString().slice(0, 10);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody(boundary, { weekdays: [6], startTime: '09:00', endTime: '10:00' })).expect(201);

    const beforeInvalid = await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId } });
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody(plusDays(boundary, 1), { effectiveTo: plusDays(boundary, 1) })).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody('2099-02-30')).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody(plusDays(boundary, 2), { intervalWeeks: 53 })).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send({ ...versionBody(plusDays(boundary, 2)), weekdays: [] }).expect(400);
    expect(await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId } })).toBe(beforeInvalid);

    const latest = await prisma.recurringScheduleVersion.findFirstOrThrow({ where: { scheduleId, organizationId }, orderBy: { effectiveFrom: 'desc' } });
    const priorEffectiveTo = prior.effectiveTo;
    const priorAfter = await prisma.recurringScheduleVersion.findUniqueOrThrow({ where: { id: prior.id } });
    expect(priorAfter.effectiveTo).toEqual(priorEffectiveTo);
    const overlapping = new Date(latest.effectiveFrom);
    await expect(prisma.recurringScheduleVersion.create({
      data: {
        scheduleId, organizationId, classGroupId: groupId, timezoneVersionId,
        effectiveFrom: overlapping, anchorLocalDate: overlapping, anchorProvenance: 'PROVIDER_CONFIRMED',
        provenance: 'PROVIDER_CREATED', frequency: 'WEEKLY', interval: 1, pattern: 'WEEKLY_DAYS',
        weekdayMask: 2, startTime: '11:00', endTime: '12:00'
      }
    })).rejects.toThrow();
    expect(await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId } })).toBe(beforeInvalid);
  });

  it('requires resetAnchor to intentionally change the recurrence anchor', async () => {
    const latest = await prisma.recurringScheduleVersion.findFirstOrThrow({ where: { scheduleId, organizationId }, orderBy: { effectiveFrom: 'desc' } });
    const next = plusDays(latest.effectiveFrom.toISOString().slice(0, 10), 5);
    const newAnchor = plusDays(getTodayInTimezone(zone), 1);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody(next, { anchorLocalDate: newAnchor })).expect(400);
    const response = await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send(versionBody(next, { anchorLocalDate: newAnchor, resetAnchor: true })).expect(201);
    expect(response.body.data.version.anchorLocalDate).toBe(newAnchor);
  });

  it('serializes concurrent attempts at the same effective date', async () => {
    const latest = await prisma.recurringScheduleVersion.findFirstOrThrow({ where: { scheduleId, organizationId }, orderBy: { effectiveFrom: 'desc' } });
    const from = plusDays(latest.effectiveFrom.toISOString().slice(0, 10), 5);
    const body = versionBody(from, { anchorLocalDate: latest.anchorLocalDate.toISOString().slice(0, 10) });
    const [first, second] = await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`).send(body),
      request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`).send(body)
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 400]);
    const atBoundary = await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId, effectiveFrom: new Date(`${from}T00:00:00.000Z`) } });
    expect(atBoundary).toBe(1);
    expect(await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId, effectiveTo: null } })).toBe(1);
  });

  it('rolls back a prior-version closure if the new version insert violates a scope foreign key', async () => {
    const before = await prisma.recurringScheduleVersion.findFirstOrThrow({
      where: { scheduleId, organizationId, effectiveTo: null }
    });
    const boundary = plusDays(before.effectiveFrom.toISOString().slice(0, 10), 2);
    const countBefore = await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId } });
    await expect(prisma.$transaction(async (tx) => {
      await tx.recurringScheduleVersion.update({ where: { id: before.id }, data: { effectiveTo: new Date(`${boundary}T00:00:00.000Z`) } });
      await tx.recurringScheduleVersion.create({
        data: {
          scheduleId, organizationId, classGroupId: groupId,
          timezoneVersionId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          effectiveFrom: new Date(`${boundary}T00:00:00.000Z`), anchorLocalDate: before.anchorLocalDate,
          anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED',
          frequency: 'WEEKLY', interval: 1, pattern: 'WEEKLY_DAYS', weekdayMask: 2, startTime: '10:00', endTime: '11:00'
        }
      });
    })).rejects.toThrow();
    const after = await prisma.recurringScheduleVersion.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.effectiveTo).toBeNull();
    expect(await prisma.recurringScheduleVersion.count({ where: { scheduleId, organizationId } })).toBe(countBefore);
  });

  it('does not disclose another organization schedule and rejects the legacy mutating PATCH route', async () => {
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${groupId}/schedules/${foreignScheduleId}/versions`).expect(404);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${foreignScheduleId}/versions`)
      .send(versionBody(plusDays(getTodayInTimezone(zone), 40))).expect(404);
    const before = await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    await request(app.getHttpServer()).patch(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}`)
      .send({ dayOfWeek: 4, startTime: '18:00', endTime: '19:00' }).expect(409);
    const after = await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(after).toEqual(before);
    expect(foreignOrganizationId).toBeTruthy();
    expect(foreignGroupId).toBeTruthy();
  });

  it('creates and calculates a monthly ordinal-weekday version without creating sessions', async () => {
    const latest = await prisma.recurringScheduleVersion.findFirstOrThrow({
      where: { scheduleId, organizationId }, orderBy: { effectiveFrom: 'desc' }
    });
    const effectiveFrom = plusDays(latest.effectiveFrom.toISOString().slice(0, 10), 5);
    const beforeSessions = await prisma.classSession.count({ where: { organizationId } });
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send({ effectiveFrom, frequency: 'MONTHLY', pattern: 'MONTHLY_DAY_OF_MONTH', intervalMonths: 13, dayOfMonth: 15, startTime: '17:30', endTime: '18:30' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send({ effectiveFrom, frequency: 'MONTHLY', pattern: 'MONTHLY_DAY_OF_MONTH', intervalMonths: 1, dayOfMonth: 15, weekday: 3, startTime: '17:30', endTime: '18:30' }).expect(400);
    const created = await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions`)
      .send({
        effectiveFrom,
        anchorLocalDate: latest.anchorLocalDate.toISOString().slice(0, 10),
        confirmAnchor: true,
        frequency: 'MONTHLY', pattern: 'MONTHLY_LAST_WEEKDAY', intervalMonths: 1,
        weekday: 3, startTime: '17:30', endTime: '18:30'
      }).expect(201);
    expect(created.body.data.version).toMatchObject({
      frequency: 'MONTHLY', pattern: 'MONTHLY_LAST_WEEKDAY', interval: 1,
      dayOfMonth: null, ordinal: null, weekday: 3, weekdays: []
    });
    const projection = await request(app.getHttpServer())
      .get(`/api/v1/class-groups/${groupId}/schedules/${scheduleId}/versions/${created.body.data.version.id}/occurrences`)
      .query({ fromDate: effectiveFrom, toDate: plusDays(effectiveFrom, 50) }).expect(200);
    expect(projection.body.data.occurrences.length).toBeGreaterThan(0);
    expect(projection.body.data.occurrences.every((item: { date: string }) => new Date(`${item.date}T00:00:00.000Z`).getUTCDay() === 3)).toBe(true);
    expect(await prisma.classSession.count({ where: { organizationId } })).toBe(beforeSessions);
  });
});
