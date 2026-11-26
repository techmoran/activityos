import { organizationScopeWhere } from '../common/demo-organization.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getCalendarDates } from '../class-sessions/session-time';
import { AttendanceMatrixQueryDto } from './dto/attendance-report-query.dto';

export const MATRIX_LIMITS = { days: 366, sessions: 100, pageSize: 50, evidenceRows: 10000 };
type Diagnostic = { code: string; message: string; sessionId?: string; studentId?: string };

@Injectable()
export class AttendanceMatrixService {
  constructor(private readonly prisma: PrismaService) {}

  async matrix(query: AttendanceMatrixQueryDto) {
    return this.prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      const organization = await tx.organization.findUniqueOrThrow({
        where: organizationScopeWhere(),
        select: { id: true, name: true, timezone: true }
      });
      const group = await tx.classGroup.findFirst({ where: { id: query.classGroupId, organizationId: organization.id }, select: { id: true, name: true, status: true } });
      if (!group) throw new NotFoundException('Class group not found');
      try { getCalendarDates(query.fromDate, query.toDate, organization.timezone, MATRIX_LIMITS.days); }
      catch { throw new BadRequestException('Choose valid dates spanning at most 366 inclusive days.'); }
      const [clock] = await tx.$queryRaw<Array<{ start: Date; end: Date; now: Date }>>`
        SELECT ${query.fromDate}::date::timestamp AT TIME ZONE ${organization.timezone} AS start,
        (${query.toDate}::date+1)::timestamp AT TIME ZONE ${organization.timezone} AS end, transaction_timestamp() AS now`;
      const sessions = await tx.classSession.findMany({
        where: { organizationId: organization.id, classGroupId: group.id, startsAt: { gte: clock.start, lt: clock.end } },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: MATRIX_LIMITS.sessions + 1,
        select: { id: true, attendanceSectionId:true, sessionDate: true, startTime: true, endTime: true, timeZone: true, startsAt: true, endsAt: true, status: true,
          rescheduledFromSessionId: true, attendanceSheet: { select: { id: true, status: true, revision: true, submittedAt: true } } }
      });
      if (sessions.length > MATRIX_LIMITS.sessions) throw new BadRequestException('More than 100 session columns. Choose a shorter period.');
      const diagnostics: Diagnostic[] = [];
      const ids = sessions.map(s => s.id);
      const org = organization.id;
      const scope = ids.length ? Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`)) : Prisma.sql`NULL::uuid`;
      // UNION includes inactive students and saved evidence, never current ACTIVE membership.
      const members = Prisma.sql`WITH members AS (
        SELECT r.student_id FROM class_sessions s CROSS JOIN LATERAL section_regular_participants(${org}::uuid,s.id) r
          WHERE s.organization_id=${org}::uuid AND s.id IN (${scope})
        UNION SELECT r.student_id FROM attendance_records r WHERE r.organization_id=${org}::uuid AND r.class_session_id IN (${scope})
        UNION SELECT m.student_id FROM make_up_attendance_records m WHERE m.organization_id=${org}::uuid AND m.class_session_id IN (${scope})
      )`;
      const [count] = await tx.$queryRaw<Array<{ total: number }>>(Prisma.sql`${members} SELECT count(*)::int AS total FROM members`);
      const totalPages = Math.ceil(count.total / query.pageSize), page = Math.min(query.page, Math.max(1, totalPages));
      const students = await tx.$queryRaw<Array<{ id: string; firstName: string; lastName: string; status: string }>>(Prisma.sql`${members}
        SELECT st.id,st.first_name AS "firstName",st.last_name AS "lastName",st.status::text FROM students st JOIN members m ON m.student_id=st.id
        WHERE st.organization_id=${org}::uuid ORDER BY st.last_name,st.first_name,st.id LIMIT ${query.pageSize} OFFSET ${(page-1)*query.pageSize}`);
      const studentIds = students.map(s => s.id);
      const [periods, saved, makeUp, malformed] = await Promise.all([
        studentIds.length && sessions.length ? tx.enrollment.findMany({
          where: { organizationId: org, classGroupId: group.id, studentId: { in: studentIds }, enrolledAt: { lte: sessions[sessions.length-1].startsAt }, OR: [{ endedAt: null }, { endedAt: { gt: sessions[0].startsAt } }] },
          select: { id: true, studentId: true, enrolledAt: true, endedAt: true }, take: MATRIX_LIMITS.evidenceRows+1
        }) : [],
        tx.attendanceRecord.findMany({ where: { organizationId: org, classSessionId: { in: ids }, studentId: { in: studentIds } },
          select: { id: true, classSessionId: true, studentId: true, enrollmentId: true, status: true }, take: MATRIX_LIMITS.evidenceRows+1 }),
        tx.makeUpAttendanceRecord.findMany({ where: { organizationId: org, classSessionId: { in: ids }, studentId: { in: studentIds } },
          select: { id: true, classSessionId: true, studentId: true, bookingId: true, status: true, active: true }, take: MATRIX_LIMITS.evidenceRows+1 }),
        tx.attendanceRecord.groupBy({ by: ['classSessionId'], where: { organizationId: org, classSessionId: { in: ids }, status: null }, _count: { _all: true } })
      ]);
      if ([periods, saved, makeUp].some(rows => rows.length > MATRIX_LIMITS.evidenceRows)) throw new BadRequestException('Too much roster evidence. Choose a shorter period or smaller page.');
      const sectionPeriods=sessions.some(s=>s.attendanceSectionId)?await tx.$queryRaw<Array<{sessionId:string;id:string;studentId:string}>>`SELECT s.id AS "sessionId",r.enrollment_id id,r.student_id AS "studentId" FROM class_sessions s CROSS JOIN LATERAL section_regular_participants(${org}::uuid,s.id) r WHERE s.id IN (${scope}) LIMIT ${MATRIX_LIMITS.evidenceRows+1}`:[];
      if(sectionPeriods.length>MATRIX_LIMITS.evidenceRows)throw new BadRequestException('Too much section evidence. Narrow the period.');
      const columns = sessions.map(s => {
        const official = s.status !== 'CANCELLED' && s.endsAt <= clock.now && s.attendanceSheet?.status === 'SUBMITTED';
        const valid = !malformed.some(r => r.classSessionId === s.id);
        if (s.attendanceSheet?.status === 'SUBMITTED' && !valid) diagnostics.push({ code: 'SUBMITTED_UNMARKED_RECORDS', sessionId: s.id, message: 'Submitted attendance contains unmarked records. Affected official rates are unavailable.' });
        return { ...s, sessionDate: s.sessionDate.toISOString().slice(0,10), reportingDate: new Intl.DateTimeFormat('sv-SE', { timeZone: organization.timezone }).format(s.startsAt),
          sheet: s.attendanceSheet, official, officialValid: valid, timing: s.endsAt <= clock.now ? 'ENDED' : s.startsAt > clock.now ? 'UPCOMING' : 'IN_PROGRESS', attendanceSheet: undefined };
      });
      const rows = students.map(student => {
        let numerator = 0, denominator = 0, valid = true;
        const cells = columns.map(session => {
          const eligible = session.attendanceSectionId ? sectionPeriods.filter(e=>e.sessionId===session.id&&e.studentId===student.id) : periods.filter(e => e.studentId === student.id && e.enrolledAt <= session.startsAt && (!e.endedAt || e.endedAt > session.startsAt));
          const record = saved.find(r => r.studentId === student.id && r.classSessionId === session.id) ?? null;
          const makeup = makeUp.filter(r => r.studentId === student.id && r.classSessionId === session.id);
          const activeMakeUp = makeup.some(r => r.active);
          const inconsistent = eligible.length > 1 || !!record && !eligible.some(e => e.id === record.enrollmentId) || eligible.length > 0 && activeMakeUp;
          const missingSubmitted = !record && eligible.length > 0 && session.sheet?.status === 'SUBMITTED' && !activeMakeUp;
          if (inconsistent || missingSubmitted) diagnostics.push({ code: 'HISTORICAL_ROSTER_REVIEW', studentId: student.id, sessionId: session.id,
            message: 'Enrollment periods and saved roster evidence differ. Saved identities and marks are preserved; manual review is required.' });
          const state = record ? record.status ?? 'UNMARKED' : inconsistent || missingSubmitted ? 'NEEDS_REVIEW' : activeMakeUp ? 'NOT_ENROLLED' : eligible.length ? 'UNMARKED' : 'NOT_ENROLLED';
          if (session.official && (record || missingSubmitted || inconsistent)) {
            if (!session.officialValid || missingSubmitted || inconsistent) valid = false;
            if (record?.status === 'PRESENT' || record?.status === 'LATE') { numerator++; denominator++; }
            if (record?.status === 'ABSENT') denominator++;
          }
          return { sessionId: session.id, state, record, eligibleEnrollmentIds: eligible.map(e => e.id), needsReview: inconsistent || missingSubmitted,
            makeUp: makeup, participation: record || eligible.length && !activeMakeUp ? 'REGULAR_ENROLLMENT' : activeMakeUp ? 'MAKE_UP_BOOKING' : null };
        });
        return { student, cells, attendance: { numerator, denominator, percentage: denominator && valid ? 100*numerator/denominator : null, valid } };
      });
      return { organization, classGroup: group, reportingTimezone: organization.timezone,
        range: { fromDate: query.fromDate, toDate: query.toDate }, asOf: clock.now.toISOString(), metricPolicy: 'ENDED_SUBMITTED_NONCANCELLED_V1',
        columns, rows, pagination: { page, pageSize: query.pageSize, totalRecords: count.total, totalPages }, diagnostics,
        summary: { sessions: columns.length, submittedSessions: columns.filter(s => s.sheet?.status === 'SUBMITTED').length,
          officialSessions: columns.filter(s => s.official).length, students: count.total }, limits: MATRIX_LIMITS };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20000, maxWait: 5000 });
  }
}
