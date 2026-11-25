import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

export type TerminalCreditOperation = 'EXPIRE' | 'REVOKE';
export type CreditLifecycleStatus = 'AVAILABLE' | 'EXPIRED' | 'REVOKED' | 'NOT_YET_AVAILABLE' | 'CONSUMED' | 'FORFEITED' | 'INVALIDATED' | 'ON_HOLD' | 'OFFSET';
export interface CreditLifecycleState {
  status: CreditLifecycleStatus;
  availableQuantity: number;
  expiryPostingPending: boolean;
}
export interface CreditHistoryEntry extends CreditLifecycleState {
  id: string;
  organizationId: string;
  studentId: string;
  absenceRequestId: string;
  classGroupId: string;
  issuedAt: Date;
  expiresAt: Date;
}
export const terminalFingerprint = (operation: TerminalCreditOperation, organizationId: string, creditId: string, studentId: string, reason?: string) =>
  createHash('sha256').update(JSON.stringify({ operation, organizationId, creditId, studentId, reason: reason ?? null })).digest('hex');

// Keep microsecond timestamp precision in PostgreSQL, including the exact expiry boundary.
// This CTE is shared by balance, list and detail; no GET posts lifecycle transactions.
export function creditStateSql(organizationId: string, asOf: string, studentId?: string) {
  return Prisma.sql`WITH ledger AS (
    SELECT c.id, c.issued_at, c.expires_at,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='ISSUE'),0)::int issued,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='EXPIRE'),0)::int expired,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='REVOKE'),0)::int revoked,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='RESTORE'),0)::int restored,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='CONSUME'),0)::int consumed,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='FORFEIT'),0)::int forfeited,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='DEBT_OFFSET'),0)::int debt_offset,
      COALESCE(sum(t.quantity) FILTER (WHERE t.transaction_type::text='ACCOUNT_DEBIT'),0)::int account_debits
    FROM make_up_credits c LEFT JOIN credit_transactions t
      ON t.credit_id=c.id AND t.organization_id=c.organization_id AND t.occurred_at<=${asOf}::timestamptz
    WHERE c.organization_id=${organizationId}::uuid ${studentId ? Prisma.sql`AND c.student_id=${studentId}::uuid` : Prisma.empty}
    GROUP BY c.id
  ), credit_state AS (
    SELECT *, CASE WHEN debt_offset>0 THEN 'OFFSET' WHEN forfeited>0 THEN 'FORFEITED' WHEN consumed-restored-forfeited>0 THEN 'CONSUMED' WHEN revoked>0 THEN 'REVOKED' WHEN expired>0 OR ${asOf}::timestamptz>=expires_at THEN 'EXPIRED'
      WHEN ${asOf}::timestamptz<issued_at THEN 'NOT_YET_AVAILABLE' WHEN EXISTS(SELECT FROM credit_source_state st WHERE st.credit_id=ledger.id AND st.state='INVALIDATED') THEN 'INVALIDATED' WHEN EXISTS(SELECT FROM credit_source_state st WHERE st.credit_id=ledger.id AND st.state='HOLD') THEN 'ON_HOLD' ELSE 'AVAILABLE' END AS status,
      CASE WHEN NOT EXISTS(SELECT FROM credit_source_state st WHERE st.credit_id=ledger.id AND st.state IN ('HOLD','INVALIDATED')) AND ${asOf}::timestamptz>=issued_at AND ${asOf}::timestamptz<expires_at THEN issued+restored-consumed-expired-revoked-debt_offset ELSE 0 END AS available,
      (${asOf}::timestamptz>=expires_at AND expired=0 AND revoked=0 AND issued+restored-consumed-debt_offset>0) AS pending
    FROM ledger
  )`;
}
