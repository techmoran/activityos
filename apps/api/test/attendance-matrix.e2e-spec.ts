import 'reflect-metadata';
import { randomUUID, createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { AttendanceMatrixService } from '../src/attendance/attendance-matrix.service';
import { attendanceFixture } from './helpers/make-up-attendance-fixture';
import { confirmMakeUpBooking } from '../src/bookings/make-up-booking.domain';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { ClassSessionsService } from '../src/class-sessions/class-sessions.service';

describe('Class attendance matrix (isolated PostgreSQL only)', () => {
  let app: INestApplication, p: PrismaService;
  const oldSlug = process.env.DEMO_ORGANIZATION_SLUG;
  beforeAll(async () => {
    const db = process.env.ATTENDANCE_REPORTING_TEST_DATABASE;
    if (!db?.startsWith('activityos_stage6c_test_8ui2b_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${db}`) throw Error('Explicit isolated matrix database required before fixtures');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter()); await app.init(); p = app.get(PrismaService);
    const [identity] = await p.$queryRaw<Array<{ db: string; version: string }>>`SELECT current_database() db,current_setting('server_version') version`;
    if (identity.db !== db || !identity.version.startsWith('17.')) throw Error('Wrong target; no fixtures created');
  });
  afterAll(async () => { if (oldSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG; else process.env.DEMO_ORGANIZATION_SLUG = oldSlug; await app?.close(); });
  async function fixture(timezone = 'UTC') {
    const org = await p.organization.create({ data: { name: 'Synthetic Matrix', slug: `matrix-${randomUUID()}`, timezone } });
    process.env.DEMO_ORGANIZATION_SLUG = org.slug;
    const instructor = await p.instructor.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Teacher' } });
    const group = await p.classGroup.create({ data: { organizationId: org.id, instructorId: instructor.id, name: 'Matrix Group', capacity: 100 } });
    return { org, instructor, group };
  }
  type F = Awaited<ReturnType<typeof fixture>>;
  async function student(f: F, name = 'Student', from = '2023-01-01T00:00:00Z', to?: string) {
    const st = await p.student.create({ data: { organizationId: f.org.id, firstName: 'Synthetic', lastName: name } });
    const en = await p.enrollment.create({ data: { organizationId: f.org.id, studentId: st.id, classGroupId: f.group.id, enrolledAt: new Date(from),
      ...(to ? { status: 'INACTIVE', endedAt: new Date(to), endReason: 'DEACTIVATED' } : {}) } });
    return { st, en };
  }
  async function session(f: F, starts = '2024-01-15T10:00:00Z', sheetStatus?: 'DRAFT' | 'SUBMITTED', marks: Array<{ s: Awaited<ReturnType<typeof student>>; mark: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | null }> = [], cancelled = false) {
    // A wall-clock transfer can occur in UTC's last hour. Keep the exact instant
    // and a valid same-day local lesson instead of inventing an overnight class.
    const offset=starts.slice(11,13)==='23'?12*3600000:0;
    const localStart=new Date(Date.parse(starts)-offset),localEnd=new Date(Date.parse(starts)+3600000-offset);
    const s = await p.classSession.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.instructor.id, sessionDate: new Date(localStart.toISOString().slice(0,10)),
      startTime: localStart.toISOString().slice(11,16), endTime: localEnd.toISOString().slice(11,16), timeZone: offset?'Etc/GMT+12':'UTC', startsAt: new Date(starts), endsAt: new Date(Date.parse(starts)+3600000), status: cancelled ? 'CANCELLED' : 'SCHEDULED' } });
    if (sheetStatus) {
      const sh = await p.attendanceSheet.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, classSessionId: s.id, rosterSnapshottedAt: new Date(), status: sheetStatus, submittedAt: sheetStatus === 'SUBMITTED' ? new Date() : null } });
      for (const { s: participant, mark } of marks) await p.attendanceRecord.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, classSessionId: s.id, attendanceSheetId: sh.id, studentId: participant.st.id, enrollmentId: participant.en.id, status: mark } });
    }
    return s;
  }
  const get = (f: F, extra = '') => request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.group.id}&fromDate=2024-01-01&toDate=2024-01-31${extra}`);

  it('preserves marks, multiple same-day sessions and official rate; excludes drafts/cancelled/future/excused', async () => {
    const f = await fixture(), st = await student(f);
    await session(f, '2024-01-15T10:00:00Z', 'SUBMITTED', [{ s: st, mark: 'PRESENT' }]);
    await session(f, '2024-01-15T12:00:00Z', 'SUBMITTED', [{ s: st, mark: 'LATE' }]);
    await session(f, '2024-01-16T10:00:00Z', 'SUBMITTED', [{ s: st, mark: 'ABSENT' }]);
    await session(f, '2024-01-17T10:00:00Z', 'SUBMITTED', [{ s: st, mark: 'EXCUSED' }]);
    await session(f, '2024-01-18T10:00:00Z', 'DRAFT', [{ s: st, mark: 'ABSENT' }]);
    await session(f, '2024-01-19T10:00:00Z', 'SUBMITTED', [{ s: st, mark: 'ABSENT' }], true);
    const data = (await get(f).expect(200)).body.data;
    expect(data.columns.map((c: any) => c.startsAt)).toEqual([...data.columns.map((c: any) => c.startsAt)].sort());
    expect(data.rows[0].cells.map((c: any) => c.state)).toEqual(['PRESENT','LATE','ABSENT','EXCUSED','ABSENT','ABSENT']);
    expect(data.rows[0].attendance).toMatchObject({ numerator: 2, denominator: 3, percentage: 100*2/3, valid: true });
    await session(f, '2099-01-15T10:00:00Z', 'SUBMITTED', [{ s: st, mark: 'PRESENT' }]);
    const future = (await request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.group.id}&fromDate=2099-01-01&toDate=2099-01-31`).expect(200)).body.data;
    expect(future.columns[0].official).toBe(false); expect(future.rows[0].attendance.percentage).toBeNull();
  });
  it('uses inclusive starts/exclusive ends, not current status; preserves transfer/re-enrollment identities', async () => {
    const f = await fixture(), boundary = '2024-01-15T10:00:00Z';
    const ended = await student(f, 'Ended', '2023-01-01T00:00:00Z', boundary);
    const begins = await student(f, 'Begins', boundary);
    await p.student.update({ where: { id: ended.st.id }, data: { status: 'INACTIVE' } });
    await p.enrollment.create({ data: { organizationId: f.org.id, studentId: ended.st.id, classGroupId: f.group.id, enrolledAt: new Date('2024-01-16T10:00:00Z') } });
    const earlier = await session(f, '2024-01-14T10:00:00Z', 'SUBMITTED', [{ s: ended, mark: 'PRESENT' }]);
    await session(f, boundary); await session(f, '2024-01-16T10:00:00Z');
    const data = (await get(f).expect(200)).body.data;
    const row = data.rows.find((r: any) => r.student.id === ended.st.id);
    expect(row.cells.map((c: any) => c.state)).toEqual(['PRESENT','NOT_ENROLLED','UNMARKED']);
    expect(row.cells.find((c: any) => c.sessionId === earlier.id).record.enrollmentId).toBe(ended.en.id);
    expect(data.rows.find((r: any) => r.student.id === begins.st.id).cells.map((c: any) => c.state)).toEqual(['NOT_ENROLLED','UNMARKED','UNMARKED']);
  });
  it('diagnoses missing submitted roster evidence without inventing an absence', async () => {
    const f = await fixture(); await student(f); await session(f, undefined, 'SUBMITTED');
    const data = (await get(f).expect(200)).body.data;
    expect(data.rows[0].cells[0].state).toBe('NEEDS_REVIEW'); expect(data.rows[0].attendance).toMatchObject({ denominator: 0, percentage: null, valid: false });
    expect(data.diagnostics[0].code).toBe('HISTORICAL_ROSTER_REVIEW');
  });
  it('preserves saved out-of-period enrollment evidence and diagnoses it', async () => {
    const f = await fixture(), st = await student(f, 'Later', '2025-01-01T00:00:00Z');
    await session(f, undefined, 'DRAFT', [{ s: st, mark: 'PRESENT' }]);
    const data = (await get(f).expect(200)).body.data;
    expect(data.rows[0].cells[0]).toMatchObject({ state: 'PRESENT', needsReview: true, record: { enrollmentId: st.en.id } });
  });
  it('invalidates official rates for a malformed submitted sheet and preserves null as unmarked', async () => {
    const f = await fixture(), a = await student(f, 'A'), b = await student(f, 'B');
    await session(f, undefined, 'SUBMITTED', [{ s: a, mark: null }, { s: b, mark: 'PRESENT' }]);
    const data = (await get(f).expect(200)).body.data;
    expect(data.rows[0].cells[0].state).toBe('UNMARKED'); expect(data.rows.every((r: any) => r.attendance.percentage === null && !r.attendance.valid)).toBe(true);
    expect(data.diagnostics[0].code).toBe('SUBMITTED_UNMARKED_RECORDS');
  });
  it('returns empty sessions separately from empty rosters and counts no future enrollments', async () => {
    const f = await fixture(); await student(f, 'Later', '2025-01-01T00:00:00Z');
    const empty = (await get(f).expect(200)).body.data; expect(empty.columns).toHaveLength(0); expect(empty.rows).toHaveLength(0);
    await session(f); const noRoster = (await get(f).expect(200)).body.data; expect(noRoster.columns).toHaveLength(1); expect(noRoster.rows).toHaveLength(0);
  });
  it('paginates distinct students deterministically, clamps pages, and rejects invalid queries', async () => {
    const f = await fixture();
    for (let i=0; i<12; i++) await student(f, String(i).padStart(2,'0'));
    await session(f);
    const a = (await get(f, '&pageSize=10').expect(200)).body.data, b = (await get(f, '&pageSize=10&page=99').expect(200)).body.data;
    expect(a.rows).toHaveLength(10); expect(b.rows).toHaveLength(2); expect(b.pagination.page).toBe(2);
    expect(new Set([...a.rows,...b.rows].map((r: any) => r.student.id)).size).toBe(12);
    await get(f, '&pageSize=100').expect(400); await get(f, '&page=0').expect(400);
    await request(app.getHttpServer()).get('/api/v1/attendance/reports/matrix?fromDate=2024-01-01&toDate=2024-01-31').expect(400);
    await request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.group.id}&fromDate=2023-01-01&toDate=2024-01-31`).expect(400);
    await request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.group.id}&fromDate=2024-02-30&toDate=2024-03-01`).expect(400);
  });
  it('fails closed over 100 columns without silently truncating', async () => {
    const f = await fixture();
    for (let i=0; i<101; i++) await session(f, new Date(Date.parse('2024-01-01T00:00:00Z')+i*60000).toISOString());
    await get(f).expect(400);
  });
  it('scopes group identities to the selected organization including archived groups', async () => {
    const foreign = await fixture(), local = await fixture(); await session(local);
    await get(foreign).expect(404); await p.classGroup.update({ where: { id: local.group.id }, data: { status: 'INACTIVE' } });
    expect((await get(local).expect(200)).body.data.classGroup.status).toBe('INACTIVE');
  });
  it('uses organization-local DST boundaries and actual starts rather than stored session dates', async () => {
    const f = await fixture('America/Los_Angeles'); await student(f);
    await session(f, '2024-03-10T07:30:00Z'); // March 9 local, excluded
    const inside = await session(f, '2024-03-11T06:30:00Z'); // March 10 local, included after DST
    await session(f, '2024-03-11T07:30:00Z'); // March 11 local, excluded
    const data = (await request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.group.id}&fromDate=2024-03-10&toDate=2024-03-10`).expect(200)).body.data;
    expect(data.columns.map((c: any) => c.id)).toEqual([inside.id]); expect(data.columns[0].reportingDate).toBe('2024-03-10');
  });
  it('separates real make-up participation from regular eligibility and percentage', async () => {
    // Only this isolated DB function is changed, never an original function.
    await p.$executeRawUnsafe("CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '2030-01-01T00:00:00Z'::timestamptz $$");
    try {
      const f = await attendanceFixture(p); process.env.DEMO_ORGANIZATION_SLUG = f.org.slug;
      await p.$transaction(tx => confirmMakeUpBooking(tx, f.org.id, { creditId: f.credit.id, sessionId: f.session.id, compatibilityId: f.compatibilityId, idempotencyKey: randomUUID() }));
      await app.get(ClassSessionsService).initializeAttendance(f.session.id, true);
      const data = (await request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.dest.id}&fromDate=2030-02-01&toDate=2030-02-28`).expect(200)).body.data;
      expect(data.rows).toHaveLength(1); expect(data.rows[0].cells[0]).toMatchObject({ state: 'NOT_ENROLLED', participation: 'MAKE_UP_BOOKING' });
      expect(data.rows[0].cells[0].makeUp).toHaveLength(1); expect(data.rows[0].attendance).toMatchObject({ denominator: 0, percentage: null });
      await p.enrollment.create({data:{organizationId:f.org.id,studentId:f.student.id,classGroupId:f.dest.id,enrolledAt:new Date('2020-01-01')}});
      const duplicate = (await request(app.getHttpServer()).get(`/api/v1/attendance/reports/matrix?classGroupId=${f.dest.id}&fromDate=2030-02-01&toDate=2030-02-28`).expect(200)).body.data;
      expect(duplicate.rows[0].cells[0]).toMatchObject({state:'NEEDS_REVIEW',needsReview:true});
      expect(duplicate.rows[0].cells[0].makeUp).toHaveLength(1);

    } finally { await p.$executeRawUnsafe('CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$'); }
  });
  it('preserves the exact domain transfer boundary in source and destination matrices', async () => {
    const f = await fixture(), st = await student(f);
    const destination = await p.classGroup.create({ data: { organizationId: f.org.id, instructorId: f.instructor.id, name: 'Transfer destination', capacity: 100 } });
    await app.get(EnrollmentsService).transfer(st.en.id, { destinationClassGroupId: destination.id });
    const old = await p.enrollment.findUniqueOrThrow({ where: { id: st.en.id } });
    const next = await p.enrollment.findFirstOrThrow({ where: { studentId: st.st.id, classGroupId: destination.id } });
    const at = old.endedAt!;
    const before = new Date(at.getTime()-1);
    await session(f, before.toISOString()); await session(f, at.toISOString());
    const target = { ...f, group: destination }; await session(target, next.enrolledAt.toISOString());
    const fromDate = before.toISOString().slice(0,10), toDate = at.toISOString().slice(0,10);
    const service = app.get(AttendanceMatrixService);
    const source = await service.matrix({ classGroupId: f.group.id, fromDate, toDate, page:1, pageSize:25 });
    const dest = await service.matrix({ classGroupId: destination.id, fromDate, toDate, page:1, pageSize:25 });
    expect(source.rows[0].cells.map(c => c.state)).toEqual(['UNMARKED','NOT_ENROLLED']);
    expect(dest.rows[0].cells[0].eligibleEnrollmentIds).toEqual([next.id]);
  });
  it('keeps columns, students and evidence in one snapshot across a concurrent insert', async () => {
    const f = await fixture(); await student(f); const first = await session(f);
    const original = p.$transaction.bind(p); let inserted = false;
    const spy = jest.spyOn(p, '$transaction').mockImplementation(((work: any, options: any) => original(async (tx: any) => {
      const wrapped = new Proxy(tx, { get(target, key) {
        if (key !== 'classSession') return Reflect.get(target,key);
        return new Proxy(target.classSession, { get(model, method) {
          if (method !== 'findMany') return Reflect.get(model,method);
          return async (args: any) => { const rows = await model.findMany(args); if (!inserted) { inserted = true; await session(f,'2024-01-16T10:00:00Z'); } return rows; };
        } });
      } });
      return work(wrapped);
    }, options)) as any);
    try {
      const data = await app.get(AttendanceMatrixService).matrix({classGroupId:f.group.id,fromDate:'2024-01-01',toDate:'2024-01-31',page:1,pageSize:25});
      expect(data.columns.map(c => c.id)).toEqual([first.id]);expect(data.rows[0].cells).toHaveLength(1);
    } finally { spy.mockRestore(); }
    expect((await get(f).expect(200)).body.data.columns).toHaveLength(2);
  });
  it('returns a maximum-sized 100-column, 50-student page within the local verification budget', async () => {
    const f = await fixture();
    for (let i=0;i<50;i++) await student(f,`Dense ${String(i).padStart(2,'0')}`);
    for (let i=0;i<100;i++) await session(f,new Date(Date.parse('2024-01-01T10:00:00Z')+Math.floor(i/5)*86400000+(i%5)*3600000).toISOString());
    const elapsed: number[] = [];
    for (let i=0;i<5;i++) {
      const start = performance.now(), data = (await get(f,'&pageSize=50').expect(200)).body.data;elapsed.push(performance.now()-start);
      expect(data.columns).toHaveLength(100);expect(data.rows).toHaveLength(50);expect(data.rows[0].cells).toHaveLength(100);
    }
    if (process.env.ATTENDANCE_REPORTING_EVIDENCE_DIR) writeFileSync(join(process.env.ATTENDANCE_REPORTING_EVIDENCE_DIR,'matrix-performance.json'),JSON.stringify({samplesMs:elapsed,columns:100,students:50,localBudgetMs:3000}));
    expect(Math.max(...elapsed)).toBeLessThan(3000);
  });
  it('performs zero writes: full database values match across GET, and transaction mode is read only', async () => {
    const f = await fixture(), st = await student(f); await session(f, undefined, 'SUBMITTED', [{ s: st, mark: 'PRESENT' }]);
    async function fingerprint() {
      const tables = await p.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
      const hash = createHash('sha256');
      for (const { tablename } of tables) { if (!/^[a-z_]+$/.test(tablename)) throw Error('Unexpected table'); hash.update(JSON.stringify(await p.$queryRawUnsafe(`SELECT to_jsonb(t) row FROM public."${tablename}" t ORDER BY to_jsonb(t)::text`))); }
      return hash.digest('hex');
    }
    const before = await fingerprint(); await get(f).expect(200); expect(await fingerprint()).toBe(before);
    const original = p.$transaction.bind(p), modes: string[] = [];
    const spy = jest.spyOn(p, '$transaction').mockImplementation(((work: any, options: any) => original(async (tx: any) => {
      const result = await work(tx); const [mode] = await tx.$queryRawUnsafe("SELECT current_setting('transaction_read_only') value"); modes.push(mode.value); return result;
    }, options)) as any);
    try { await app.get(AttendanceMatrixService).matrix({ classGroupId: f.group.id, fromDate: '2024-01-01', toDate: '2024-01-31', page: 1, pageSize: 25 }); expect(modes).toEqual(['on']); }
    finally { spy.mockRestore(); }
  });
});
