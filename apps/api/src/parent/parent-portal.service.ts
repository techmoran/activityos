import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AbsenceRequestsService } from '../absences/absence-requests.service';
import type { RecordAbsenceDto } from '../absences/dto/absence.dto';
import { AttendanceReportingService } from '../attendance/attendance-reporting.service';
import { MakeUpBookingsService } from '../bookings/make-up-bookings.service';
import { OccurrenceResolverService } from '../class-groups/occurrence-resolver.service';
import { shiftDate } from '../class-groups/scheduling-safety.service';
import { getTodayInTimezone } from '../class-sessions/session-time';
import { lockOrganizationRow } from '../common/organization-row-lock';
import { policyClock, resolvePolicy } from '../credit-policies/policy-resolver';
import { ClerkIdentityService } from '../identity/clerk-identity.service';
import { requestIdentity } from '../identity/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { assertParentStudent } from './student-grant';

type Tx = Prisma.TransactionClient;
type Occurrence = {
  key: string; classGroupName: string; instructorName: string; section: string | null; location: string | null;
  startsAt: string; endsAt: string; timeZone: string; notice: Omit<RecordAbsenceDto, 'studentId' | 'reason'>;
};

@Injectable()
export class ParentPortalService {
  constructor(private readonly db: PrismaService, private readonly reports: AttendanceReportingService,
    private readonly bookings: MakeUpBookingsService, private readonly absences: AbsenceRequestsService,
    private readonly resolver: OccurrenceResolverService, private readonly clerk: ClerkIdentityService) {}

  async scoped<T>(studentId: string, work: (organizationId: string) => Promise<T>) {
    const identity = requestIdentity.getStore()!;
    const grant = await this.db.guardianStudentGrant.findFirst({
      where: { accountId: identity.accountId!, relationship: { studentId, loginEnabled: true } },
      select: { organizationId: true }
    });
    if (!grant) throw new NotFoundException('Student is unavailable.');
    return requestIdentity.run({ ...identity, organizationId: grant.organizationId, parentStudentId: studentId }, () => work(grant.organizationId));
  }

  private async transaction<T>(org: string, student: string, work: (tx: Tx) => Promise<T>, write = false) {
    return this.db.$transaction(async tx => {
      if (write) await lockOrganizationRow(tx, org);
      await assertParentStudent(tx, org, student);
      return work(tx);
    }, { isolationLevel: write ? 'ReadCommitted' : 'RepeatableRead', timeout: 20000 });
  }

  private async organization(tx: Tx, id: string) {
    return tx.organization.findUniqueOrThrow({ where: { id }, select: {
      id: true, name: true, timezone: true, businessEmail: true, businessPhone: true,
      guardianPolicyUrl: true, guardianPolicyVersion: true, makeUpEligibilityCriteria: true
    } });
  }

  private async schedule(tx: Tx, org: string, student: string, zone: string): Promise<Occurrence[]> {
    const now = new Date(), today = getTodayInTimezone(zone), horizon = shiftDate(today, 29);
    const rows = await tx.$queryRaw<Array<Omit<Occurrence, 'notice' | 'startsAt' | 'endsAt'> & { sessionId: string; startsAt: Date; endsAt: Date }>>`
      SELECT s.id AS "sessionId", CASE WHEN s.recurring_schedule_id IS NOT NULL AND s.source_occurrence_date IS NOT NULL
        THEN s.recurring_schedule_id::text || ':' || s.source_occurrence_date::text ELSE s.id::text END AS key,
        g.name AS "classGroupName", i.first_name || ' ' || i.last_name AS "instructorName", sec.name AS section,
        s.location, s.starts_at AS "startsAt", s.ends_at AS "endsAt", s.time_zone AS "timeZone"
      FROM class_sessions s JOIN class_groups g ON g.id=s.class_group_id AND g.organization_id=s.organization_id
      JOIN instructors i ON i.id=s.instructor_id AND i.organization_id=s.organization_id
      LEFT JOIN attendance_sections sec ON sec.id=s.attendance_section_id AND sec.organization_id=s.organization_id
      WHERE s.organization_id=${org}::uuid AND s.status='SCHEDULED' AND s.starts_at>${now} AND s.session_date<=${horizon}::date
        AND is_regular_participant(s.organization_id,${student}::uuid,s.class_group_id,s.attendance_section_id,s.starts_at)
      ORDER BY s.starts_at,s.id
    `;
    const enrollments = await tx.enrollment.findMany({ where: {
      organizationId: org, studentId: student, OR: [{ endedAt: null }, { endedAt: { gt: now } }]
    }, select: { classGroupId: true }, distinct: ['classGroupId'] });
    if (!enrollments.length) return rows.map(({ sessionId, ...row }) => ({ ...row, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), notice: { sessionId } }));
    const projections = (await this.resolver.resolveOccurrencesWithinTransaction(tx, org,
      enrollments.map(item => item.classGroupId), today, horizon)).flatMap(item => item.resolvedOccurrences)
      .filter(item => new Date(item.startsAt) > now);
    const possible = projections.map(item => ({
      schedule_id: item.scheduleId, date: item.localDate, group_id: item.classGroupId,
      section_id: item.attendanceSectionId ?? null, starts_at: item.startsAt
    }));
    const allowed = possible.length ? await tx.$queryRaw<Array<{ key: string; section: string | null }>>`
      SELECT p.schedule_id::text||':'||p.date::text AS key, sec.name AS section
      FROM jsonb_to_recordset(${JSON.stringify(possible)}::jsonb)
        AS p(schedule_id uuid,date date,group_id uuid,section_id uuid,starts_at timestamptz)
      LEFT JOIN attendance_sections sec ON sec.id=p.section_id AND sec.organization_id=${org}::uuid
      WHERE is_regular_participant(${org}::uuid,${student}::uuid,p.group_id,p.section_id,p.starts_at)
        AND NOT EXISTS (SELECT 1 FROM class_sessions s WHERE s.organization_id=${org}::uuid
          AND s.recurring_schedule_id=p.schedule_id AND coalesce(s.source_occurrence_date,s.session_date)=p.date)
    ` : [];
    const keys = new Map(allowed.map(item => [item.key, item.section]));
    return [...rows.map(({ sessionId, ...row }) => ({ ...row, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), notice: { sessionId } })), ...projections.flatMap(item => {
      const key = item.scheduleId + ':' + item.localDate;
      return keys.has(key) ? [{
        key, classGroupName: item.classGroupName, instructorName: item.instructorName, section: keys.get(key) ?? null,
        location: null, startsAt: item.startsAt, endsAt: item.endsAt, timeZone: item.timezone,
        notice: { classGroupId: item.classGroupId, scheduleId: item.scheduleId, sourceOccurrenceDate: item.localDate,
          expectedScheduleVersionId: item.scheduleVersionId, expectedTimezoneVersionId: item.timezoneVersionId,
          expectedInstructorAssignmentId: item.instructorAssignmentId ?? undefined }
      }] : [];
    })].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }

  dashboard(org: string, student: string) {
    return this.transaction(org, student, async tx => {
      const organization = await this.organization(tx, org);
      const sessions = await this.schedule(tx, org, student, organization.timezone);
      const responses = await tx.parentParticipation.findMany({
        where: { organizationId: org, studentId: student, occurrenceKey: { in: sessions.map(item => item.key) } },
        select: { occurrenceKey: true, attending: true }
      });
      const reported = await tx.absenceRequest.findMany({
        where: { organizationId: org, studentId: student, startsAt: { gt: new Date() }, state: { notIn: ['WITHDRAWN', 'REJECTED'] } },
        select: { recurringScheduleId: true, sourceOccurrenceDate: true, resolvedSessionId: true }
      });
      const reports = new Set(reported.flatMap(row => [
        row.resolvedSessionId, row.recurringScheduleId && row.sourceOccurrenceDate
          ? row.recurringScheduleId + ':' + row.sourceOccurrenceDate.toISOString().slice(0, 10) : null
      ]));
      const response = new Map(responses.map(item => [item.occurrenceKey, item.attending]));
      return { organization: { id: org, name: organization.name, timezone: organization.timezone },
        sessions: sessions.map(({ notice, ...item }) => ({ ...item, attending: response.get(item.key) ?? null,
          absenceReported: reports.has(item.key) || Boolean(notice.sessionId && reports.has(notice.sessionId)) })) };
    });
  }

  async respond(org: string, student: string, key: string, attending: boolean) {
    return this.transaction(org, student, async tx => {
      const organization = await this.organization(tx, org);
      if (!(await this.schedule(tx, org, student, organization.timezone)).some(item => item.key === key)) {
        throw new NotFoundException('Upcoming class not found.');
      }
      const accountId = requestIdentity.getStore()!.accountId!;
      const identity = { organizationId: org, studentId: student, occurrenceKey: key };
      // The response is shared per student and occurrence. All eligible contacts can see the latest response.
      await tx.parentParticipation.deleteMany({ where: identity });
      await tx.parentParticipation.create({ data: { ...identity, attending, accountId } });
      return { attending };
    }, true);
  }

  async reportAbsence(org: string, student: string, key: string, reason: string, idempotencyKey?: string) {
    const occurrence = await this.transaction(org, student, async tx => {
      const organization = await this.organization(tx, org);
      const match = (await this.schedule(tx, org, student, organization.timezone)).find(item => item.key === key);
      if (!match) throw new NotFoundException('Upcoming class not found.');
      return match;
    });
    const result = await this.absences.create({ ...occurrence.notice, studentId: student, reason, idempotencyKey: idempotencyKey ?? randomUUID() }) as {
      request: { id: string; eligibility: string; resolvedPolicy?: { creditsEnabled: boolean }; entitlement?: { availableQuantity: number } | null;
        noticeEvaluation?: { minimumNoticeHours?: number; noticeResult?: string } };
    };
    return { id: result.request.id, eligibility: result.request.eligibility,
      creditsEnabled: result.request.resolvedPolicy?.creditsEnabled ?? false,
      availableQuantity: result.request.entitlement?.availableQuantity ?? 0,
      notice: result.request.noticeEvaluation?.noticeResult,
      minimumNoticeHours: result.request.noticeEvaluation?.minimumNoticeHours };
  }

  async attendance(org: string, student: string, from?: string, to?: string, page = 1) {
    const organization = await this.transaction(org, student, tx => this.organization(tx, org));
    const today = getTodayInTimezone(organization.timezone);
    const history = await this.reports.student(student, {
      fromDate: from ?? shiftDate(today, -29), toDate: to ?? today, page, pageSize: 25
    }, true);
    const { presentCount, lateCount, absentCount, excusedCount } = history.summary;
    return { range: history.range, pagination: history.pagination, summary: { presentCount, lateCount, absentCount, excusedCount },
      entries: history.entries.map(({ recordId, classGroupName, instructorName, startsAt, timeZone, attendanceStatus }) =>
        ({ recordId, classGroupName, instructorName, startsAt, timeZone, attendanceStatus })) };

  }

  async makeups(org: string, student: string, page = 1, upcomingOnly = false) {
    const notices = await this.transaction(org, student, tx => tx.$queryRaw<Array<{
      id: string; classGroupName: string; startsAt: Date; timeZone: string; eligibility: string;
      state: string; creditId: string | null; expiresAt: Date | null; availableQuantity: number; creditsEnabled: boolean;
      notice: string | null;
    }>>`
      SELECT a.id,g.name AS "classGroupName",a.starts_at AS "startsAt",a.time_zone AS "timeZone",
        a.eligibility::text,a.state::text,c.id AS "creditId",c.expires_at AS "expiresAt",
        coalesce(make_up_credit_available_quantity(c.id,c.organization_id,credit_command_now()),0)::int AS "availableQuantity",
        coalesce(p.credits_enabled,gp.credits_enabled,false) AS "creditsEnabled",a.notice_evaluation->>'noticeResult' AS notice
      FROM absence_requests a JOIN class_groups g ON g.id=a.class_group_id AND g.organization_id=a.organization_id
      LEFT JOIN make_up_credits c ON c.absence_request_id=a.id AND c.organization_id=a.organization_id AND c.student_id=a.student_id
      LEFT JOIN organization_make_up_policy_versions p ON p.id=a.policy_version_id AND p.organization_id=a.organization_id
      LEFT JOIN class_group_make_up_policy_versions gp ON gp.id=a.class_group_policy_version_id AND gp.organization_id=a.organization_id
      WHERE a.organization_id=${org}::uuid AND a.student_id=${student}::uuid
      ORDER BY CASE WHEN make_up_credit_available_quantity(c.id,c.organization_id,credit_command_now())>0 THEN 0 ELSE 1 END,
        a.starts_at DESC,a.id LIMIT 26 OFFSET ${(page - 1) * 25}
    `);
    const bookings = await this.bookings.list({ studentId: student, page, pageSize: 25, sortOrder: 'desc' }, upcomingOnly);
    const { availableQuantity, marks } = await this.transaction(org, student, async tx => {
      const [count] = await tx.$queryRaw<Array<{ quantity: number }>>`
        SELECT coalesce(sum(make_up_credit_available_quantity(id,organization_id,credit_command_now())),0)::int quantity
        FROM make_up_credits WHERE organization_id=${org}::uuid AND student_id=${student}::uuid
      `;
      const ids = bookings.data.map(row => row.id);
      const marks = ids.length ? await tx.$queryRaw<Array<{ id: string; status: string | null }>>(Prisma.sql`
        SELECT b.id, coalesce(m.status, r.status)::text status FROM make_up_bookings b
        JOIN class_sessions s ON s.id=make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id)
          AND s.organization_id=b.organization_id
        JOIN attendance_sheets sh ON sh.class_session_id=s.id AND sh.organization_id=s.organization_id AND sh.status='SUBMITTED'
        LEFT JOIN make_up_attendance_records m ON m.booking_id=b.id AND m.attendance_sheet_id=sh.id AND m.student_id=b.student_id AND m.active
        LEFT JOIN attendance_records r ON r.attendance_sheet_id=sh.id AND r.student_id=b.student_id AND r.enrollment_id=b.regular_enrollment_id
        WHERE b.organization_id=${org}::uuid AND b.student_id=${student}::uuid AND b.status='CONFIRMED'
          AND s.status<>'CANCELLED' AND s.ends_at<=clock_timestamp() AND b.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
      `) : [];
      return { availableQuantity: count.quantity, marks: new Map(marks.map(row => [row.id, row.status])) };
    });
    return { notices: notices.slice(0, 25), hasMoreNotices: notices.length > 25, availableQuantity,
      bookings: bookings.data.map(item => ({ ...item, replacementAttendance: marks.get(item.id) ?? null })), bookingPagination: bookings.pagination };

  }

  async account(org: string, student: string) {
    const principal = requestIdentity.getStore()!.principal!;
    const accountId = requestIdentity.getStore()!.accountId!;
    const verifiedEmail = await this.clerk.verifiedEmail(principal.subject);
    return this.transaction(org, student, async tx => {
      const grant = await tx.guardianStudentGrant.findFirstOrThrow({
        where: { accountId, organizationId: org, relationship: { studentId: student, loginEnabled: true } },
        orderBy: { grantedAt: 'asc' }, select: { relationship: { select: { guardian: { select: { firstName: true, lastName: true, phone: true } } } } }
      });
      return { ...grant.relationship.guardian, verifiedEmail };
    });
  }

  updateContact(org: string, student: string, details: { firstName: string; lastName: string; phone?: string | null }) {
    const accountId = requestIdentity.getStore()!.accountId!;
    return this.transaction(org, student, async tx => {
      const grants = await tx.guardianStudentGrant.findMany({
        where: { accountId, organizationId: org, relationship: { loginEnabled: true } },
        select: { relationship: { select: { guardianId: true } } }
      });
      await tx.guardian.updateMany({ where: { organizationId: org, id: { in: grants.map(item => item.relationship.guardianId) } }, data: details });
      return { saved: true };
    }, true);
  }

  preferences(org: string, student: string, input?: { emailReminders: boolean; bookingNotifications: boolean; scheduleChanges?: boolean }) {
    const accountId = requestIdentity.getStore()!.accountId!;
    const select = { emailReminders: true, bookingNotifications: true, scheduleChanges:true } as const;
    return this.transaction(org, student, async tx => {
      if (!input) return await tx.parentPreferences.findUnique({ where: { accountId }, select }) ??
        { emailReminders: false, bookingNotifications: false, scheduleChanges:false };
      return tx.parentPreferences.upsert({ where: { accountId }, create: { accountId, ...input }, update: input, select });
    }, Boolean(input));
  }

  policies(org: string, student: string) {
    return this.transaction(org, student, async tx => {
      const asOf = await policyClock(tx);
      const organization = await this.organization(tx, org);
      const enrollments = await tx.enrollment.findMany({
        where: { organizationId: org, studentId: student, status: 'ACTIVE' }, select: { classGroup: { select: { id: true, name: true } } }
      });
      const policies = await Promise.all(enrollments.map(async ({ classGroup }) => {
        const { resolvedPolicy: policy } = await resolvePolicy(tx, org, classGroup.id, asOf);
        const [rules] = policy ? await tx.$queryRaw<Array<{
          enabled: boolean; advanceAllowed: boolean; sameInstructor: boolean; levelMode: string; cancellationNoticeHours: number; expiryDays: number;
        }>>`
          SELECT enabled,advance_allowed AS "advanceAllowed",same_instructor AS "sameInstructor",level_mode AS "levelMode",
            cancellation_notice_hours AS "cancellationNoticeHours", expiry_days AS "expiryDays" FROM make_up_policy_rules
          WHERE organization_id=${org}::uuid AND (policy_version_id=${policy.id}::uuid OR class_group_policy_version_id=${policy.id}::uuid)
        ` : [];
        return { classGroup: classGroup.name, policy, rules: rules ?? null };
      }));
      const acknowledgments = await tx.guardianInvitation.findMany({
        where: { organizationId: org, acceptedById: requestIdentity.getStore()!.accountId!,
          acceptedAt: { not: null }, guardian: { links: { some: { studentId: student, loginEnabled: true,
            grant: { accountId: requestIdentity.getStore()!.accountId! } } } } },
        select: { acceptedAt: true, acknowledgment: true }, orderBy: { acceptedAt: 'desc' }, take: 25
      });
      return { policies, eligibilityCriteria: organization.makeUpEligibilityCriteria,
        parentPolicy: organization.guardianPolicyUrl && organization.guardianPolicyVersion
          ? { url: organization.guardianPolicyUrl, version: organization.guardianPolicyVersion } : null,
        acknowledgments: acknowledgments.map(item => {
          const data = item.acknowledgment as { terms?: { version: string }; privacy?: { version: string }; organizationPolicy?: { version: string } } | null;
          return { acceptedAt: item.acceptedAt, termsVersion: data?.terms?.version, privacyVersion: data?.privacy?.version,
            organizationPolicyVersion: data?.organizationPolicy?.version };
        }) };
    });
  }

  contact(org: string, student: string) {
    return this.transaction(org, student, async tx => {
      const organization = await this.organization(tx, org);
      const enrollments = await tx.enrollment.findMany({ where: { organizationId: org, studentId: student, status: 'ACTIVE' },
        select: { classGroup: { select: { instructor: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true } } } } } });
      const instructors = new Map(enrollments.filter(item => item.classGroup.instructor.status === 'ACTIVE')
        .map(item => [item.classGroup.instructor.id, item.classGroup.instructor]));
      return { name: organization.name, email: organization.businessEmail, phone: organization.businessPhone, instructors: [...instructors.values()] };
    });
  }
}
