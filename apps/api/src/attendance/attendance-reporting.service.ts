import { assertParentStudent } from '../parent/student-grant';
import { organizationScopeWhere } from '../common/demo-organization.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getCalendarDates } from '../class-sessions/session-time';
import { AttendanceReportPageDto, AttendanceReportQueryDto, AttendanceTrendQueryDto } from './dto/attendance-report-query.dto';

export const ATTENDANCE_METRIC_POLICY = 'ENDED_SUBMITTED_NONCANCELLED_V1';
export type ReportCounts = {
  sessionCount: number; submittedSessions: number; dueSessions: number; submittedDueSessions: number;
  cancelledSessions: number; cancelledSubmittedSessions: number; earlySubmittedSessions: number;
  presentCount: number; lateCount: number; absentCount: number; excusedCount: number; totalAttendanceRecords: number;
  malformedSubmittedSheets: number; unmarkedSubmittedRecords: number; invalidOfficialSheets: number;
};
export function attendanceReportMetrics(counts: ReportCounts) {
  const numerator = counts.presentCount + counts.lateCount, denominator = numerator + counts.absentCount;
  return { ...counts, sessionsRequiringAttendance: counts.dueSessions - counts.submittedDueSessions,
    attendance: { numerator, denominator, rate: denominator && !counts.invalidOfficialSheets ? numerator / denominator : null, valid: counts.invalidOfficialSheets === 0 },
    submissionCompletion: { numerator: counts.submittedDueSessions, denominator: counts.dueSessions, rate: counts.dueSessions ? counts.submittedDueSessions / counts.dueSessions : null },
    diagnostics: counts.malformedSubmittedSheets ? [{ code: 'SUBMITTED_UNMARKED_RECORDS', sheetCount: counts.malformedSubmittedSheets, unmarkedCount: counts.unmarkedSubmittedRecords, message: 'Submitted attendance contains unmarked records. Affected official rates are unavailable; null marks are not absences.' }] : []
  };
}
// Each row entering aggregateCounts represents exactly one persisted session, avoiding join multiplication.
const aggregateCounts = Prisma.sql`
 COUNT(*)::int AS "sessionCount",
 COUNT(*) FILTER (WHERE sheet_status='SUBMITTED')::int AS "submittedSessions",
 COUNT(*) FILTER (WHERE due)::int AS "dueSessions",
 COUNT(*) FILTER (WHERE official)::int AS "submittedDueSessions",
 COUNT(*) FILTER (WHERE status='CANCELLED')::int AS "cancelledSessions",
 COUNT(*) FILTER (WHERE status='CANCELLED' AND sheet_status='SUBMITTED')::int AS "cancelledSubmittedSessions",
 COUNT(*) FILTER (WHERE status<>'CANCELLED' AND sheet_status='SUBMITTED' AND NOT due)::int AS "earlySubmittedSessions",
 COALESCE(SUM(p) FILTER (WHERE official),0)::int AS "presentCount",
 COALESCE(SUM(l) FILTER (WHERE official),0)::int AS "lateCount",
 COALESCE(SUM(a) FILTER (WHERE official),0)::int AS "absentCount",
 COALESCE(SUM(e) FILTER (WHERE official),0)::int AS "excusedCount",
 COALESCE(SUM(roster_total) FILTER (WHERE official),0)::int AS "totalAttendanceRecords",
 COUNT(*) FILTER (WHERE sheet_status='SUBMITTED' AND unmarked_all>0)::int AS "malformedSubmittedSheets",
 COALESCE(SUM(unmarked_all) FILTER (WHERE sheet_status='SUBMITTED'),0)::int AS "unmarkedSubmittedRecords",
 COUNT(*) FILTER (WHERE official AND unmarked_all>0)::int AS "invalidOfficialSheets"`;

type Context = {
  selectedClassGroup?: { id: string; name: string } | null;
  organization: { id: string; name: string; timezone: string }; reportingTimezone: string;
  range: { fromDate: string; toDate: string; startsAt: string; endsBefore: string };
  asOf: string; metricPolicy: string;
};

@Injectable()
export class AttendanceReportingService {
  constructor(private readonly prisma: PrismaService) {}

  private async snapshot<T>(query: AttendanceReportQueryDto, read: (tx: Prisma.TransactionClient, context: Context) => Promise<T>): Promise<T> {
    const asOf = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const organization = await tx.organization.findUniqueOrThrow({ where: organizationScopeWhere(), select: { id: true, name: true, timezone: true } });
      try { getCalendarDates(query.fromDate, query.toDate, organization.timezone, 366); }
      catch (cause) { throw new BadRequestException({ message: (cause as Error).message, fields: { toDate: (cause as Error).message } }); }
      const [bounds] = await tx.$queryRaw<Array<{ start: Date; end: Date }>>`SELECT ${query.fromDate}::date::timestamp AT TIME ZONE ${organization.timezone} AS start, (${query.toDate}::date+1)::timestamp AT TIME ZONE ${organization.timezone} AS end`;
      const selectedClassGroup = query.classGroupId ? await tx.classGroup.findFirst({ where: { id: query.classGroupId, organizationId: organization.id }, select: { id: true, name: true } }) : null;
      return read(tx, { organization, selectedClassGroup, reportingTimezone: organization.timezone, range: { fromDate: query.fromDate, toDate: query.toDate, startsAt: bounds.start.toISOString(), endsBefore: bounds.end.toISOString() }, asOf: asOf.toISOString(), metricPolicy: ATTENDANCE_METRIC_POLICY });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
  }

  /** Shared parameterized SQL; no resolver, current enrollment or compatibility-mirror reads. */
  private cohort(context: Context, query: AttendanceReportQueryDto, studentId = query.studentId) {
    const org = context.organization.id;
    return Prisma.sql`WITH sessions AS (
      SELECT s.*, g.name AS group_name, i.first_name AS instructor_first_name,i.last_name AS instructor_last_name,
        sh.id AS sheet_id,sh.status AS sheet_status,sh.submitted_at,sh.revision,
        (s.status<>'CANCELLED' AND s.ends_at<=${new Date(context.asOf)}) AS due,
        (s.status<>'CANCELLED' AND s.ends_at<=${new Date(context.asOf)} AND sh.status='SUBMITTED') AS official
      FROM class_sessions s
      JOIN class_groups g ON g.id=s.class_group_id AND g.organization_id=s.organization_id
      JOIN instructors i ON i.id=s.instructor_id AND i.organization_id=s.organization_id
      LEFT JOIN attendance_sheets sh ON sh.class_session_id=s.id AND sh.organization_id=s.organization_id
      WHERE s.organization_id=${org}::uuid AND s.starts_at>=${new Date(context.range.startsAt)} AND s.starts_at<${new Date(context.range.endsBefore)}
        ${query.classGroupId ? Prisma.sql`AND s.class_group_id=${query.classGroupId}::uuid` : Prisma.empty}
        ${query.instructorId ? Prisma.sql`AND s.instructor_id=${query.instructorId}::uuid` : Prisma.empty}
        ${studentId ? Prisma.sql`AND EXISTS (SELECT 1 FROM attendance_records ar WHERE ar.organization_id=${org}::uuid AND ar.class_session_id=s.id AND ar.student_id=${studentId}::uuid)` : Prisma.empty}
    ), roster AS MATERIALIZED (
      SELECT r.attendance_sheet_id,
        COUNT(*) FILTER (WHERE ${studentId ? Prisma.sql`r.student_id=${studentId}::uuid` : Prisma.sql`TRUE`})::int AS roster_total,
        COUNT(*) FILTER (WHERE r.status IS NULL)::int AS unmarked_all,
        COUNT(*) FILTER (WHERE r.status='PRESENT' ${studentId ? Prisma.sql`AND r.student_id=${studentId}::uuid` : Prisma.empty})::int AS p,
        COUNT(*) FILTER (WHERE r.status='LATE' ${studentId ? Prisma.sql`AND r.student_id=${studentId}::uuid` : Prisma.empty})::int AS l,
        COUNT(*) FILTER (WHERE r.status='ABSENT' ${studentId ? Prisma.sql`AND r.student_id=${studentId}::uuid` : Prisma.empty})::int AS a,
        COUNT(*) FILTER (WHERE r.status='EXCUSED' ${studentId ? Prisma.sql`AND r.student_id=${studentId}::uuid` : Prisma.empty})::int AS e
      FROM attendance_records r JOIN sessions s ON s.sheet_id=r.attendance_sheet_id AND s.organization_id=r.organization_id
      WHERE r.organization_id=${org}::uuid GROUP BY r.attendance_sheet_id
    ), cohort AS (
      SELECT s.*,COALESCE(r.roster_total,0) roster_total,COALESCE(r.unmarked_all,0) unmarked_all,
        COALESCE(r.p,0) p,COALESCE(r.l,0) l,COALESCE(r.a,0) a,COALESCE(r.e,0) e
      FROM sessions s LEFT JOIN roster r ON r.attendance_sheet_id=s.sheet_id
    )`;
  }

  /** Separate scope: legacy official metrics above remain regular-enrollment-only. */
  private async makeUpMetrics(tx: Prisma.TransactionClient, context: Context, groupId?: string, studentId?: string, instructorId?: string) {
    const [schema] = await tx.$queryRaw<Array<{ ready: boolean }>>`SELECT to_regclass('public.make_up_attendance_records') IS NOT NULL ready`;
    if (!schema?.ready) return { scope: 'MAKE_UP_BOOKING', presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0, totalAttendanceRecords: 0 };
    const [counts] = await tx.$queryRaw<Array<{ presentCount: number; lateCount: number; absentCount: number; excusedCount: number; totalAttendanceRecords: number }>>`SELECT
      count(*) FILTER(WHERE m.status='PRESENT')::int AS "presentCount",count(*) FILTER(WHERE m.status='LATE')::int AS "lateCount",
      count(*) FILTER(WHERE m.status='ABSENT')::int AS "absentCount",count(*) FILTER(WHERE m.status='EXCUSED')::int AS "excusedCount",count(*)::int AS "totalAttendanceRecords"
      FROM make_up_participation_attendance m JOIN attendance_sheets sh ON sh.id=m.attendance_sheet_id AND sh.organization_id=m.organization_id
      JOIN class_sessions s ON s.id=m.class_session_id AND s.organization_id=m.organization_id
      WHERE m.organization_id=${context.organization.id}::uuid AND m.active AND sh.status='SUBMITTED' AND s.status<>'CANCELLED'
      AND s.ends_at<=${new Date(context.asOf)} AND s.starts_at>=${new Date(context.range.startsAt)} AND s.starts_at<${new Date(context.range.endsBefore)}
      ${instructorId ? Prisma.sql`AND s.instructor_id=${instructorId}::uuid` : Prisma.empty}
      ${groupId ? Prisma.sql`AND m.class_group_id=${groupId}::uuid` : Prisma.empty}
      ${studentId ? Prisma.sql`AND m.student_id=${studentId}::uuid` : Prisma.empty}`;
    return { scope: 'MAKE_UP_BOOKING', ...counts };
  }

  summary(query: AttendanceReportQueryDto) {
    return this.snapshot(query, async (tx, context) => {
      const [counts] = await tx.$queryRaw<ReportCounts[]>(Prisma.sql`${this.cohort(context, query)} SELECT ${aggregateCounts} FROM cohort`);
      return { ...context, regularAttendanceScope: 'REGULAR_ENROLLMENT', ...attendanceReportMetrics(counts), makeUpAttendance: await this.makeUpMetrics(tx, context, query.classGroupId, query.studentId, query.instructorId) };
    });
  }

  groups(query: AttendanceReportPageDto) {
    return this.snapshot(query, async (tx, context) => {
      const sql = this.cohort(context, query);
      const [count] = await tx.$queryRaw<Array<{ total: number }>>(Prisma.sql`${sql} SELECT COUNT(DISTINCT class_group_id)::int AS total FROM sessions`);
      const pagination = this.pagination(count.total, query);
      const rows = await tx.$queryRaw<Array<ReportCounts & { id: string; name: string }>>(Prisma.sql`${sql} SELECT class_group_id AS id,group_name AS name,${aggregateCounts} FROM cohort GROUP BY class_group_id,group_name ORDER BY group_name,class_group_id LIMIT ${pagination.pageSize} OFFSET ${(pagination.page - 1) * pagination.pageSize}`);
      return { ...context, regularAttendanceScope: 'REGULAR_ENROLLMENT', items: rows.map((row) => ({ id: row.id, name: row.name, ...attendanceReportMetrics(row) })), pagination };
    });
  }

  student(studentId: string, query: AttendanceReportPageDto, officialOnly = false) {
    return this.snapshot(query, async (tx, context) => {
      await assertParentStudent(tx, context.organization.id, studentId);
      const student = await tx.student.findFirst({ where: { id: studentId, organizationId: context.organization.id }, select: { id: true, firstName: true, lastName: true, status: true } });
      if (!student) throw new NotFoundException('Student not found');
      const sql = this.cohort(context, query, studentId);
      const [counts] = await tx.$queryRaw<ReportCounts[]>(Prisma.sql`${sql} SELECT ${aggregateCounts} FROM cohort`);
      const pagination = this.pagination(officialOnly ? counts.submittedDueSessions : counts.sessionCount, query);
      const entries = await tx.$queryRaw<Array<{
        recordId: string; enrollmentId: string; attendanceStatus: string | null; sheetStatus: string;
        sheetId: string; revision: number; submittedAt: Date | null; sessionId: string; classGroupId: string; classGroupName: string;
        sessionDate: string; startTime: string; endTime: string; timeZone: string; startsAt: Date; endsAt: Date; sessionStatus: string;
        instructorId: string; instructorName: string; origin: string; sourceOccurrenceDate: string | null; recurringScheduleId: string | null;
        rescheduledFromSessionId: string | null; replacementSessionId: string | null; makeUpSessionId: string | null; official: boolean; unmarkedSheetRecords: number;
      }>>(Prisma.sql`${sql} SELECT r.id AS "recordId",r.enrollment_id AS "enrollmentId",r.status AS "attendanceStatus",c.sheet_status AS "sheetStatus",c.sheet_id AS "sheetId",c.revision,c.submitted_at AS "submittedAt",
        c.id AS "sessionId",c.class_group_id AS "classGroupId",c.group_name AS "classGroupName",c.session_date::text AS "sessionDate",c.start_time AS "startTime",c.end_time AS "endTime",c.time_zone AS "timeZone",c.starts_at AS "startsAt",c.ends_at AS "endsAt",c.status AS "sessionStatus",
        c.instructor_id AS "instructorId",c.instructor_first_name||' '||c.instructor_last_name AS "instructorName",c.origin,c.source_occurrence_date::text AS "sourceOccurrenceDate",c.recurring_schedule_id AS "recurringScheduleId",
        c.rescheduled_from_session_id AS "rescheduledFromSessionId",replacement.id AS "replacementSessionId",makeup.destination AS "makeUpSessionId",c.official,c.unmarked_all AS "unmarkedSheetRecords"
        FROM cohort c JOIN attendance_records r ON r.attendance_sheet_id=c.sheet_id AND r.organization_id=c.organization_id AND r.student_id=${studentId}::uuid
        LEFT JOIN class_sessions replacement ON replacement.rescheduled_from_session_id=c.id AND replacement.organization_id=c.organization_id
        LEFT JOIN LATERAL (
          SELECT make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id) destination
          FROM absence_requests a
          JOIN make_up_credits cr ON cr.absence_request_id=a.id AND cr.organization_id=a.organization_id
          JOIN make_up_bookings b ON b.credit_id=cr.id AND b.organization_id=cr.organization_id
          WHERE a.organization_id=c.organization_id AND a.student_id=r.student_id AND b.status='CONFIRMED'
            AND (a.resolved_session_id=c.id OR a.root_session_id=c.id OR cr.qualifying_session_id=c.id)
          ORDER BY b.confirmed_at DESC,b.id LIMIT 1
        ) makeup ON true
        ${officialOnly ? Prisma.sql`WHERE c.official` : Prisma.empty}
        ORDER BY c.starts_at DESC,c.id,r.id LIMIT ${pagination.pageSize} OFFSET ${(pagination.page-1)*pagination.pageSize}`);
      return { ...context, student, regularAttendanceScope: 'REGULAR_ENROLLMENT', makeUpAttendance: await this.makeUpMetrics(tx, context, query.classGroupId, studentId, query.instructorId), summary: attendanceReportMetrics(counts), summaryScope: 'SAVED_ROSTER_HISTORY', entries: entries.map(e => ({ ...e, participantType: 'REGULAR_ENROLLMENT' })), pagination };
    });
  }

  trends(query: AttendanceTrendQueryDto) {
    return this.snapshot(query, async (tx, context) => {
      const interval = query.grouping === 'month' ? '1 month' : '1 week';
      const columns = ['sessionCount','submittedSessions','dueSessions','submittedDueSessions','cancelledSessions','cancelledSubmittedSessions','earlySubmittedSessions','presentCount','lateCount','absentCount','excusedCount','totalAttendanceRecords','malformedSubmittedSheets','unmarkedSubmittedRecords','invalidOfficialSheets'];
      const buckets = await tx.$queryRaw<Array<ReportCounts & { bucketStart: string; bucketEnd: string; rangeStart: string; rangeEnd: string }>>(Prisma.sql`${this.cohort(context, query)}, buckets AS (
        SELECT generate_series(date_trunc(${query.grouping},${query.fromDate}::date::timestamp),date_trunc(${query.grouping},${query.toDate}::date::timestamp),${interval}::interval)::date AS bucket
      ), totals AS (
        SELECT date_trunc(${query.grouping},starts_at AT TIME ZONE ${context.reportingTimezone})::date AS bucket,${aggregateCounts} FROM cohort GROUP BY 1
      ) SELECT b.bucket::text AS "bucketStart",(b.bucket+${interval}::interval-interval '1 day')::date::text AS "bucketEnd",
        GREATEST(b.bucket,${query.fromDate}::date)::text AS "rangeStart",LEAST((b.bucket+${interval}::interval-interval '1 day')::date,${query.toDate}::date)::text AS "rangeEnd",
        ${Prisma.join(columns.map((column) => Prisma.sql`COALESCE(${Prisma.raw(`t."${column}"`)},0)::int AS ${Prisma.raw(`"${column}"`)}`))}
      FROM buckets b LEFT JOIN totals t ON t.bucket=b.bucket ORDER BY b.bucket`);
      return { ...context, regularAttendanceScope: 'REGULAR_ENROLLMENT', grouping: query.grouping, buckets: buckets.map((bucket) => ({ ...bucket, ...attendanceReportMetrics(bucket) })) };
    });
  }

  private pagination(totalRecords: number, query: AttendanceReportPageDto) {
    const totalPages = Math.ceil(totalRecords / query.pageSize);
    return { page: Math.min(query.page, Math.max(1, totalPages)), pageSize: query.pageSize, totalRecords, totalPages };
  }
}
