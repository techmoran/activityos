import type { PolicyRule } from './policy-api';
import { ApiError, type PaginationMetadata } from './management-api';
export type CreditBalance = { studentId: string; organizationId: string; asOf: string; totalIssued: number; totalExpired: number; totalRevoked: number; availableQuantity: number; expiryPostingPendingCount: number; totalConsumed?: number; totalForfeited?: number;outstandingDebt?:number;totalAccountDebits?:number;totalDebtOffsets?:number };
export type CreditEntry = { id: string; studentId: string; absenceRequestId: string; classGroupId: string; issuedAt: string; expiresAt: string; status: 'AVAILABLE' | 'EXPIRED' | 'REVOKED' | 'NOT_YET_AVAILABLE' | 'CONSUMED' | 'FORFEITED' | 'INVALIDATED' | 'ON_HOLD' | 'OFFSET'; availableQuantity: number; expiryPostingPending: boolean };
export type CreditLedgerEntry = { id: string; transactionType: 'ISSUE' | 'EXPIRE' | 'REVOKE' | 'CONSUME' | 'RESTORE' | 'FORFEIT' | 'ACCOUNT_DEBIT' | 'DEBT_OFFSET'; accountBookingId?:string|null;refundEventId?:string|null;settlesDebitId?:string|null;quantity: number; occurredAt: string; reason: string | null };
export type CreditDetail = CreditEntry & { asOf: string; qualifyingSessionId: string|null; qualifyingAttendanceRecordId: string|null; enrollmentId: string; policyVersion: PolicyRule | null; classGroupPolicyVersion?: PolicyRule | null; resolvedPolicy?: PolicyRule | null; transactions: CreditLedgerEntry[]; issuanceEvidence: { attendanceStatus?: string; sheetRevision?: number; quantity?: number; lifetimeHours?: number; noticeOverride?: boolean; startsAt?: string; endsAt?: string } };
export type CreditHistory = { data: CreditEntry[]; pagination: PaginationMetadata };
export type CreditStudent = { id: string; firstName: string; lastName: string };
export const CREDIT_CHANGE = 'activityos:credit-change';
export const creditChanged = () => window.dispatchEvent(new Event(CREDIT_CHANGE));
export const creditDate = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export function creditError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Credit management is unavailable until the approved database migration is deployed. Existing student and absence records are unaffected.';
    if (error.status === 403) return 'This environment does not authorize credit administration. No changes were made.';
    if (error.status === 404) return 'This credit or student could not be found in your organization.';
    if (error.status && error.status >= 500) return 'Credit management could not complete the request. Retry the same action safely.';
    return error.fields ? Object.values(error.fields).filter(Boolean).join(' ') || error.message : error.message;
  }
  return 'Could not reach credit management. Retry the same action safely.';
}
