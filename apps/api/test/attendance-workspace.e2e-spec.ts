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

describe('Stage 6B attendance workspace (isolated PostgreSQL, retained audit fixtures)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let resolver: OccurrenceResolverService;
  let service: ClassSessionsService;
  const oldSlug = process.env.DEMO_ORGANIZATION_SLUG;

  beforeAll(async () => {
    const expected = process.env.ATTENDANCE_WORKSPACE_TEST_DATABASE;
    if (!expected?.startsWith('activityos_stage6b_test_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${expected}`) throw new Error('An explicit dedicated Stage 6A database is required. No fixtures created.');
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
    const org = await prisma.organization.create({ data: { name: 'Synthetic Stage 6A Academy', slug: `stage6b-${randomUUID()}`, timezone: options.mirrorTimezone ?? 'America/Los_Angeles' } });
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
  const list = (f: Fixture, query = '') => request(app.getHttpServer()).get(`/api/v1/attendance/workspace?fromDate=${f.day}&toDate=${f.day}${query}`);
  async function oneTime(f: Fixture, extra: Partial<Prisma.ClassSessionUncheckedCreateInput> = {}) {
    return prisma.classSession.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.instructor.id, sessionDate: date(f.day), startTime: '12:00', endTime: '13:00', timeZone: 'America/Los_Angeles', startsAt: new Date(`${f.day}T20:00:00Z`), endsAt: new Date(`${f.day}T21:00:00Z`), ...extra } });
  }
  it('merges one-time, recurring and projected entries with exact materialization IDs; GET is read-only', async () => {
    const f = await fixture(); const session = await oneTime(f);
    const before = await snapshot(f.org.id);
    const resolve = jest.spyOn(resolver, 'resolveOccurrencesWithinTransaction');
    const result = (await list(f).expect(200)).body.data;
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]).toMatchObject({ entryType: 'PROJECTED', instructor: { id: f.instructor.id }, markedCount: null, totalCount: null, needsAttention: false,
      materialization: { scheduleVersionId: f.version.id, timezoneVersionId: f.timezone.id, instructorAssignmentId: f.assignment.id } });
    expect(result.entries[1]).toMatchObject({ sessionId: session.id, attendanceState: 'NOT_STARTED', totalCount: null });
    expect(resolve).toHaveBeenCalledTimes(1); resolve.mockRestore();
    expect(await snapshot(f.org.id)).toEqual(before);
    expect(await prisma.attendanceSheet.count({ where: { organizationId: f.org.id } })).toBe(0);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: f.group.id } })).instructorId).toBe(f.mirror.id);
    await post(f).expect(201);
    expect((await list(f).expect(200)).body.data.entries.filter((e: { entryType: string }) => e.entryType === 'PROJECTED')).toHaveLength(0);
  });
  it('suppresses moved and cancelled sources before attendance/source filtering and links rescheduled replacements', async () => {
    const f = await fixture(); const created = (await post(f).expect(201)).body.data.session;
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${created.id}/reschedule`).send({ sessionDate: shift(f.day, 8), startTime: '12:00', endTime: '13:00' }).expect(201);
    const result = (await list(f).expect(200)).body.data;
    expect(result.entries).toHaveLength(1); expect(result.entries[0]).toMatchObject({ scheduleStatus: 'CANCELLED', needsAttention: false, action: 'VIEW_SESSION' }); expect(result.entries[0].replacementSessionId).toBeTruthy();
    expect((await list(f, '&entryType=PROJECTED').expect(200)).body.data.entries).toEqual([]);
    const f2 = await fixture(); const saved = (await post(f2).expect(201)).body.data.session;
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${saved.id}`).send({ sessionDate: shift(f2.day, 8), startTime: '12:00', endTime: '13:00' }).expect(200);
    expect((await list(f2).expect(200)).body.data.entries).toEqual([]);
  });
  it('aggregates sheets in batches, preserves unknown versus empty rosters and submitted cancelled sheets', async () => {
    const f = await fixture({ day: '2026-01-05' });
    const session = await oneTime(f), second = await oneTime(f, { startTime: '13:00', endTime: '14:00', startsAt: new Date(`${f.day}T21:00:00Z`), endsAt: new Date(`${f.day}T22:00:00Z`), status: 'CANCELLED' });
    await prisma.attendanceSheet.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, classSessionId: session.id, rosterSnapshottedAt: new Date() } });
    await prisma.attendanceSheet.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, classSessionId: second.id, rosterSnapshottedAt: new Date(), status: 'SUBMITTED', submittedAt: new Date() } });
    const result = (await list(f).expect(200)).body.data;
    expect(result.entries.find((e: { sessionId: string }) => e.sessionId === session.id)).toMatchObject({ attendanceState: 'DRAFT', markedCount: 0, totalCount: 0, needsAttention: true, bucket: 'DRAFT', action: 'CONTINUE' });
    expect(result.entries.find((e: { sessionId: string }) => e.sessionId === second.id)).toMatchObject({ attendanceState: 'SUBMITTED', needsAttention: false, bucket: 'CANCELLED', action: 'VIEW_ATTENDANCE' });
    expect(result.summary).toMatchObject({ needsAttentionCount: 1, draftCount: 1, submittedCount: 1 });
    expect((await list(f, '&attendanceState=DRAFT').expect(200)).body.data.entries).toHaveLength(1);
    expect((await list(f, '&attention=NEEDS_ATTENTION').expect(200)).body.data.entries).toHaveLength(1);
  });
  it('counts actual historical roster marks, not current enrollment counts', async () => {
    const f = await fixture(); const s = await oneTime(f);
    const sheet = await prisma.attendanceSheet.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, classSessionId: s.id, rosterSnapshottedAt: new Date() } });
    for (const status of ['PRESENT', null] as const) {
      const student = await prisma.student.create({ data: { organizationId: f.org.id, firstName: 'Synthetic', lastName: 'Student' } });
      const enrollment = await prisma.enrollment.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, studentId: student.id } });
      await prisma.attendanceRecord.create({ data: { organizationId: f.org.id, attendanceSheetId: sheet.id, classSessionId: s.id, classGroupId: f.group.id, enrollmentId: enrollment.id, studentId: student.id, status } });
    }
    const result = (await list(f).expect(200)).body.data.entries.find((e: { sessionId: string }) => e.sessionId === s.id);
    expect(result).toMatchObject({ markedCount: 1, totalCount: 2 });
  });
  it('filters dates/groups/tenants, paginates the complete set and uses stable unique tie-breakers', async () => {
    const f = await fixture(); await prisma.classSession.createMany({ data: Array.from({ length: 52 }, () => ({ organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.instructor.id, sessionDate: date(f.day), startTime: '12:00', endTime: '13:00', timeZone: 'America/Los_Angeles', startsAt: new Date(`${f.day}T20:00:00Z`), endsAt: new Date(`${f.day}T21:00:00Z`) })) });
    for (const size of [10, 25, 50]) { const r = (await list(f, `&pageSize=${size}&page=2`).expect(200)).body.data; expect(r.pagination).toMatchObject({ totalRecords: 53, page: 2, pageSize: size, totalPages: Math.ceil(53 / size) }); expect(r.summary.total).toBe(53); }
    const a = (await list(f, '&entryType=PERSISTED&pageSize=50').expect(200)).body.data.entries;
    const b = (await list(f, '&entryType=PERSISTED&pageSize=50').expect(200)).body.data.entries; expect(a).toEqual(b); expect(a.map((e: { id: string }) => e.id)).toEqual(a.map((e: { id: string }) => e.id).sort());
    expect((await list(f, `&classGroupId=${randomUUID()}`).expect(200)).body.data.entries).toEqual([]);
    const other = await fixture(); expect((await list(other, `&classGroupId=${f.group.id}`).expect(200)).body.data.entries).toEqual([]);
  });
  it('applies pauses and excludes inactive/archived projections without hiding historical sessions', async () => {
    const f = await fixture(); await oneTime(f);
    await prisma.recurringSchedulePause.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, scheduleId: f.schedule.id, startsOn: date(f.day) } });
    const result = (await list(f).expect(200)).body.data; expect(result.entries).toHaveLength(1); expect(result.diagnostics.some((d: { reasonCode: string }) => d.reasonCode === 'PAUSED')).toBe(true);
    await prisma.classGroup.update({ where: { id: f.group.id }, data: { status: 'INACTIVE' } }); expect((await list(f).expect(200)).body.data.entries).toHaveLength(1);
  });
  it('reports organization-local DST dates and retains occurrence effective timezones', async () => {
    const f = await fixture({ day: '2030-11-03', start: '01:15', end: '01:45', policy: 'LATER', mirrorTimezone: 'UTC' });
    const result = (await list(f).expect(200)).body.data; expect(result.timeZone).toBe('UTC'); expect(result.entries[0]).toMatchObject({ timeZone: 'America/Los_Angeles', startsAt: '2030-11-03T09:15:00.000Z' });
    const gap = await fixture({ day: '2030-03-10', start: '02:30', end: '03:30' }); const g = (await list(gap).expect(200)).body.data; expect(g.entries).toEqual([]); expect(g.diagnostics.some((d: { reasonCode: string }) => d.reasonCode === 'DST_GAP')).toBe(true);
  });
  it('defaults to organization-local today; rejects invalid ranges and DTOs', async () => {
    await fixture(); const r = await request(app.getHttpServer()).get('/api/v1/attendance/workspace').expect(200); expect(r.body.data.range.fromDate).toBe(getTodayInTimezone('America/Los_Angeles'));
    for (const query of ['page=0', 'pageSize=100', 'attendanceState=INVALID', 'entryType=INVALID', 'classGroupId=bad', 'fromDate=2030-02-30', 'fromDate=2030-01-01&toDate=2030-02-01', 'fromDate=2030-01-02&toDate=2030-01-01']) await request(app.getHttpServer()).get(`/api/v1/attendance/workspace?${query}`).expect(400);
  });
  it('fails explicitly when merged candidates exceed 1000', async () => {
    const f = await fixture(); await prisma.classSession.createMany({ data: Array.from({ length: 1001 }, () => ({ organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.instructor.id, sessionDate: date(f.day), startTime: '12:00', endTime: '13:00', timeZone: 'America/Los_Angeles', startsAt: new Date(`${f.day}T20:00:00Z`), endsAt: new Date(`${f.day}T21:00:00Z`) })) });
    expect((await list(f).expect(400)).body.error.message).toContain('1,000');
  });
  async function snapshot(organizationId: string) {
    const tables = ['organizations', 'students', 'instructors', 'class_groups', 'enrollments', 'recurring_schedules', 'recurring_schedule_versions', 'class_group_instructor_assignments', 'organization_timezone_versions', 'recurring_schedule_pauses', 'class_sessions', 'class_session_history', 'attendance_sheets', 'attendance_records', 'attendance_events'];
    return Promise.all(tables.map((table) => prisma.$queryRawUnsafe(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) AS rows FROM "${table}" t WHERE "${table === 'organizations' ? 'id' : 'organization_id'}"=$1::uuid`, organizationId)));
  }
  it('keeps sheet aggregation in the same snapshot when another request initializes after resolution', async () => {
    const f = await fixture(); const session = await oneTime(f);
    const original = resolver.resolveOccurrencesWithinTransaction.bind(resolver);
    const spy = jest.spyOn(resolver, 'resolveOccurrencesWithinTransaction').mockImplementationOnce(async (...args) => {
      const resolved = await original(...args);
      await prisma.attendanceSheet.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, classSessionId: session.id, rosterSnapshottedAt: new Date() } });
      return resolved;
    });
    try { expect((await list(f).expect(200)).body.data.entries.find((e: { sessionId: string }) => e.sessionId === session.id).attendanceState).toBe('NOT_STARTED'); }
    finally { spy.mockRestore(); }
    expect((await list(f).expect(200)).body.data.entries.find((e: { sessionId: string }) => e.sessionId === session.id).attendanceState).toBe('DRAFT');
  });
  it('uses DST-safe organization-local midnight bounds, not UTC dates; ended uninitialized sessions need attendance', async () => {
    const f = await fixture({ day: '2026-11-01' });
    const included = await oneTime(f, { startsAt: new Date('2026-11-01T07:00:00Z'), endsAt: new Date('2026-11-01T08:00:00Z'), startTime: '00:00', endTime: '01:00' });
    const before = await oneTime(f, { startsAt: new Date('2026-11-01T06:59:00Z'), endsAt: new Date('2026-11-01T07:59:00Z') });
    const after = await oneTime(f, { startsAt: new Date('2026-11-02T08:00:00Z'), endsAt: new Date('2026-11-02T09:00:00Z') });
    const entries = (await list(f).expect(200)).body.data.entries;
    expect(entries.find((e: { sessionId: string }) => e.sessionId === included.id)).toMatchObject({ needsAttention: true, attendanceState: 'NOT_STARTED', bucket: 'NEEDS_ATTENDANCE' });
    expect(entries.some((e: { sessionId: string }) => e.sessionId === before.id || e.sessionId === after.id)).toBe(false);
  });

  it('uses effective biweekly and monthly rules rather than the weekly compatibility mirror', async () => {
    const f = await fixture();
    await prisma.recurringScheduleVersion.update({ where: { id: f.version.id }, data: { interval: 2, anchorLocalDate: date('2030-01-07'), effectiveFrom: date('2030-01-07') } });
    const response = await request(app.getHttpServer()).get('/api/v1/attendance/workspace?fromDate=2030-01-07&toDate=2030-01-27').expect(200);
    expect(response.body.data.entries.map((e: { sessionDate: string }) => e.sessionDate)).toEqual(['2030-01-07', '2030-01-21']);
    const monthly = await fixture({ monthly: true, day: '2030-01-31' });
    expect((await list(monthly).expect(200)).body.data.entries.map((e: { sessionDate: string }) => e.sessionDate)).toEqual(['2030-01-31']);
    await prisma.recurringSchedule.update({ where: { id: monthly.schedule.id }, data: { archivedAt: new Date() } });
    expect((await list(monthly).expect(200)).body.data.entries).toEqual([]);
  });

});
