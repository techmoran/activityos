import { Prisma, PrismaClient, CreditTransactionType } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';

type Tx = Prisma.TransactionClient;
const realClock = "CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$";

describe('Stage 7B.1 credit foundation (dedicated PostgreSQL only; retained audit fixtures)', () => {
  let p: PrismaClient;
  beforeAll(async () => {
    const db = process.env.CREDIT_TEST_DATABASE;
    if (!db?.startsWith('activityos_stage7b1_test_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${db}`) throw new Error('Dedicated Stage 7B.1 database required');
    p = new PrismaClient();
    const [identity] = await p.$queryRaw<Array<{ db: string; version: string }>>`SELECT current_database() db,current_setting('server_version') version`;
    if (identity.db !== db || identity.version !== '17.11') throw new Error('Unexpected test database');
  });
  afterAll(async () => { await p?.$disconnect(); });

  async function fixture(existing?: { org: { id: string }; policy: { id: string } }, state: 'ACKNOWLEDGED' | 'RECORDED' = 'ACKNOWLEDGED') {
    const org = existing?.org ?? await p.organization.create({ data: { name: 'Synthetic Credit Academy', slug: `credit-${randomUUID()}` } });
    const policy = existing?.policy ?? await p.organizationMakeUpPolicyVersion.create({ data: { organizationId: org.id, version: 1, effectiveFrom: new Date('2019-01-01'), creditsEnabled: true } });
    const instructor = await p.instructor.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Instructor' } });
    const group = await p.classGroup.create({ data: { organizationId: org.id, instructorId: instructor.id, name: 'Synthetic Credit Class' } });
    const student = await p.student.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Student' } });
    const enrollment = await p.enrollment.create({ data: { organizationId: org.id, studentId: student.id, classGroupId: group.id, enrolledAt: new Date('2020-01-01') } });
    const session = await p.classSession.create({ data: { organizationId: org.id, classGroupId: group.id, instructorId: instructor.id, origin: 'MANUAL_ONE_TIME', sessionDate: new Date('2020-01-02'), startTime: '10:00', endTime: '11:00', timeZone: 'UTC', startsAt: new Date('2020-01-02T10:00:00Z'), endsAt: new Date('2020-01-02T11:00:00Z') } });
    const sheet = await p.attendanceSheet.create({ data: { organizationId: org.id, classSessionId: session.id, classGroupId: group.id, status: 'SUBMITTED', submittedAt: new Date('2020-01-03'), rosterSnapshottedAt: new Date('2020-01-03') } });
    const mark = await p.attendanceRecord.create({ data: { organizationId: org.id, attendanceSheetId: sheet.id, classSessionId: session.id, classGroupId: group.id, studentId: student.id, enrollmentId: enrollment.id, status: 'ABSENT' } });
    const absence = await p.absenceRequest.create({ data: { organizationId: org.id, studentId: student.id, enrollmentId: enrollment.id, classGroupId: group.id, sourceKind: 'SESSION', rootSessionId: session.id, resolvedSessionId: session.id, startsAt: session.startsAt, endsAt: session.endsAt, timeZone: session.timeZone, instructorId: instructor.id, policyVersionId: policy.id, recordedAt: new Date('2019-12-31'), noticeEvaluation: { noticeResult: 'ON_TIME', creditIssued: false }, state, eligibility: 'ELIGIBLE', reason: 'Synthetic source absence', reviewReason: 'Synthetic acknowledgment', reviewedAt: new Date('2020-01-03') } });
    const data: Prisma.MakeUpCreditUncheckedCreateInput = { organizationId: org.id, studentId: student.id, absenceRequestId: absence.id, policyVersionId: policy.id, enrollmentId: enrollment.id, classGroupId: group.id, qualifyingAttendanceRecordId: mark.id, qualifyingSessionId: session.id, issuanceEvidence: { test: true } };
    return { org, policy, group, student, enrollment, session, sheet, mark, absence, data };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  type Credit = Awaited<ReturnType<PrismaClient['makeUpCredit']['create']>>;
  async function ledger(tx: Tx, c: Credit, type: CreditTransactionType, overrides: Partial<Prisma.CreditTransactionUncheckedCreateInput> = {}) {
    return tx.creditTransaction.create({ data: { organizationId: c.organizationId, studentId: c.studentId, creditId: c.id, transactionType: type, quantity: 1, idempotencyKey: randomUUID(), commandFingerprint: createHash('sha256').update(`${type}:${c.id}`).digest('hex'), ...(type === 'REVOKE' ? { reason: 'Synthetic revocation' } : {}), ...overrides } });
  }
  async function grant(tx: Tx, f: Fixture, credit: Partial<Prisma.MakeUpCreditUncheckedCreateInput> = {}, entry: Partial<Prisma.CreditTransactionUncheckedCreateInput> = {}) {
    const c = await tx.makeUpCredit.create({ data: { ...f.data, ...credit } });
    await ledger(tx, c, 'ISSUE', entry);
    return c;
  }
  const issue = (f: Fixture, credit: Partial<Prisma.MakeUpCreditUncheckedCreateInput> = {}, entry: Partial<Prisma.CreditTransactionUncheckedCreateInput> = {}) => p.$transaction(tx => grant(tx, f, credit, entry));
  const terminal = (c: Credit, type: CreditTransactionType, overrides: Partial<Prisma.CreditTransactionUncheckedCreateInput> = {}) => p.$transaction(tx => ledger(tx, c, type, overrides));
  // Tests replace only the database clock FUNCTION inside a transaction on the dedicated clone.
  // Success restores it before COMMIT; failure rolls the DDL back. No audit trigger is disabled.
  const clock = <T>(at: string, work: (tx: Tx) => Promise<T>) => p.$transaction(async tx => {
    if (!/^\d{4}-\d\d-\d\dT[0-9:.]+Z$/.test(at)) throw new Error('Invalid test clock');
    await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '${at}'::timestamptz $$`);
    const result = await work(tx); await tx.$executeRawUnsafe(realClock); return result;
  });
  async function available(c: Credit, at: Date = new Date()) {
    const [r] = await p.$queryRaw<Array<{ value: bigint }>>`SELECT make_up_credit_available_quantity(${c.id}::uuid,${c.organizationId}::uuid,${at}::timestamptz) value`;
    return Number(r.value);
  }

  it('has the new tables, composite keys, partial indexes and enabled audit triggers', async () => {
    const objects = await p.$queryRaw<Array<{ name: string }>>`SELECT indexname name FROM pg_indexes WHERE schemaname='public' AND indexname IN ('make_up_credit_absence_key','credit_transaction_one_issue','credit_transaction_one_terminal','attendance_credit_source_key','absence_credit_source_key')`;
    expect(objects).toHaveLength(5);
    const triggers = await p.$queryRaw<Array<{ name: string }>>`SELECT tgname name FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND tgname IN ('credit_grant_no_update_delete','credit_ledger_no_update_delete','legacy_credit_approval_no_update_delete','attendance_events_no_update_or_delete','absence_events_no_update_delete')`;
    expect(triggers).toHaveLength(5);
  });
  it('commits one immutable grant and ISSUE with database-derived 720-hour expiry and evidence', async () => {
    const f = await fixture(); const c = await issue(f);
    expect(c.expiresAt.getTime() - c.issuedAt.getTime()).toBe(720 * 3600000);
    expect(c.issuanceEvidence).toMatchObject({ attendanceRecordId: f.mark.id, enrollmentId: f.enrollment.id, quantity: 1, lifetimeHours: 720 });
    const entry = await p.creditTransaction.findFirstOrThrow({ where: { creditId: c.id } });
    expect(entry.occurredAt).toEqual(c.issuedAt); expect(await available(c)).toBe(1);
  });
  it('rejects a committed credit without ISSUE and rolls back its entire insertion', async () => {
    const f = await fixture(); await expect(p.$transaction(tx => tx.makeUpCredit.create({ data: f.data }))).rejects.toThrow();
    expect(await p.makeUpCredit.count({ where: { absenceRequestId: f.absence.id } })).toBe(0);
  });
  it('rejects duplicate grants and ISSUE entries', async () => {
    const f = await fixture(); const c = await issue(f);
    await expect(issue(f)).rejects.toThrow(); await expect(terminal(c, 'ISSUE')).rejects.toThrow();
    expect(await p.creditTransaction.count({ where: { creditId: c.id } })).toBe(1);
  });
  it.each([0, -1, 2])('rejects ISSUE quantity %s with no partial grant or ledger', async quantity => {
    const f = await fixture(); await expect(issue(f, {}, { quantity })).rejects.toThrow();
    expect(await p.makeUpCredit.count({ where: { absenceRequestId: f.absence.id } })).toBe(0);
    expect(await p.creditTransaction.count({ where: { organizationId: f.org.id } })).toBe(0);
  });
  it('rejects supplied credit timestamps, invalid expiry and supplied ledger timestamps', async () => {
    const f = await fixture();
    await expect(issue(f, { expiresAt: new Date('1900-01-01') })).rejects.toThrow();
    await expect(issue(f, { issuedAt: new Date('2030-01-01') })).rejects.toThrow();
    await expect(issue(f, {}, { occurredAt: new Date('2030-01-01') })).rejects.toThrow();
  });
  it('rejects cross-tenant/student, policy and qualifying-attendance references', async () => {
    const f = await fixture(); const other = await fixture();
    for (const change of [{ organizationId: other.org.id }, { studentId: other.student.id }, { policyVersionId: other.policy.id }, { qualifyingAttendanceRecordId: other.mark.id }, { enrollmentId: other.enrollment.id }]) await expect(issue(f, change)).rejects.toThrow();
    const c = await issue(f); await expect(terminal(c, 'REVOKE', { organizationId: other.org.id })).rejects.toThrow();
  });
  it('rejects a matching-tenant attendance record for another student/enrollment', async () => {
    const f = await fixture(); const other = await fixture({ org: f.org, policy: f.policy });
    await expect(issue(f, { qualifyingAttendanceRecordId: other.mark.id, qualifyingSessionId: other.session.id })).rejects.toThrow();
  });
  it('requires submitted qualifying attendance and preserves current source records', async () => {
    const f = await fixture(); await p.attendanceRecord.update({ where: { id: f.mark.id }, data: { status: 'PRESENT' } });
    await expect(issue(f)).rejects.toThrow();
    await p.attendanceRecord.update({ where: { id: f.mark.id }, data: { status: 'ABSENT' } });
    await p.attendanceSheet.update({ where: { id: f.sheet.id }, data: { status: 'DRAFT', submittedAt: null } });
    await expect(issue(f)).rejects.toThrow();
  });
  it('accepts inactive historical students but rejects enrollment boundary ambiguity', async () => {
    const f = await fixture(); await p.student.update({ where: { id: f.student.id }, data: { status: 'INACTIVE' } });
    await issue(f);
    const ambiguous = await fixture();
    await p.enrollment.create({ data: { organizationId: ambiguous.org.id, studentId: ambiguous.student.id, classGroupId: ambiguous.group.id, status: 'INACTIVE', enrolledAt: new Date('2019-01-01'), endedAt: new Date('2021-01-01'), endReason: 'DEACTIVATED' } });
    await expect(issue(ambiguous)).rejects.toThrow();
  });
  it('protects grant and ledger UPDATE, DELETE and TRUNCATE', async () => {
    const f = await fixture(); const c = await issue(f); const entry = await p.creditTransaction.findFirstOrThrow({ where: { creditId: c.id } });
    await expect(p.makeUpCredit.update({ where: { id: c.id }, data: { issuanceEvidence: { rewritten: true } } })).rejects.toThrow(/immutable/);
    await expect(p.makeUpCredit.delete({ where: { id: c.id } })).rejects.toThrow();
    await expect(p.creditTransaction.update({ where: { id: entry.id }, data: { quantity: 2 } })).rejects.toThrow(/immutable/);
    await expect(p.creditTransaction.delete({ where: { id: entry.id } })).rejects.toThrow(/immutable/);
    for (const table of ['credit_transactions', 'make_up_credits']) await expect(p.$executeRawUnsafe(`TRUNCATE ${table} CASCADE`)).rejects.toThrow(/immutable/);
  });
  it('rejects idempotency-key reuse across different commands and rolls back the second grant', async () => {
    const f = await fixture(); const second = await fixture({ org: f.org, policy: f.policy }); const key = randomUUID();
    await issue(f, {}, { idempotencyKey: key }); await expect(issue(second, {}, { idempotencyKey: key, commandFingerprint: 'f'.repeat(64) })).rejects.toThrow();
    expect(await p.makeUpCredit.count({ where: { absenceRequestId: second.absence.id } })).toBe(0);
  });
  it('revokes a whole unused credit and requires a reason', async () => {
    const f = await fixture(); const c = await issue(f);
    await expect(terminal(c, 'REVOKE', { reason: null })).rejects.toThrow();
    await terminal(c, 'REVOKE'); expect(await available(c)).toBe(0);
    await expect(terminal(c, 'REVOKE')).rejects.toThrow();
  });
  it('rejects negative balances from an oversized terminal debit', async () => {
    const f = await fixture(); const c = await issue(f);
    await expect(terminal(c, 'REVOKE', { quantity: 2 })).rejects.toThrow();
    expect(await available(c)).toBe(1); expect(await p.creditTransaction.count({ where: { creditId: c.id } })).toBe(1);
  });
  it('has zero available balance at the exact expiration boundary before posting EXPIRE', async () => {
    const f = await fixture(); const c = await clock('2035-01-01T00:00:00Z', tx => grant(tx, f));
    expect(await available(c, new Date(c.expiresAt.getTime() - 1))).toBe(1);
    expect(await available(c, c.expiresAt)).toBe(0);
    expect(await p.creditTransaction.count({ where: { creditId: c.id, transactionType: 'EXPIRE' } })).toBe(0);
    await expect(clock(new Date(c.expiresAt.getTime() - 1).toISOString(), tx => ledger(tx, c, 'EXPIRE'))).rejects.toThrow();
    await expect(clock(c.expiresAt.toISOString(), tx => ledger(tx, c, 'REVOKE'))).rejects.toThrow();
    await clock(c.expiresAt.toISOString(), tx => ledger(tx, c, 'EXPIRE'));
    await expect(clock(c.expiresAt.toISOString(), tx => ledger(tx, c, 'EXPIRE'))).rejects.toThrow();
  });
  it('supports delayed expiration and never permits a second terminal event', async () => {
    const f = await fixture(); const c = await clock('2020-01-03T00:00:00Z', tx => grant(tx, f));
    expect(await available(c)).toBe(0); await terminal(c, 'EXPIRE');
    await expect(terminal(c, 'REVOKE')).rejects.toThrow(); await expect(terminal(c, 'EXPIRE')).rejects.toThrow();
  });
  it('rejects EXPIRE after REVOKE even at a later eligible expiration time', async () => {
    const f = await fixture(); const c = await issue(f); await terminal(c, 'REVOKE');
    await expect(clock(c.expiresAt.toISOString(), tx => ledger(tx, c, 'EXPIRE'))).rejects.toThrow();
  });
  it('serializes concurrent duplicate issuance', async () => {
    const f = await fixture(); const results = await Promise.allSettled([issue(f), issue(f), issue(f)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await p.makeUpCredit.count({ where: { absenceRequestId: f.absence.id } })).toBe(1);
  });
  it('serializes concurrent unexpired terminal commands', async () => {
    const f = await fixture(); const c = await issue(f);
    const results = await Promise.allSettled([terminal(c, 'REVOKE'), terminal(c, 'REVOKE'), terminal(c, 'REVOKE')]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(await available(c)).toBe(0);
  });
  it('serializes expiration/revocation races with expiration winning for expired credits', async () => {
    const f = await fixture(); const c = await clock('2020-01-03T00:00:00Z', tx => grant(tx, f));
    const results = await Promise.allSettled([terminal(c, 'EXPIRE'), terminal(c, 'REVOKE'), terminal(c, 'EXPIRE')]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await p.creditTransaction.findMany({ where: { creditId: c.id, transactionType: { not: 'ISSUE' } } }))[0].transactionType).toBe('EXPIRE');
  });
  it('does not retroactively enable legacy policies; approval is explicit, immutable and scoped', async () => {
    const org = { id: process.env.LEGACY_CREDIT_ORGANIZATION_ID! }; const policy = { id: process.env.LEGACY_CREDIT_POLICY_ID! };
    const before = await p.organizationMakeUpPolicyVersion.findUniqueOrThrow({ where: { id: policy.id } });
    expect(before).toMatchObject({ creditsEnabled: null, creditQuantity: null, creditLifetimeDays: null, futureRules: { preserved: true } });
    const f = await fixture({ org, policy }); await expect(issue(f)).rejects.toThrow(/approval required/);
    const approval = await p.legacyCreditPolicyApproval.findFirst({ where: { organizationId: org.id, policyVersionId: policy.id } }) ?? await p.legacyCreditPolicyApproval.create({ data: { organizationId: org.id, policyVersionId: policy.id, reason: 'Explicit synthetic legacy approval' } });
    await issue(f, { legacyApprovalId: approval.id });
    expect(await p.organizationMakeUpPolicyVersion.findUniqueOrThrow({ where: { id: policy.id } })).toEqual(before);
    await expect(p.legacyCreditPolicyApproval.update({ where: { id: approval.id }, data: { reason: 'Changed' } })).rejects.toThrow(/immutable/);
    await expect(p.legacyCreditPolicyApproval.delete({ where: { id: approval.id } })).rejects.toThrow(/immutable/);
    await expect(p.$executeRawUnsafe('TRUNCATE legacy_credit_policy_approvals CASCADE')).rejects.toThrow(/immutable/);
    const other = await fixture();
    await expect(p.legacyCreditPolicyApproval.create({ data: { organizationId: other.org.id, policyVersionId: policy.id, reason: 'Wrong tenant' } })).rejects.toThrow();
    await expect(p.legacyCreditPolicyApproval.create({ data: { organizationId: other.org.id, policyVersionId: other.policy.id, reason: 'Not legacy' } })).rejects.toThrow();
    await expect(issue(other, { legacyApprovalId: approval.id })).rejects.toThrow();
  });
  it('new policies default to disabled credits with exactly one unit and 30 days', async () => {
    const org = await p.organization.create({ data: { name: 'Synthetic New Policy', slug: `credit-${randomUUID()}` } });
    const policy = await p.organizationMakeUpPolicyVersion.create({ data: { organizationId: org.id, version: 1, effectiveFrom: new Date() } });
    expect(policy).toMatchObject({ creditsEnabled: false, creditQuantity: 1, creditLifetimeDays: 30 });
    for (const change of [{ creditQuantity: 2 }, { creditLifetimeDays: 0 }]) await expect(p.organizationMakeUpPolicyVersion.create({ data: { organizationId: org.id, version: 2, effectiveFrom: new Date(Date.now() + 100000), ...change } })).rejects.toThrow();
  });
  it('blocks absence withdrawal after any grant, including a revoked grant', async () => {
    const f = await fixture(); const c = await issue(f); await terminal(c, 'REVOKE');
    await expect(p.absenceRequest.update({ where: { id: f.absence.id }, data: { state: 'WITHDRAWN', withdrawalReason: 'Attempted withdrawal', withdrawnAt: new Date() } })).rejects.toThrow(/credit prevents/);
  });
  it('rejects unsupported future transaction types without rewriting historical ISSUE data', async () => {
    const f = await fixture(); const c = await issue(f); const before = await p.creditTransaction.findMany({ where: { creditId: c.id } });
    await expect(p.$executeRaw`INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,idempotency_key,command_fingerprint) VALUES (${randomUUID()}::uuid,${c.organizationId}::uuid,${c.studentId}::uuid,${c.id}::uuid,'RESERVE',1,${randomUUID()}::uuid,${'a'.repeat(64)})`).rejects.toThrow();
    expect(await p.creditTransaction.findMany({ where: { creditId: c.id } })).toEqual(before);
  });
  it('accepts EXCUSED attendance permitted by the recorded policy', async () => {
    const f = await fixture(); await p.attendanceRecord.update({ where: { id: f.mark.id }, data: { status: 'EXCUSED' } });
    const c = await issue(f); expect(c.issuanceEvidence).toMatchObject({ attendanceStatus: 'EXCUSED' });
  });
  it.each([null, 'PRESENT', 'LATE'] as const)('does not issue for unqualified attendance %s', async status => {
    const f = await fixture(); await p.attendanceRecord.update({ where: { id: f.mark.id }, data: { status } });
    await expect(issue(f)).rejects.toThrow();
  });
  it('requires acknowledgment and explicit credit enablement', async () => {
    await expect(issue(await fixture(undefined, 'RECORDED'))).rejects.toThrow();
    const org = await p.organization.create({ data: { name: 'Synthetic Disabled Credits', slug: `credit-${randomUUID()}` } });
    const policy = await p.organizationMakeUpPolicyVersion.create({ data: { organizationId: org.id, version: 1, effectiveFrom: new Date('2019-01-01') } });
    await expect(issue(await fixture({ org, policy }))).rejects.toThrow();
  });
  it('uses half-open historical enrollment boundaries', async () => {
    const f = await fixture(); await p.enrollment.update({ where: { id: f.enrollment.id }, data: { status: 'INACTIVE', endedAt: f.session.startsAt, endReason: 'DEACTIVATED' } });
    await expect(issue(f)).rejects.toThrow();
    await p.enrollment.update({ where: { id: f.enrollment.id }, data: { endedAt: new Date(f.session.startsAt.getTime() + 1) } });
    await issue(f);
  });

});
