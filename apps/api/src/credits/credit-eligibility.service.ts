import { recordedPolicy } from '../credit-policies/policy-resolver';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AbsenceRequest, AttendanceRecord, Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;
export type CreditBlocker = { code: string; message: string };
export const creditBlocker = (code: string, message: string): CreditBlocker => ({ code, message });

@Injectable()
export class CreditEligibilityService {
  /** Pure database reads; no lockful occurrence/materialization service is invoked. */
  async source(tx: Tx, organizationId: string, a: AbsenceRequest) {
    let root = a.sourceKind === 'SESSION'
      ? await tx.classSession.findFirst({ where: { id: a.rootSessionId ?? '', organizationId, classGroupId: a.classGroupId }, omit: { sourceOccurrenceDate: false } })
      : await tx.classSession.findFirst({ where: { organizationId, classGroupId: a.classGroupId, recurringScheduleId: a.recurringScheduleId, sourceOccurrenceDate: a.sourceOccurrenceDate }, omit: { sourceOccurrenceDate: false } });
    if (!root && a.sourceKind === 'RECURRING') {
      const unknown = await tx.classSession.findFirst({ where: { organizationId, classGroupId: a.classGroupId, recurringScheduleId: a.recurringScheduleId, sourceOccurrenceDate: null, sessionDate: a.sourceOccurrenceDate! }, select: { id: true } });
      if (unknown) return { session: null, ids: [] as string[], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'A saved legacy occurrence has unverified identity and requires review.') };
    }
    if (!root) return { session: null, ids: [] as string[], blocker: creditBlocker('SOURCE_NOT_MATERIALIZED', 'Save this occurrence and complete its attendance before issuing a credit.') };
    const visited = new Set<string>();
    while (root.rescheduledFromSessionId) {
      if (visited.has(root.id) || visited.size >= 32) return { session: null, ids: [], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'The source reschedule chain needs review.') };
      visited.add(root.id);
      root = await tx.classSession.findFirst({ where: { id: root.rescheduledFromSessionId, organizationId, classGroupId: a.classGroupId }, omit: { sourceOccurrenceDate: false } });
      if (!root) return { session: null, ids: [], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'A source session is missing.') };
    }
    if (a.sourceKind === 'RECURRING' && (root.recurringScheduleId !== a.recurringScheduleId || !root.sourceOccurrenceDate || root.sourceOccurrenceDate.getTime() !== a.sourceOccurrenceDate?.getTime())) return { session: null, ids: [], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'The canonical recurring source cannot be verified.') };
    if (a.sourceKind === 'SESSION') {
      if (root.id !== a.rootSessionId || root.recurringScheduleId) return { session: null, ids: [], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'The one-time source identity does not match.') };
      if (root.origin !== 'MANUAL_ONE_TIME') {
        const events = await tx.classSessionHistory.findMany({ where: { organizationId, classSessionId: root.id, changeType: 'CREATED' }, take: 2 });
        const evidence = events.length === 1 ? events[0].newValues : null;
        if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence) || !('recurringScheduleId' in evidence) || evidence.recurringScheduleId !== null) return { session: null, ids: [], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'Legacy one-time provenance requires review.') };
      }
    }
    let session = root;
    visited.clear();
    for (;;) {
      if (visited.has(session.id) || visited.size >= 32) return { session: null, ids: [], blocker: creditBlocker('SOURCE_IDENTITY_INVALID', 'The replacement chain is ambiguous.') };
      visited.add(session.id);
      const next = await tx.classSession.findFirst({ where: { organizationId, classGroupId: a.classGroupId, rescheduledFromSessionId: session.id }, omit: { sourceOccurrenceDate: false } });
      if (!next) break;
      session = next;
    }
    return { session, ids: [...visited].sort(), blocker: null };
  }

  async evaluate(tx: Tx, organizationId: string, id: string) {
    const a = await tx.absenceRequest.findFirst({ where: { id, organizationId } });
    if (!a) throw new NotFoundException('Absence request not found');
    const [clock] = await tx.$queryRaw<Array<{ asOf: Date }>>`SELECT clock_timestamp() AS "asOf"`;
    const asOf = clock.asOf;
    const blockers: CreditBlocker[] = [];
    const add = (code: string, message: string) => blockers.push(creditBlocker(code, message));
    const [notice]=await tx.$queryRaw<Array<{notice:boolean}>>`SELECT EXISTS(SELECT FROM absence_eligibility_decisions WHERE absence_id=${a.id}::uuid AND organization_id=${organizationId}::uuid AND rules_id IS NOT NULL) notice`;
    if(notice.notice)add('NOTICE_BASED_POLICY','This notice uses immediate issuance rules; manual attendance-based issuance cannot replace its recorded decision.');
    const policy = await recordedPolicy(tx,a);
    const approval = policy?.scope === 'ORGANIZATION' && policy.creditsEnabled === null ? await tx.legacyCreditPolicyApproval.findFirst({ where: { policyVersionId: policy.id, organizationId } }) : null;
    const existingCredit = await tx.makeUpCredit.findFirst({ where: { organizationId, absenceRequestId: a.id } });
    if (a.state !== 'ACKNOWLEDGED') add('ABSENCE_NOT_ACKNOWLEDGED', 'Acknowledge this absence before issuing a credit.');
    if (!policy) add('CREDIT_RULES_UNCONFIRMED', 'The recorded policy could not be verified.');
    else if (policy.creditsEnabled === null && !approval) add('CREDIT_RULES_UNCONFIRMED', 'Explicit approval is required for this historical policy version.');
    else if (policy.creditsEnabled === false) add('CREDITS_DISABLED', 'The policy recorded for this absence does not enable credits.');
    else if (approval && approval.approvedAt > asOf) add('POLICY_APPROVAL_NOT_EFFECTIVE', 'The historical policy approval is not yet effective.');
    else if ((approval?.creditQuantity ?? policy.creditQuantity) !== 1 || (approval?.creditLifetimeDays ?? policy.creditLifetimeDays) !== 30) add('CREDIT_RULES_UNCONFIRMED', 'The recorded credit rules require review.');
    if (policy && (a.recordedAt < policy.effectiveFrom || policy.effectiveTo && a.recordedAt >= policy.effectiveTo)) add('POLICY_REFERENCE_INVALID', 'The recorded policy was not effective at the original notice timestamp.');
    if (policy && a.recordedAt.getTime() > a.startsAt.getTime() - policy.minimumNoticeHours * 3600000 && !(a.overrideNotice && a.reviewedAt && a.reviewReason?.trim())) add('NOTICE_NOT_ELIGIBLE', 'Late notice requires an explicit reasoned notice override.');
    if (existingCredit) add('CREDIT_ALREADY_ISSUED', 'A credit has already been issued for this absence, including if later expired or revoked.');
    const source = await this.source(tx, organizationId, a);
    let mark: AttendanceRecord | null = null;
    if (source.blocker) blockers.push(source.blocker);
    const session = source.session;
    if (session) {
      if (session.status === 'CANCELLED') add('SOURCE_CANCELLED', 'The current source session is cancelled.');
      if (session.endsAt > asOf) add('SOURCE_SESSION_NOT_ENDED', 'The source session has not ended.');
      if (session.startsAt.getTime() !== a.startsAt.getTime() || session.endsAt.getTime() !== a.endsAt.getTime()) add('SOURCE_CHANGED', 'The source times differ from the recorded absence. Review the preserved notice evidence.');
      const sheet = await tx.attendanceSheet.findFirst({ where: { organizationId, classSessionId: session.id } });
      if (!sheet || sheet.status !== 'SUBMITTED') add('ATTENDANCE_NOT_SUBMITTED', 'Submit attendance for the saved source session first.');
      mark = sheet ? await tx.attendanceRecord.findFirst({ where: { organizationId, attendanceSheetId: sheet.id, classSessionId: session.id, studentId: a.studentId } }) : null;
      if (!mark?.status || !policy?.eligibleAbsenceStatuses.includes(mark.status)) add('ATTENDANCE_NOT_QUALIFYING', 'Submitted attendance must show a policy-permitted ABSENT or EXCUSED mark.');
      if (mark && (mark.enrollmentId !== a.enrollmentId || mark.classGroupId !== a.classGroupId)) add('ENROLLMENT_MISMATCH', 'Attendance does not reference the exact enrollment recorded for this absence.');
      const periods = await tx.enrollment.findMany({ where: { organizationId, studentId: a.studentId, classGroupId: a.classGroupId, enrolledAt: { lte: session.startsAt }, OR: [{ endedAt: null }, { endedAt: { gt: session.startsAt } }] }, take: 2 });
      if (periods.length > 1) add('ENROLLMENT_AMBIGUOUS', 'Multiple enrollment periods cover the source session start.');
      else if (periods.length !== 1 || periods[0].id !== a.enrollmentId) add('ENROLLMENT_MISMATCH', 'The exact historical enrollment is not valid at the session start.');
    }
    return { absence: a, policy, approval, session, mark, response: { absenceRequestId: a.id, asOf, eligible: blockers.length === 0, blockers, sourceSessionId: session?.id ?? null, policy: policy ? { id: policy.id, scope: policy.scope, version: policy.version, creditsEnabled: policy.creditsEnabled, creditQuantity: approval?.creditQuantity ?? policy.creditQuantity, creditLifetimeDays: approval?.creditLifetimeDays ?? policy.creditLifetimeDays, legacyApprovalId: approval?.id ?? null } : null, existingCredit } };
  }
}
