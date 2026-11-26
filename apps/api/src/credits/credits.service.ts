import { organizationScopeWhere } from '../common/demo-organization.service';
import { recordedPolicy } from '../credit-policies/policy-resolver';
import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AbsencePolicyService } from '../absences/absence-policy.service';
import { CreateAbsencePolicyDto, PolicyPageDto } from '../absences/dto/absence.dto';
import { CreditEligibilityService } from './credit-eligibility.service';
import { ApproveLegacyCreditPolicyDto, IssueCreditDto, CreditListDto, RevokeCreditDto } from './credit.dto';

import { creditStateSql, terminalFingerprint, TerminalCreditOperation, CreditHistoryEntry, CreditLifecycleState } from './credit-lifecycle';

type Tx = Prisma.TransactionClient;
const conflict = (reasonCode: string, message: string) => new ConflictException({ reasonCode, message });
export const issueFingerprint = (organizationId: string, absenceRequestId: string, studentId: string) => createHash('sha256').update(JSON.stringify({ operation: 'ISSUE', organizationId, absenceRequestId, studentId })).digest('hex');

@Injectable()
export class CreditsService {
  constructor(private readonly prisma: PrismaService, private readonly eligibility: CreditEligibilityService, private readonly policies: AbsencePolicyService) {}
  private async run<T>(write: boolean, work: (tx: Tx, organizationId: string) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async tx => {
        if (!write) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
        await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5s'");
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
        const [schema] = await tx.$queryRaw<Array<{ ready: boolean }>>`SELECT to_regclass('public.make_up_credits') IS NOT NULL AND to_regclass('public.absence_eligibility_decisions') IS NOT NULL AND to_regclass('public.credit_transactions') IS NOT NULL AND to_regclass('public.legacy_credit_policy_approvals') IS NOT NULL AS ready`;
        if (!schema.ready) throw new ServiceUnavailableException({ message: 'Credit administration is unavailable until its approved database foundation is deployed.', reasonCode: 'CREDIT_FOUNDATION_PENDING' });
        const org = await tx.organization.findUnique({ where: organizationScopeWhere(), select: { id: true } });
        if (!org) throw new NotFoundException('Organization not found');
        if (write) await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org.id}::uuid FOR UPDATE`;
        return work(tx, org.id);
      }, { isolationLevel: write ? Prisma.TransactionIsolationLevel.ReadCommitted : Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const e = error as { code?: string; meta?: { code?: string } };
      if (e.code === 'P2002') throw conflict('CREDIT_UNIQUE_CONFLICT', 'This credit command conflicts with an existing grant or idempotency key. Refresh before retrying.');
      if (e.code === 'P2003' || e.code === 'P2004' || e.code === 'P2025' || ['23503', '23514', '55000'].includes(e.meta?.code ?? '')) throw conflict('CREDIT_INVARIANT_CONFLICT', 'The credit source or policy no longer satisfies the database rules. Refresh and review the source.');
      if (['P2034', 'P2028'].includes(e.code ?? '') || ['40P01', '40001', '55P03', '57014'].includes(e.meta?.code ?? '')) throw conflict('CREDIT_RETRYABLE_CONFLICT', 'A concurrent operation prevented this command. Retry using the same idempotency key.');
      throw error;
    }
  }
  getEligibility(id: string) { return this.run(false, async (tx, org) => (await this.eligibility.evaluate(tx, org, id)).response); }

  issue(id: string, dto: IssueCreditDto) {
    return this.run(true, async (tx, org) => {
      const initial = await tx.absenceRequest.findFirst({ where: { id, organizationId: org } });
      if (!initial) throw new NotFoundException('Absence request not found');
      const fingerprint = issueFingerprint(org, initial.id, initial.studentId);
      const old = await tx.creditTransaction.findUnique({ where: { organizationId_idempotencyKey: { organizationId: org, idempotencyKey: dto.idempotencyKey } }, include: { credit: true } });
      if (old) {
        if (old.transactionType !== 'ISSUE' || old.credit.absenceRequestId !== initial.id || old.commandFingerprint !== fingerprint) throw conflict('IDEMPOTENCY_KEY_REUSED', 'This idempotency key belongs to a different credit command.');
        const { credit, ...transaction } = old;
        return { credit, transaction, duplicate: true };
      }
      await tx.$queryRaw`SELECT id FROM students WHERE id=${initial.studentId}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${org}),hashtext(${'class-group:' + initial.classGroupId})) IS NULL`;
      await tx.$queryRaw`SELECT id FROM class_groups WHERE id=${initial.classGroupId}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
      const source = await this.eligibility.source(tx, org, initial);
      for (const sessionId of source.ids) await tx.$queryRaw`SELECT id FROM class_sessions WHERE id=${sessionId}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM absence_requests WHERE id=${id}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
      if (source.session) {
        await tx.$queryRaw`SELECT id FROM attendance_sheets WHERE class_session_id=${source.session.id}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM attendance_records WHERE class_session_id=${source.session.id}::uuid AND organization_id=${org}::uuid AND student_id=${initial.studentId}::uuid ORDER BY id FOR UPDATE`;
      }
      const current = await this.eligibility.evaluate(tx, org, id);
      if (!current.response.eligible || !current.session || !current.mark || !current.policy) throw new ConflictException({ message: current.response.blockers.map(b => b.message).join(' '), reasonCode: current.response.blockers[0]?.code ?? 'CREDIT_NOT_ELIGIBLE', blockers: current.response.blockers });
      // The foundation trigger captures issuedAt after these locks, computes expiresAt,
      // and enriches authoritative evidence. Caller timestamps are never supplied.
      const credit = await tx.makeUpCredit.create({ data: {
        organizationId: org, studentId: initial.studentId, absenceRequestId: id,
        policyVersionId: current.absence.policyVersionId, classGroupPolicyVersionId: current.absence.classGroupPolicyVersionId, enrollmentId: current.absence.enrollmentId,
        classGroupId: current.absence.classGroupId, qualifyingAttendanceRecordId: current.mark.id,
        qualifyingSessionId: current.session.id, legacyApprovalId: current.approval?.id ?? null,
        issuanceEvidence: { command: 'ISSUE', commandFingerprint: fingerprint }, createdByActorId: null
      } });
      const transaction = await tx.creditTransaction.create({ data: { organizationId: org, studentId: initial.studentId, creditId: credit.id, transactionType: 'ISSUE', quantity: 1, idempotencyKey: dto.idempotencyKey, commandFingerprint: fingerprint, createdByActorId: null } });
      await tx.$executeRawUnsafe('SET CONSTRAINTS credit_grant_requires_issue, credit_ledger_consistent IMMEDIATE');
      return { credit, transaction, duplicate: false };
    });
  }

  private async clock(tx: Tx) {
    const [row] = await tx.$queryRaw<Array<{ asOf: string }>>`SELECT credit_command_now()::text AS "asOf"`;
    return row.asOf;
  }

  balance(studentId: string) {
    return this.run(false, async (tx, org) => {
      const student = await tx.student.findFirst({ where: { id: studentId, organizationId: org }, select: { id: true } });
      if (!student) throw new NotFoundException('Student not found');
      const asOf = await this.clock(tx);
      const [totals] = await tx.$queryRaw<Array<{ totalIssued: number; totalExpired: number; totalRevoked: number; availableQuantity: number; expiryPostingPendingCount: number; totalConsumed: number; totalForfeited: number }>>(Prisma.sql`${creditStateSql(org, asOf, student.id)}
        SELECT COALESCE(sum(issued),0)::int AS "totalIssued",
          COALESCE(sum(CASE WHEN status='EXPIRED' THEN issued-revoked ELSE 0 END),0)::int AS "totalExpired",
          COALESCE(sum(revoked),0)::int AS "totalRevoked", (COALESCE(sum(available),0)-make_up_outstanding_debt(${org}::uuid,${student.id}::uuid,${asOf}::timestamptz))::int AS "availableQuantity",
          make_up_outstanding_debt(${org}::uuid,${student.id}::uuid,${asOf}::timestamptz)::int AS "outstandingDebt",
          COALESCE(sum(account_debits),0)::int AS "totalAccountDebits", COALESCE(sum(debt_offset),0)::int AS "totalDebtOffsets",
          count(*) FILTER (WHERE pending)::int AS "expiryPostingPendingCount", COALESCE(sum(consumed-restored-forfeited),0)::int AS "totalConsumed", COALESCE(sum(forfeited),0)::int AS "totalForfeited" FROM credit_state`);
      return { studentId: student.id, organizationId: org, asOf, ...totals };
    });
  }

  list(query: CreditListDto) {
    return this.run(false, async (tx, org) => {
      const asOf = await this.clock(tx);
      const where = { organizationId: org, ...(query.studentId ? { studentId: query.studentId } : {}) };
      const totalRecords = await tx.makeUpCredit.count({ where });
      const totalPages = Math.ceil(totalRecords / query.pageSize);
      const page = Math.min(query.page, Math.max(1, totalPages));
      const data = await tx.$queryRaw<CreditHistoryEntry[]>(Prisma.sql`${creditStateSql(org, asOf, query.studentId)}
        SELECT c.id, c.organization_id AS "organizationId", c.student_id AS "studentId",
          c.absence_request_id AS "absenceRequestId", c.class_group_id AS "classGroupId",
          c.issued_at AS "issuedAt", c.expires_at AS "expiresAt", s.status,
          s.available AS "availableQuantity", s.pending AS "expiryPostingPending"
        FROM make_up_credits c JOIN credit_state s ON s.id=c.id
        ORDER BY c.issued_at ${query.sortOrder === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`}, c.id ASC
        LIMIT ${query.pageSize} OFFSET ${(page - 1) * query.pageSize}`);
      return { data, pagination: { page, pageSize: query.pageSize, totalRecords, totalPages }, asOf };
    });
  }

  detail(id: string) {
    return this.run(false, async (tx, org) => {
      const credit = await tx.makeUpCredit.findFirst({ where: { id, organizationId: org }, include: {
        transactions: { orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] },
        policyVersion: true, classGroupPolicyVersion: true, absenceRequest: true, groupPolicyAbsenceRequest: true, qualifyingAttendanceRecord: true, legacyApproval: true
      } });
      if (!credit) throw new NotFoundException('Credit not found');
      const asOf = await this.clock(tx);
      const [state] = await tx.$queryRaw<CreditLifecycleState[]>(Prisma.sql`${creditStateSql(org, asOf, credit.studentId)}
        SELECT status, available AS "availableQuantity", pending AS "expiryPostingPending" FROM credit_state WHERE id=${credit.id}::uuid`);
      return { ...credit, absenceRequest:credit.absenceRequest??credit.groupPolicyAbsenceRequest, resolvedPolicy:await recordedPolicy(tx,credit), ...state, asOf };
    });
  }

  expire(id: string, dto: IssueCreditDto) { return this.terminal(id, dto, 'EXPIRE'); }
  revoke(id: string, dto: RevokeCreditDto) { return this.terminal(id, dto, 'REVOKE', dto.reason); }

  private terminal(id: string, dto: IssueCreditDto, operation: TerminalCreditOperation, reason?: string) {
    return this.run(true, async (tx, org) => {
      const initial = await tx.makeUpCredit.findFirst({ where: { id, organizationId: org } });
      if (!initial) throw new NotFoundException('Credit not found');
      // Same protocol as issuance: organization -> student -> credit. All eligibility reads
      // below occur after these locks; the INSERT trigger owns the final command timestamp.
      await tx.$queryRaw`SELECT id FROM students WHERE id=${initial.studentId}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM make_up_credits WHERE id=${initial.id}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
      const credit = await tx.makeUpCredit.findFirstOrThrow({ where: { id: initial.id, organizationId: org }, include: { transactions: true } });
      const fingerprint = terminalFingerprint(operation, org, credit.id, credit.studentId, reason);
      const old = await tx.creditTransaction.findUnique({ where: { organizationId_idempotencyKey: { organizationId: org, idempotencyKey: dto.idempotencyKey } } });
      if (old) {
        if (old.transactionType !== operation || old.creditId !== credit.id || old.commandFingerprint !== fingerprint) throw conflict('IDEMPOTENCY_KEY_REUSED', 'This idempotency key belongs to a different credit command.');
        const { transactions: _transactions, ...grant } = credit; void _transactions;
        return { credit: grant, transaction: old, duplicate: true };
      }
      const asOf = await this.clock(tx);
      const [boundary] = await tx.$queryRaw<Array<{ expired: boolean; beforeIssue: boolean }>>`SELECT ${asOf}::timestamptz>=expires_at expired, ${asOf}::timestamptz<issued_at AS "beforeIssue" FROM make_up_credits WHERE id=${credit.id}::uuid AND organization_id=${org}::uuid`;
      if (operation === 'REVOKE' && boundary.expired) throw conflict('CREDIT_EXPIRED', 'Expired credit cannot be revoked.');
      if (operation === 'EXPIRE' && !boundary.expired) throw conflict('CREDIT_NOT_EXPIRED', 'Credit cannot be expired before its expiration instant.');
      if (boundary.beforeIssue) throw conflict('CREDIT_CLOCK_CONFLICT', 'The database command time precedes credit issuance.');
      const outstanding = credit.transactions.reduce((n,t) => n + (String(t.transactionType) === 'CONSUME' ? t.quantity : ['RESTORE','FORFEIT'].includes(String(t.transactionType)) ? -t.quantity : 0), 0);
      if (outstanding > 0) throw conflict('CREDIT_CONSUMED', 'This credit funds a confirmed booking and cannot be expired or revoked.');
      const terminal = credit.transactions.find(t => ['EXPIRE','REVOKE','FORFEIT'].includes(String(t.transactionType)));
      if (terminal) throw conflict(terminal.transactionType === 'EXPIRE' ? 'CREDIT_ALREADY_EXPIRED' : String(terminal.transactionType) === 'FORFEIT' ? 'CREDIT_FORFEITED' : 'CREDIT_ALREADY_REVOKED', 'This credit already has a terminal ledger entry.');
      const quantity = credit.transactions.reduce((balance, t) => balance + (['ISSUE','RESTORE'].includes(String(t.transactionType)) ? t.quantity : ['FORFEIT','ACCOUNT_DEBIT'].includes(String(t.transactionType)) ? 0 : -t.quantity), 0);
      if (quantity <= 0) throw conflict('CREDIT_NOT_AVAILABLE', 'No unused credit quantity remains.');
      let transaction;
      try {
        transaction = await tx.creditTransaction.create({ data: { organizationId: org, studentId: credit.studentId, creditId: credit.id,
          transactionType: operation, quantity, reason: reason ?? null, idempotencyKey: dto.idempotencyKey,
          commandFingerprint: fingerprint, createdByActorId: null } });
      } catch (error) {
        // Time may cross expiry between the service precheck and the trigger. PostgreSQL
        // remains authoritative, and the failed INSERT rolls the entire command back.
        if (operation === 'REVOKE' && error instanceof Error && error.message.includes('Expired credit cannot be revoked')) throw conflict('CREDIT_EXPIRED', 'Expired credit cannot be revoked.');
        throw error;
      }
      await tx.$executeRawUnsafe('SET CONSTRAINTS credit_grant_requires_issue, credit_ledger_consistent IMMEDIATE');
      const { transactions: _transactions, ...grant } = credit; void _transactions;
      return { credit: grant, transaction, duplicate: false };
    });
  }

  listPolicies(query: PolicyPageDto) {
    return this.run(false, async (tx, org) => {
      const where = { organizationId: org }; const totalRecords = await tx.organizationMakeUpPolicyVersion.count({ where });
      const totalPages = Math.ceil(totalRecords / query.pageSize); const page = Math.min(query.page, Math.max(1, totalPages));
      const items = await tx.organizationMakeUpPolicyVersion.findMany({ where, include: { legacyCreditApproval: true }, orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }], skip: (page - 1) * query.pageSize, take: query.pageSize });
      return { items, pagination: { page, pageSize: query.pageSize, totalRecords, totalPages } };
    });
  }
  createPolicy(dto: CreateAbsencePolicyDto) {
    return this.run(true, async (tx, org) => {
      // Creating a future version must not require or implicitly create an effective policy.
      return this.policies.append(tx, org, { ...dto, creditsEnabled: dto.creditsEnabled ?? false, creditQuantity: 1, creditLifetimeDays: 30 });
    });
  }
  approveLegacy(id: string, dto: ApproveLegacyCreditPolicyDto) {
    return this.run(true, async (tx, org) => {
      const policy = await tx.organizationMakeUpPolicyVersion.findFirst({ where: { id, organizationId: org } });
      if (!policy) throw new NotFoundException('Policy version not found');
      if (policy.creditsEnabled !== null || policy.creditQuantity !== null || policy.creditLifetimeDays !== null) throw conflict('POLICY_NOT_LEGACY', 'Create a future policy version to change these credit rules.');
      const old = await tx.legacyCreditPolicyApproval.findFirst({ where: { policyVersionId: id, organizationId: org } });
      if (old) {
        if (old.reason !== dto.reason) throw conflict('LEGACY_APPROVAL_EXISTS', 'This policy already has an immutable approval with a different reason.');
        return { approval: old, duplicate: true };
      }
      const approval = await tx.legacyCreditPolicyApproval.create({ data: { organizationId: org, policyVersionId: id, creditQuantity: 1, creditLifetimeDays: 30, reason: dto.reason, createdByActorId: null } });
      return { approval, duplicate: false };
    });
  }
}
