import 'reflect-metadata';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { OccurrenceResolverService } from '../src/class-groups/occurrence-resolver.service';
import { ClassSessionsService } from '../src/class-sessions/class-sessions.service';
import { getIsoWeekday, getTodayInTimezone } from '../src/class-sessions/session-time';

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
const shift = (value: string, days: number) => { const d = date(value); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

describe('Stage 6A occurrence materialization (isolated PostgreSQL, retained audit fixtures)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let resolver: OccurrenceResolverService;
  let service: ClassSessionsService;
  const oldSlug = process.env.DEMO_ORGANIZATION_SLUG;

  beforeAll(async () => {
    const expected = process.env.MATERIALIZATION_TEST_DATABASE;
    if (!expected?.startsWith('activityos_stage6a_test_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${expected}`) throw new Error('An explicit dedicated Stage 6A database is required. No fixtures created.');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, exceptionFactory: (errors) => new BadRequestException({ message: 'Validation failed', fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')])) }) }));
    app.useGlobalFilters(new HttpExceptionFilter()); await app.init();
    prisma = app.get(PrismaService); resolver = app.get(OccurrenceResolverService); service = app.get(ClassSessionsService);
    const [identity] = await prisma.$queryRaw<Array<{ database: string; version: string }>>`SELECT current_database() database,current_setting('server_version') version`;
    if (identity.database !== expected || !identity.version.startsWith('17.')) throw new Error('Unexpected database identity. No fixtures created.');
  });
  afterAll(async () => { if (oldSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG; else process.env.DEMO_ORGANIZATION_SLUG = oldSlug; await app?.close(); });
  // Intentionally retain isolated synthetic tenants and append-only history. No cleanup disables triggers.
  async function fixture(options: { day?: string; start?: string; end?: string; policy?: 'EARLIER' | 'LATER'; monthly?: boolean; mirrorTimezone?: string } = {}) {
    const day = options.day ?? '2030-01-07';
    const org = await prisma.organization.create({ data: { name: 'Synthetic Stage 6A Academy', slug: `stage6a-${randomUUID()}`, timezone: options.mirrorTimezone ?? 'America/Los_Angeles' } });
    process.env.DEMO_ORGANIZATION_SLUG = org.slug;
    const instructor = await prisma.instructor.create({ data: { organizationId: org.id, firstName: 'Maya', lastName: 'Resolved' } });
    const mirror = await prisma.instructor.create({ data: { organizationId: org.id, firstName: 'Noor', lastName: 'Mirror' } });
    const group = await prisma.classGroup.create({ data: { organizationId: org.id, instructorId: mirror.id, name: 'Synthetic Recurring Group' } });
    const timezone = await prisma.organizationTimezoneVersion.create({ data: { organizationId: org.id, timezone: 'America/Los_Angeles', effectiveFrom: new Date('2010-01-01T00:00:00Z'), provenance: 'INITIAL_SNAPSHOT' } });
    const assignment = await prisma.classGroupInstructorAssignment.create({ data: { organizationId: org.id, classGroupId: group.id, instructorId: instructor.id, effectiveFrom: date('2020-01-01'), provenance: 'PROVIDER_CREATED' } });
    const schedule = await prisma.recurringSchedule.create({ data: { organizationId: org.id, classGroupId: group.id, dayOfWeek: getIsoWeekday(day), startTime: '08:00', endTime: '09:00' } });
    const version = await prisma.recurringScheduleVersion.create({ data: {
      organizationId: org.id, classGroupId: group.id, scheduleId: schedule.id, timezoneVersionId: timezone.id,
      effectiveFrom: date('2020-01-01'), anchorLocalDate: date('2020-01-01'), anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED',
      frequency: options.monthly ? 'MONTHLY' : 'WEEKLY', interval: 1, pattern: options.monthly ? 'MONTHLY_LAST_DAY' : 'WEEKLY_DAYS', weekdayMask: options.monthly ? null : 1 << (getIsoWeekday(day) - 1),
      startTime: options.start ?? '10:00', endTime: options.end ?? '11:00', ambiguousTimeResolution: options.policy ?? 'EARLIER'
    } });
    return { org, instructor, mirror, group, timezone, assignment, schedule, version, day, path: `/api/v1/class-groups/${group.id}/schedules/${schedule.id}/materialize`, dto: { sourceOccurrenceDate: day, expectedScheduleVersionId: version.id, expectedTimezoneVersionId: timezone.id, expectedInstructorAssignmentId: assignment.id } };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  const post = (f: Fixture, body = f.dto) => request(app.getHttpServer()).post(f.path).send(body);
  const sessionRows = (f: Fixture) => prisma.classSession.findMany({ where: { organizationId: f.org.id }, omit: { sourceOccurrenceDate: false }, orderBy: { id: 'asc' } });
  async function resolve(f: Fixture) { return (await resolver.resolveOccurrences(f.group.id, f.day, f.day)).resolvedOccurrences[0]; }
  async function unrelatedSession(f: Fixture, source?: string) {
    const occurrence = await resolve(f);
    return prisma.classSession.create({ data: {
      organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.instructor.id, recurringScheduleId: f.schedule.id, sessionDate: date(f.day),
      sourceOccurrenceDate: source ? date(source) : null,
      ...(source ? { origin: 'GENERATED' as const, recurringScheduleVersionId: f.version.id, instructorAssignmentId: f.assignment.id } : {}),
      startTime: occurrence.localStartTime, endTime: occurrence.localEndTime, timeZone: occurrence.timezone, startsAt: new Date(occurrence.startsAt), endsAt: new Date(occurrence.endsAt)
    } });
  }
  async function otherProjection(f: Fixture, instructorId = f.instructor.id) {
    const group = await prisma.classGroup.create({ data: { organizationId: f.org.id, instructorId, name: 'Other Synthetic Group' } });
    await prisma.classGroupInstructorAssignment.create({ data: { organizationId: f.org.id, classGroupId: group.id, instructorId, effectiveFrom: date('2020-01-01'), provenance: 'PROVIDER_CREATED' } });
    const schedule = await prisma.recurringSchedule.create({ data: { organizationId: f.org.id, classGroupId: group.id, dayOfWeek: getIsoWeekday(f.day), startTime: '10:00', endTime: '11:00' } });
    const { id: _id, createdAt: _created, sessionSettings: _settings, ...config } = f.version; void _id; void _created;
    const version = await prisma.recurringScheduleVersion.create({ data: { ...config, classGroupId: group.id, scheduleId: schedule.id } });
    return { group, schedule, version };
  }

  it('creates complete resolver provenance and one CREATED event, without initializing attendance or touching mirrors', async () => {
    const f = await fixture({ mirrorTimezone: 'UTC' }); const response = await post(f).expect(201); expect(response.body.data.created).toBe(true);
    const [s] = await sessionRows(f);
    expect(s).toMatchObject({ sourceOccurrenceDate: date(f.day), origin: 'GENERATED', recurringScheduleVersionId: f.version.id, instructorAssignmentId: f.assignment.id, instructorId: f.instructor.id, startTime: '10:00', timeZone: 'America/Los_Angeles', manuallyModifiedAt: null });
    const history = await prisma.classSessionHistory.findMany({ where: { classSessionId: s.id } }); expect(history).toHaveLength(1); expect(history[0].changeType).toBe('CREATED'); expect(history[0].newValues).toMatchObject({ sourceOccurrenceDate: f.day, timezoneVersionId: f.timezone.id, origin: 'GENERATED' });
    expect(await prisma.attendanceSheet.count({ where: { organizationId: f.org.id } })).toBe(0);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: f.group.id } })).instructorId).toBe(f.mirror.id);
  });

  it('returns one session and one CREATED event on repeated and concurrent requests', async () => {
    const f = await fixture(); const results = await Promise.all([post(f), post(f), post(f)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]); expect(new Set(results.map((r) => r.body.data.session.id)).size).toBe(1);
    expect(await sessionRows(f)).toHaveLength(1); expect(await prisma.classSessionHistory.count({ where: { organizationId: f.org.id, changeType: 'CREATED' } })).toBe(1);
    await post(f).expect(200);
  });

  it('reuses an edited occurrence unchanged and suppresses its projection outside its displayed date', async () => {
    const f = await fixture(); const first = await post(f).expect(201); const id = first.body.data.session.id;
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${id}`).send({ sessionDate: shift(f.day, 8), startTime: '12:00', endTime: '13:00' }).expect(200);
    const before = await sessionRows(f); const histories = await prisma.classSessionHistory.count({ where: { organizationId: f.org.id } });
    const reused = await post(f).expect(200); expect(reused.body.data.session.id).toBe(id); expect(reused.body.data.created).toBe(false);
    expect(await sessionRows(f)).toEqual(before); expect(await prisma.classSessionHistory.count({ where: { organizationId: f.org.id } })).toBe(histories);
    const calendar = await request(app.getHttpServer()).get(`/api/v1/class-sessions/calendar?fromDate=${f.day}&toDate=${f.day}`).expect(200); expect(calendar.body.data.entries).toEqual([]);
  });

  it('returns cancelled and rescheduled sources without recreating them', async () => {
    const f = await fixture(); const first = await post(f).expect(201); const id = first.body.data.session.id;
    const moved = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${id}/reschedule`).send({ sessionDate: shift(f.day, 1), startTime: '12:00', endTime: '13:00' }).expect(201);
    const response = await post(f).expect(200); expect(response.body.data.session.status).toBe('CANCELLED'); expect(response.body.data.session.rescheduledTo.id).toBe(moved.body.data.replacement.id); expect(await sessionRows(f)).toHaveLength(2);
    const f2 = await fixture(); const second = await post(f2).expect(201); await request(app.getHttpServer()).post(`/api/v1/class-sessions/${second.body.data.session.id}/cancel`).send({ reason: 'Synthetic cancellation' }).expect(201);
    expect((await post(f2).expect(200)).body.data.session.status).toBe('CANCELLED'); expect(await sessionRows(f2)).toHaveLength(1);
  });

  it('rejects paused and archived dates without creating sessions', async () => {
    const f = await fixture(); await prisma.recurringSchedulePause.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, scheduleId: f.schedule.id, startsOn: date(f.day) } });
    expect((await post(f).expect(409)).body.error.reasonCode).toBe('PAUSED'); expect(await sessionRows(f)).toHaveLength(0);
    await prisma.recurringSchedule.update({ where: { id: f.schedule.id }, data: { archivedAt: new Date() } }); expect((await post(f).expect(409)).body.error.reasonCode).toBe('INACTIVE_RECURRENCE');
  });

  it.each(['expectedScheduleVersionId', 'expectedTimezoneVersionId', 'expectedInstructorAssignmentId'])('rejects stale %s', async (field) => {
    const f = await fixture(); const result = await post(f, { ...f.dto, [field]: randomUUID() }).expect(409); expect(result.body.error.reasonCode).toBe('STALE_PROJECTION'); expect(await sessionRows(f)).toHaveLength(0);
  });

  it('uses half-open recurrence version boundaries', async () => {
    const f = await fixture(); await prisma.recurringScheduleVersion.update({ where: { id: f.version.id }, data: { effectiveTo: date(f.day) } });
    const { id: _id, createdAt: _created, sessionSettings: _settings, ...config } = f.version; void _id; void _created;
    const next = await prisma.recurringScheduleVersion.create({ data: { ...config, effectiveFrom: date(f.day), startTime: '11:00', endTime: '12:00' } });
    await post(f).expect(409); const response = await post(f, { ...f.dto, expectedScheduleVersionId: next.id }).expect(201); expect(response.body.data.session.startTime).toBe('11:00');
  });

  it('permits resolved historical dates but rejects unsupported history', async () => {
    const f = await fixture({ day: '2026-11-02' }); await post(f).expect(201);
    const missing = await post(f, { ...f.dto, sourceOccurrenceDate: '2019-01-07' }).expect(409); expect(missing.body.error.reasonCode).toBe('NO_EFFECTIVE_SCHEDULE_VERSION');
  });

  it('rejects spring-forward gaps and resolves both fall-back policies', async () => {
    const gap = await fixture({ day: '2030-03-10', start: '02:30', end: '03:30' }); expect((await post(gap).expect(409)).body.error.reasonCode).toBe('DST_GAP');
    for (const [policy, hour] of [['EARLIER', '08'], ['LATER', '09']] as const) {
      const f = await fixture({ day: '2030-11-03', start: '01:15', end: '01:45', policy }); const result = await post(f).expect(201); expect(result.body.data.session.startsAt).toBe(`2030-11-03T${hour}:15:00.000Z`);
    }
  });

  it.each(['2031-12-31', '2032-01-01', '2032-02-29'])('preserves monthly/month-year date %s', async (day) => {
    const f = await fixture({ day, monthly: day.endsWith('29') }); const result = await post(f).expect(201); expect(result.body.data.session.sessionDate).toBe(day);
  });

  it('rejects legacy/date identity collisions without inferring or mutating identity', async () => {
    const legacy = await fixture(); await unrelatedSession(legacy); const before = await sessionRows(legacy); expect((await post(legacy).expect(409)).body.error.reasonCode).toBe('LEGACY_IDENTITY_UNKNOWN'); expect(await sessionRows(legacy)).toEqual(before);
    const different = await fixture(); await unrelatedSession(different, shift(different.day, -1)); const rows = await sessionRows(different); expect((await post(different).expect(409)).body.error.reasonCode).toBe('OCCURRENCE_DATE_COLLISION'); expect(await sessionRows(different)).toEqual(rows);
  });

  it('rejects same-instructor projected conflicts but allows another instructor at the same time', async () => {
    const f = await fixture(); await otherProjection(f); expect((await post(f).expect(409)).body.error.reasonCode).toBe('INSTRUCTOR_PROJECTION_CONFLICT'); expect(await sessionRows(f)).toHaveLength(0);
    const independent = await fixture(); await otherProjection(independent, independent.mirror.id); await post(independent).expect(201);
  });

  it('rejects a conflicting persisted instructor session', async () => {
    const f = await fixture(); const occurrence = await resolve(f);
    await prisma.classSession.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.instructor.id, sessionDate: date(f.day), startTime: occurrence.localStartTime, endTime: occurrence.localEndTime, timeZone: occurrence.timezone, startsAt: new Date(occurrence.startsAt), endsAt: new Date(occurrence.endsAt) } });
    expect((await post(f).expect(409)).body.error.reasonCode).toBe('INSTRUCTOR_SESSION_CONFLICT'); expect(await sessionRows(f)).toHaveLength(1);
  });

  it('rolls back the session when history insertion fails', async () => {
    const f = await fixture(); const history = jest.spyOn(service as unknown as { writeHistory: (...args: unknown[]) => Promise<void> }, 'writeHistory').mockRejectedValueOnce(new Error('Synthetic history failure'));
    try { await post(f).expect(500); } finally { history.mockRestore(); }
    expect(await sessionRows(f)).toHaveLength(0); expect(await prisma.classSessionHistory.count({ where: { organizationId: f.org.id } })).toBe(0);
  });

  it('hides cross-tenant resources and validates IDs, dates and forbidden client fields', async () => {
    const other = await fixture(); const f = await fixture(); await request(app.getHttpServer()).post(other.path).send(other.dto).expect(404);
    await post(f, { ...f.dto, sourceOccurrenceDate: '2030-02-30' }).expect(400);
    await request(app.getHttpServer()).post(f.path).send({ ...f.dto, instructorId: f.mirror.id }).expect(400);
    await request(app.getHttpServer()).post(f.path.replace(f.schedule.id, 'invalid')).send(f.dto).expect(400);
    await post(f, { ...f.dto, expectedScheduleVersionId: 'invalid' }).expect(400); expect(await sessionRows(f)).toHaveLength(0);
  });

  it('retired generation rejects moved stable identities without recreating them', async () => {
    const future = shift(getTodayInTimezone('America/Los_Angeles'), 7); const f = await fixture({ day: future }); const created = await post(f).expect(201);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${created.body.data.session.id}`).send({ sessionDate: shift(f.day, 1), startTime: '12:00', endTime: '13:00' }).expect(200);
    const count = await prisma.classSessionHistory.count({ where: { organizationId: f.org.id } });
    const response = await request(app.getHttpServer()).post(`/api/v1/class-groups/${f.group.id}/schedules/${f.schedule.id}/generate`).send({ fromDate: f.day, toDate: f.day }).expect(410);
    expect(response.body.error.reasonCode).toBe('LEGACY_SESSION_GENERATION_DISABLED'); expect(await sessionRows(f)).toHaveLength(1); expect(await prisma.classSessionHistory.count({ where: { organizationId: f.org.id } })).toBe(count);
  });

  it('initializes exact historical enrollment periods, saves attendance and submits without rewriting history', async () => {
    const f = await fixture(); const occurrence = await resolve(f); const startsAt = new Date(occurrence.startsAt);
    const student = await prisma.student.create({ data: { organizationId: f.org.id, firstName: 'Synthetic', lastName: 'Student', status: 'INACTIVE' } });
    const enrollment = await prisma.enrollment.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, studentId: student.id, enrolledAt: startsAt, endedAt: new Date(startsAt.getTime() + 3600000), status: 'INACTIVE', endReason: 'DEACTIVATED' } });
    const excluded = await prisma.student.create({ data: { organizationId: f.org.id, firstName: 'Ended', lastName: 'Student' } });
    await prisma.enrollment.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, studentId: excluded.id, enrolledAt: date('2029-01-01'), endedAt: startsAt, status: 'INACTIVE', endReason: 'DEACTIVATED' } });
    const first = await post(f).expect(201); const id = first.body.data.session.id; const path = `/api/v1/class-sessions/${id}/attendance`;
    expect((await request(app.getHttpServer()).get(path).expect(200)).body.data.initialized).toBe(false);
    const roster = await request(app.getHttpServer()).post(path + '/initialize').send({}).expect(201); expect(roster.body.data.records).toHaveLength(1); expect(roster.body.data.records[0].enrollmentId).toBe(enrollment.id);
    const draft = roster.body.data;
    const saved = await request(app.getHttpServer()).patch(path).send({ updates: [{ recordId: draft.records[0].id, status: 'PRESENT' }], expectedRevision: draft.sheet.revision, rosterVersion: draft.rosterVersion }).expect(200);
    const updated = saved.body.data;
    const submitted = await request(app.getHttpServer()).post(path + '/submit').send({ expectedRevision: updated.sheet.revision, rosterVersion: updated.rosterVersion }).expect(201); expect(submitted.body.data.sheet.status).toBe('SUBMITTED');
    await request(app.getHttpServer()).post(path + '/submit').send({}).expect(409); expect(await prisma.enrollment.findUnique({ where: { id: enrollment.id } })).toEqual(enrollment);
    expect(await prisma.attendanceEvent.count({ where: { organizationId: f.org.id, eventType: 'ROSTER_SUBMITTED' } })).toBe(1);
  });
  it('uses effective timezone versions independently of the mirror and schedule-version creation timezone', async () => {
    const f = await fixture(); const boundary = new Date('2029-01-01T00:00:00Z');
    await prisma.organizationTimezoneVersion.update({ where: { id: f.timezone.id }, data: { effectiveTo: boundary } });
    const next = await prisma.organizationTimezoneVersion.create({ data: { organizationId: f.org.id, timezone: 'America/New_York', effectiveFrom: boundary, provenance: 'PROVIDER_CONFIRMED' } });
    await post(f).expect(409);
    const response = await post(f, { ...f.dto, expectedTimezoneVersionId: next.id }).expect(201);
    expect(response.body.data.session.timeZone).toBe('America/New_York'); expect(response.body.data.session.startsAt).toBe('2030-01-07T15:00:00.000Z');
    const history = await prisma.classSessionHistory.findFirstOrThrow({ where: { classSessionId: response.body.data.session.id, changeType: 'CREATED' } }); expect(history.newValues).toMatchObject({ timezoneVersionId: next.id });
  });

  it('preserves biweekly cadence without using the legacy weekday-only generator', async () => {
    const f = await fixture({ day: '2030-01-14' });
    await prisma.recurringScheduleVersion.update({ where: { id: f.version.id }, data: { effectiveFrom: date('2030-01-01'), anchorLocalDate: date('2030-01-01'), interval: 2 } });
    await post(f, { ...f.dto, sourceOccurrenceDate: '2030-01-07' }).expect(409); await post(f).expect(201);
  });

  it('retries a uniqueness race by starting a whole new transaction', async () => {
    const f = await fixture(); const transaction = jest.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Synthetic uniqueness race', { code: 'P2002', clientVersion: '6.19.3' }));
    try { await post(f).expect(201); expect(transaction).toHaveBeenCalledTimes(2); } finally { transaction.mockRestore(); }
    expect(await sessionRows(f)).toHaveLength(1); expect(await prisma.classSessionHistory.count({ where: { organizationId: f.org.id } })).toBe(1);
  });

  it('the database rejects duplicate stable identities even when current dates differ', async () => {
    const f = await fixture(); await post(f).expect(201); const [original] = await sessionRows(f);
    const { id: _id, createdAt: _created, updatedAt: _updated, ...data } = original; void _id; void _created; void _updated;
    await expect(prisma.classSession.create({ data: { ...data, sessionDate: date(shift(f.day, 1)) } })).rejects.toMatchObject({ code: 'P2002' });
    expect(await sessionRows(f)).toEqual([original]);
  });

  it('rejects inactive state and same-group overlapping versions without changing records', async () => {
    const f = await fixture(); await prisma.instructor.update({ where: { id: f.instructor.id }, data: { status: 'INACTIVE' } });
    expect((await post(f).expect(409)).body.error.reasonCode).toBe('INACTIVE_ASSIGNED_INSTRUCTOR');
    await prisma.instructor.update({ where: { id: f.instructor.id }, data: { status: 'ACTIVE' } });
    const schedule = await prisma.recurringSchedule.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, dayOfWeek: getIsoWeekday(f.day), startTime: '12:00', endTime: '13:00' } });
    const { id: _id, createdAt: _created, sessionSettings: _settings, ...config } = f.version; void _id; void _created;
    await prisma.recurringScheduleVersion.create({ data: { ...config, scheduleId: schedule.id } });
    expect((await post(f).expect(409)).body.error.reasonCode).toBe('OVERLAPPING_OCCURRENCES'); expect(await sessionRows(f)).toHaveLength(0);
  });

  it('does not let a cancelled persisted occurrence block another group through its projection', async () => {
    const f = await fixture(); const other = await otherProjection(f); const occurrence = await resolve(f);
    const cancelled = await prisma.classSession.create({ data: { organizationId: f.org.id, classGroupId: other.group.id, instructorId: f.instructor.id, recurringScheduleId: other.schedule.id, sessionDate: date(f.day), startTime: '10:00', endTime: '11:00', timeZone: occurrence.timezone, startsAt: new Date(occurrence.startsAt), endsAt: new Date(occurrence.endsAt), status: 'CANCELLED' } });
    await post(f).expect(201); expect(await prisma.classSession.findUnique({ where: { id: cancelled.id } })).toEqual(cancelled);
  });

  it('rejects missing historical assignments rather than using the compatibility instructor', async () => {
    const f = await fixture(); await prisma.classGroupInstructorAssignment.update({ where: { id: f.assignment.id }, data: { effectiveFrom: date(shift(f.day, 1)) } });
    expect((await post(f).expect(409)).body.error.reasonCode).toBe('NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT'); expect(await sessionRows(f)).toHaveLength(0);
  });

});
