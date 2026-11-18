import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

describe('Stage 7B.2 credit API (verified isolated PostgreSQL only)', () => {
  let app: INestApplication, p: PrismaService;
  const oldSlug = process.env.DEMO_ORGANIZATION_SLUG;
  beforeAll(async () => {
    const db = process.env.CREDIT_TEST_DATABASE;
    if (!db?.startsWith('activityos_stage7b1_test_stage7b2_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${db}`) throw new Error('Dedicated issuance database required');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api/v1'); app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); app.useGlobalFilters(new HttpExceptionFilter()); await app.init(); p = app.get(PrismaService);
    const [r] = await p.$queryRaw<Array<{ db: string; version: string }>>`SELECT current_database() db,current_setting('server_version') version`;
    if (r.db !== db || r.version !== '17.11') throw new Error('Unexpected database');
  });
  afterAll(async () => { if (oldSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG; else process.env.DEMO_ORGANIZATION_SLUG = oldSlug; await app?.close(); });
  async function fixture(options: { state?: 'ACKNOWLEDGED' | 'RECORDED'; mark?: 'ABSENT' | 'EXCUSED' | 'PRESENT' | 'LATE' | null; sheet?: 'SUBMITTED' | 'DRAFT' | 'NONE'; enabled?: boolean; future?: boolean; legacy?: { org: string; policy: string } } = {}) {
    const org = options.legacy ? await p.organization.findUniqueOrThrow({ where: { id: options.legacy.org } }) : await p.organization.create({ data: { name: 'Synthetic Issuance Academy', slug: `credit-issue-${randomUUID()}` } }); process.env.DEMO_ORGANIZATION_SLUG = org.slug;
    const policy = options.legacy ? await p.organizationMakeUpPolicyVersion.findUniqueOrThrow({ where: { id: options.legacy.policy } }) : await p.organizationMakeUpPolicyVersion.create({ data: { organizationId: org.id, version: 1, effectiveFrom: new Date('2019-01-01'), creditsEnabled: options.enabled ?? true } });
    const instructor = await p.instructor.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Instructor' } });
    const group = await p.classGroup.create({ data: { organizationId: org.id, instructorId: instructor.id, name: 'Synthetic Issuance Class' } });
    const student = await p.student.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Student' } });
    const enrollment = await p.enrollment.create({ data: { organizationId: org.id, studentId: student.id, classGroupId: group.id, enrolledAt: new Date('2020-01-01') } });
    const start = options.future ? new Date(Date.now() + 86400000) : new Date('2020-01-02T10:00:00Z');
    const session = await p.classSession.create({ data: { organizationId: org.id, classGroupId: group.id, instructorId: instructor.id, origin: 'MANUAL_ONE_TIME', sessionDate: new Date(start.toISOString().slice(0, 10)), startTime: '10:00', endTime: '11:00', timeZone: 'UTC', startsAt: start, endsAt: new Date(start.getTime() + 3600000) } });
    const sheet = options.sheet === 'NONE' ? null : await p.attendanceSheet.create({ data: { organizationId: org.id, classSessionId: session.id, classGroupId: group.id, status: options.sheet ?? 'SUBMITTED', submittedAt: options.sheet === 'DRAFT' ? null : new Date(), rosterSnapshottedAt: new Date() } });
    const mark = sheet ? await p.attendanceRecord.create({ data: { organizationId: org.id, attendanceSheetId: sheet.id, classSessionId: session.id, classGroupId: group.id, studentId: student.id, enrollmentId: enrollment.id, status: options.mark === undefined ? 'ABSENT' : options.mark } }) : null;
    const absence = await p.absenceRequest.create({ data: { organizationId: org.id, studentId: student.id, enrollmentId: enrollment.id, classGroupId: group.id, sourceKind: 'SESSION', rootSessionId: session.id, resolvedSessionId: session.id, startsAt: session.startsAt, endsAt: session.endsAt, timeZone: session.timeZone, instructorId: instructor.id, policyVersionId: policy.id, recordedAt: new Date('2019-12-31'), noticeEvaluation: { creditIssued: false }, state: options.state ?? 'ACKNOWLEDGED', eligibility: 'ELIGIBLE_PENDING_ATTENDANCE', reason: 'Synthetic notice', reviewReason: 'Synthetic review', reviewedAt: new Date() } });
    return { org, policy, group, student, enrollment, session, sheet, mark, absence };
  }
  const get = (id: string) => request(app.getHttpServer()).get(`/api/v1/absence-requests/${id}/credit-eligibility`);
  const issue = (id: string, key: string = randomUUID(), extra = {}) => request(app.getHttpServer()).post(`/api/v1/absence-requests/${id}/credit`).send({ idempotencyKey: key, ...extra });
  const withdraw = (id: string) => request(app.getHttpServer()).post(`/api/v1/absence-requests/${id}/withdraw`).send({ reason: 'Synthetic withdrawal' });
  async function legacyFixture() {
    const candidates = JSON.parse(process.env.CREDIT_LEGACY_CANDIDATES ?? '[]') as Array<{ org: string; policy: string }>;
    for (const candidate of candidates) if (!await p.legacyCreditPolicyApproval.findFirst({ where: { policyVersionId: candidate.policy } })) return fixture({ legacy: candidate });
    throw new Error('No unused isolated legacy policy fixture remains');
  }
  async function snapshot() {
    return p.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const tables = await tx.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
      return Promise.all(tables.map(({ tablename }) => tx.$queryRawUnsafe(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) rows FROM "${tablename}" t`)));
    });
  }
  it('GET is fully read-only and issuance ignores cached eligibility', async () => {
    const f = await fixture(); const before = await snapshot();
    expect((await get(f.absence.id).expect(200)).body.data).toMatchObject({ eligible: true, blockers: [] });
    expect(await snapshot()).toEqual(before);
    const result = (await issue(f.absence.id).expect(201)).body.data;
    expect(result).toMatchObject({ duplicate: false, transaction: { transactionType: 'ISSUE', quantity: 1, createdByActorId: null } });
    expect(new Date(result.credit.expiresAt).getTime() - new Date(result.credit.issuedAt).getTime()).toBe(720 * 3600000);
    expect(result.transaction.occurredAt).toBe(result.credit.issuedAt);
    expect((await get(f.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'CREDIT_ALREADY_ISSUED' }));
  });
  it('replays identical commands and rejects different keys for an existing absence', async () => {
    const f = await fixture(); const key = randomUUID(); const first = (await issue(f.absence.id, key).expect(201)).body.data;
    const retry = (await issue(f.absence.id, key).expect(201)).body.data;
    expect(retry).toMatchObject({ duplicate: true, credit: first.credit, transaction: first.transaction });
    expect((await issue(f.absence.id).expect(409)).body.error.reasonCode).toBe('CREDIT_ALREADY_ISSUED');
    expect(await p.makeUpCredit.count({ where: { absenceRequestId: f.absence.id } })).toBe(1);
  });
  it('rejects the same tenant idempotency key for another absence', async () => {
    const f = await fixture(); const key = randomUUID(); await issue(f.absence.id, key).expect(201);
    const another = await p.classSession.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.session.instructorId, origin: 'MANUAL_ONE_TIME', sessionDate: f.session.sessionDate, startsAt: f.session.startsAt, endsAt: f.session.endsAt, startTime: '10:00', endTime: '11:00', timeZone: 'UTC' } });
    const { id: _id, ...data } = f.absence; void _id;
    const absent = await p.absenceRequest.create({ data: { ...data, rootSessionId: another.id, resolvedSessionId: another.id, noticeEvaluation: {} } });
    expect((await issue(absent.id, key).expect(409)).body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
  });
  it('serializes same-key and different-key concurrent issuance', async () => {
    const f = await fixture(); const key = randomUUID(); const results = await Promise.all([issue(f.absence.id, key), issue(f.absence.id, key), issue(f.absence.id)]);
    expect(results.filter(r => r.status === 201).length).toBeGreaterThanOrEqual(1); expect(results.every(r => r.status === 201 || r.status === 409)).toBe(true);
    expect(await p.makeUpCredit.count({ where: { absenceRequestId: f.absence.id } })).toBe(1); expect(await p.creditTransaction.count({ where: { organizationId: f.org.id } })).toBe(1);
  });
  it('serializes withdrawal versus ISSUE with no inconsistent committed state', async () => {
    const f = await fixture(); const replies = await Promise.all([issue(f.absence.id), withdraw(f.absence.id)]);
    expect(replies.filter(r => r.status === 201)).toHaveLength(1); expect(replies.filter(r => r.status === 409)).toHaveLength(1);
    const credit = await p.makeUpCredit.findFirst({ where: { absenceRequestId: f.absence.id } });
    expect((await p.absenceRequest.findUniqueOrThrow({ where: { id: f.absence.id } })).state).toBe(credit ? 'ACKNOWLEDGED' : 'WITHDRAWN');
  });
  it('withdrawal after issuance returns a stable 409 without modifying history', async () => {
    const f = await fixture(); await issue(f.absence.id).expect(201); const before = await snapshot();
    expect((await withdraw(f.absence.id).expect(409)).body.error.reasonCode).toBe('CREDIT_ALREADY_ISSUED'); expect(await snapshot()).toEqual(before);
  });
  it.each([
    [{ state: 'RECORDED' as const }, 'ABSENCE_NOT_ACKNOWLEDGED'],
    [{ enabled: false }, 'CREDITS_DISABLED'],
    [{ sheet: 'DRAFT' as const }, 'ATTENDANCE_NOT_SUBMITTED'],
    [{ sheet: 'NONE' as const }, 'ATTENDANCE_NOT_SUBMITTED'],
    [{ mark: 'PRESENT' as const }, 'ATTENDANCE_NOT_QUALIFYING'],
    [{ mark: null }, 'ATTENDANCE_NOT_QUALIFYING'],
    [{ future: true }, 'SOURCE_SESSION_NOT_ENDED']
  ])('reports eligibility blockers for %j', async (options, code) => {
    const f = await fixture(options); const result = (await get(f.absence.id).expect(200)).body.data;
    expect(result.eligible).toBe(false); expect(result.blockers).toContainEqual(expect.objectContaining({ code })); await issue(f.absence.id).expect(409);
  });
  it('accepts an inactive student with a valid historical enrollment and EXCUSED mark', async () => {
    const f = await fixture({ mark: 'EXCUSED' }); await p.student.update({ where: { id: f.student.id }, data: { status: 'INACTIVE' } }); await issue(f.absence.id).expect(201);
  });
  it('rejects exact enrollment mismatch and historical overlap', async () => {
    const f = await fixture(); await p.enrollment.update({ where: { id: f.enrollment.id }, data: { status: 'INACTIVE', endedAt: f.session.startsAt, endReason: 'DEACTIVATED' } });
    const replacement = await p.enrollment.create({ data: { organizationId: f.org.id, studentId: f.student.id, classGroupId: f.group.id, enrolledAt: f.session.startsAt } });
    await p.attendanceRecord.update({ where: { id: f.mark!.id }, data: { enrollmentId: replacement.id } });
    expect((await get(f.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'ENROLLMENT_MISMATCH' }));
    const a = await fixture(); await p.enrollment.create({ data: { organizationId: a.org.id, studentId: a.student.id, classGroupId: a.group.id, status: 'INACTIVE', enrolledAt: new Date('2019-01-01'), endedAt: new Date('2021-01-01'), endReason: 'DEACTIVATED' } });
    expect((await get(a.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'ENROLLMENT_AMBIGUOUS' })); await issue(a.absence.id).expect(409);
  });
  it('rejects cancelled and stale source sessions', async () => {
    const f = await fixture(); await p.classSession.update({ where: { id: f.session.id }, data: { status: 'CANCELLED' } });
    expect((await get(f.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'SOURCE_CANCELLED' })); await issue(f.absence.id).expect(409);
    const other = await fixture(); await p.classSession.update({ where: { id: other.session.id }, data: { startsAt: new Date('2020-01-02T10:30:00Z') } });
    expect((await get(other.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'SOURCE_CHANGED' }));
  });
  it('follows reschedule identity to the qualifying replacement attendance', async () => {
    const f = await fixture({ sheet: 'NONE' }); await p.classSession.update({ where: { id: f.session.id }, data: { status: 'CANCELLED' } });
    const replacement = await p.classSession.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, instructorId: f.session.instructorId, origin: 'RESCHEDULE_REPLACEMENT', rescheduledFromSessionId: f.session.id, sessionDate: f.session.sessionDate, startsAt: f.session.startsAt, endsAt: f.session.endsAt, startTime: '10:00', endTime: '11:00', timeZone: 'UTC' } });
    const sheet = await p.attendanceSheet.create({ data: { organizationId: f.org.id, classSessionId: replacement.id, classGroupId: f.group.id, status: 'SUBMITTED', submittedAt: new Date(), rosterSnapshottedAt: new Date() } });
    await p.attendanceRecord.create({ data: { organizationId: f.org.id, attendanceSheetId: sheet.id, classSessionId: replacement.id, classGroupId: f.group.id, studentId: f.student.id, enrollmentId: f.enrollment.id, status: 'ABSENT' } });
    expect((await issue(f.absence.id).expect(201)).body.data.credit.qualifyingSessionId).toBe(replacement.id);
  });
  it('does not materialize a projected occurrence or initialize attendance on GET', async () => {
    const f = await fixture(); const schedule = await p.recurringSchedule.create({ data: { organizationId: f.org.id, classGroupId: f.group.id, dayOfWeek: 4, startTime: '10:00', endTime: '11:00' } });
    const { id: _id, ...data } = f.absence; void _id;
    const a = await p.absenceRequest.create({ data: { ...data, sourceKind: 'RECURRING', recurringScheduleId: schedule.id, sourceOccurrenceDate: new Date('2020-01-02'), rootSessionId: null, resolvedSessionId: null, noticeEvaluation: {} } });
    const before = await snapshot(); expect((await get(a.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'SOURCE_NOT_MATERIALIZED' })); expect(await snapshot()).toEqual(before); await issue(a.id).expect(409);
  });
  it('approves the exact closed historical policy explicitly, immutably and idempotently', async () => {
    const f = await legacyFixture(); const before = await p.organizationMakeUpPolicyVersion.findUniqueOrThrow({ where: { id: f.policy.id } });
    expect((await get(f.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'CREDIT_RULES_UNCONFIRMED' }));
    const path = `/api/v1/organization/credit-policy-versions/${f.policy.id}/legacy-approval`;
    const first = (await request(app.getHttpServer()).post(path).send({ reason: 'Explicit reviewed legacy rule' }).expect(201)).body.data;
    expect(first.approval.createdByActorId).toBeNull(); expect((await request(app.getHttpServer()).post(path).send({ reason: 'Explicit reviewed legacy rule' }).expect(201)).body.data.duplicate).toBe(true);
    await request(app.getHttpServer()).post(path).send({ reason: 'Different approval' }).expect(409);
    await issue(f.absence.id).expect(201); expect(await p.organizationMakeUpPolicyVersion.findUniqueOrThrow({ where: { id: f.policy.id } })).toEqual(before);
  });
  it('rejects future-dated approval evidence without inventing an approval expiry', async () => {
    const f = await legacyFixture();
    await p.$transaction(async tx => {
      await tx.$executeRawUnsafe("CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '2035-01-01'::timestamptz $$");
      await tx.legacyCreditPolicyApproval.create({ data: { organizationId: f.org.id, policyVersionId: f.policy.id, reason: 'Synthetic future approval' } });
      await tx.$executeRawUnsafe('CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$');
    });
    expect((await get(f.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'POLICY_APPROVAL_NOT_EFFECTIVE' })); await issue(f.absence.id).expect(409);
  });
  it('creates future enabled/disabled versions without changing the recorded policy', async () => {
    const f = await fixture(); const path = '/api/v1/organization/credit-policy-versions';
    const dto = { effectiveFrom: '2035-01-01T00:00:00Z', minimumNoticeHours: 48, eligibleAbsenceStatuses: ['ABSENT'], creditsEnabled: false, creditQuantity: 1, creditLifetimeDays: 30 };
    const future = (await request(app.getHttpServer()).post(path).send(dto).expect(201)).body.data;
    expect(future).toMatchObject({ version: 2, creditsEnabled: false });
    expect((await request(app.getHttpServer()).post(path).send(dto).expect(201)).body.data.id).toBe(future.id);
    await request(app.getHttpServer()).post(path).send({ ...dto, creditsEnabled: true }).expect(409);
    expect((await request(app.getHttpServer()).get(path).expect(200)).body.data.items).toHaveLength(2);
    expect((await get(f.absence.id).expect(200)).body.data.eligible).toBe(true);
    await expect(p.organizationMakeUpPolicyVersion.update({ where: { id: future.id }, data: { creditsEnabled: true } })).rejects.toThrow();
    await issue(f.absence.id).expect(201);
  });
  it('rejects tenant leaks, invalid inputs and client ownership/actor/timestamp fields', async () => {
    const f = await fixture(); await fixture(); await get(f.absence.id).expect(404); await issue(f.absence.id).expect(404);
    await request(app.getHttpServer()).post(`/api/v1/organization/credit-policy-versions/${f.policy.id}/legacy-approval`).send({ reason: 'Other tenant' }).expect(404);
    const active = await fixture();
    for (const extra of [{ quantity: 2 }, { organizationId: f.org.id }, { createdByActorId: randomUUID() }, { issuedAt: new Date().toISOString() }]) await issue(active.absence.id, randomUUID(), extra).expect(400);
    await issue(active.absence.id, 'bad').expect(400); await get('bad').expect(400);
    const prior = process.env.NODE_ENV;
    try { process.env.NODE_ENV = 'production'; await issue(active.absence.id).expect(403); await request(app.getHttpServer()).post('/api/v1/organization/credit-policy-versions').send({}).expect(403); } finally { if (prior === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prior; }
  });
  it('does not reissue revoked or expired credits, but preserves same-key retries', async () => {
    const f = await fixture(); const key = randomUUID(); const c = (await issue(f.absence.id, key).expect(201)).body.data.credit;
    await p.creditTransaction.create({ data: { organizationId: f.org.id, studentId: f.student.id, creditId: c.id, transactionType: 'REVOKE', quantity: 1, reason: 'Synthetic revoke', idempotencyKey: randomUUID(), commandFingerprint: 'a'.repeat(64) } });
    await issue(f.absence.id).expect(409); expect((await issue(f.absence.id, key).expect(201)).body.data.duplicate).toBe(true); await withdraw(f.absence.id).expect(409);
    const expired = await fixture(); const expiredKey = randomUUID();
    await p.$executeRawUnsafe("CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '2020-01-03'::timestamptz $$");
    try { await issue(expired.absence.id, expiredKey).expect(201); } finally { await p.$executeRawUnsafe('CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$'); }
    expect((await get(expired.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'CREDIT_ALREADY_ISSUED' })); await issue(expired.absence.id).expect(409); await issue(expired.absence.id, expiredKey).expect(201);
  });
  it('rolls back a real grant INSERT when matching ledger insertion fails', async () => {
    const f = await fixture(); const before = await snapshot();
    type Run = (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number }) => Promise<unknown>;
    const actual = p.$transaction.bind(p) as Run; const failure = jest.fn().mockRejectedValue(new Error('Synthetic ledger failure'));
    const spy = jest.spyOn(p, '$transaction');
    spy.mockImplementationOnce(((work, options) => actual(tx => work(new Proxy(tx, { get(target, key) { if (key === 'creditTransaction') return new Proxy(target.creditTransaction, { get(delegate, field) { return field === 'create' ? failure : Reflect.get(delegate, field); } }); return Reflect.get(target, key); } })), options)) as Run as typeof p.$transaction);
    try { await issue(f.absence.id).expect(500); expect(failure).toHaveBeenCalledTimes(1); } finally { spy.mockRestore(); }
    expect(await snapshot()).toEqual(before);
  });
  it('returns the same committed result for concurrent identical keys', async () => {
    const f = await fixture(); const key = randomUUID(); const replies = await Promise.all([issue(f.absence.id, key), issue(f.absence.id, key), issue(f.absence.id, key)]);
    expect(replies.every(r => r.status === 201)).toBe(true); expect(new Set(replies.map(r => r.body.data.credit.id)).size).toBe(1); expect(replies.filter(r => r.body.data.duplicate)).toHaveLength(2);
  });
  it('rejects issuance if withdrawal commits first', async () => {
    const f = await fixture(); await withdraw(f.absence.id).expect(201); expect((await issue(f.absence.id).expect(409)).body.error.reasonCode).toBe('ABSENCE_NOT_ACKNOWLEDGED'); expect(await p.makeUpCredit.count({ where: { absenceRequestId: f.absence.id } })).toBe(0);
  });
  it('does not infer unknown legacy one-time provenance', async () => {
    const f = await fixture(); await p.classSession.update({ where: { id: f.session.id }, data: { origin: 'LEGACY_UNCLASSIFIED' } });
    expect((await get(f.absence.id).expect(200)).body.data.blockers).toContainEqual(expect.objectContaining({ code: 'SOURCE_IDENTITY_INVALID' })); await issue(f.absence.id).expect(409);
  });
  it('does not alter attendance, sessions, enrollment or source audit when issuing', async () => {
    const f = await fixture();
    const tables = ['students','enrollments','class_groups','class_sessions','class_session_history','attendance_sheets','attendance_records','attendance_events','absence_requests','absence_make_up_events','organization_make_up_policy_versions'];
    const capture = () => Promise.all(tables.map(t => p.$queryRawUnsafe(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) rows FROM "${t}" t WHERE organization_id=$1::uuid`,f.org.id)));
    const before = await capture(); await issue(f.absence.id).expect(201); expect(await capture()).toEqual(before);
  });

  it('normalizes UUID identity for same-key retries with different letter casing', async () => {
    const f = await fixture(); const key = randomUUID(); await issue(f.absence.id.toUpperCase(), key).expect(201);
    expect((await issue(f.absence.id, key).expect(201)).body.data.duplicate).toBe(true);
    expect((await get(f.absence.id.toUpperCase()).expect(200)).body.data.absenceRequestId).toBe(f.absence.id);
  });

});
