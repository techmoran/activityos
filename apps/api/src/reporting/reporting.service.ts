import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AttendanceReportingService } from '../attendance/attendance-reporting.service';
import { addDays, calendarDate, dateKey, localDate } from '../billing/billing-calendar';
import type { OverviewDto } from '../billing/billing.dto';
import { LedgerService } from '../billing/ledger.service';
import { ClassSessionsService } from '../class-sessions/class-sessions.service';
import { creditStateSql } from '../credits/credit-lifecycle';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import type { MakeUpsReportQuery } from './reporting.controller';

type StatusCount = {status: string; count: number};
const PAGE_SIZE = 25;

@Injectable()
export class ReportingService {
  constructor(
    private readonly db: PrismaService,
    private readonly organizations: DemoOrganizationService,
    private readonly attendance: AttendanceReportingService,
    private readonly sessions: ClassSessionsService,
    private readonly ledger: LedgerService
  ) {}

  private async context() {
    const org = await this.organizations.getId();
    const {timezone} = await this.db.organization.findUniqueOrThrow({where: {id: org}, select: {timezone: true}});
    const now = new Date();
    return {org, timezone, now, today: localDate(now, timezone)};
  }

  private dateRange(today: Date, query: OverviewDto) {
    const to = query.to ? calendarDate(query.to) : today;
    const from = query.from ? calendarDate(query.from) : calendarDate(dateKey(today).slice(0, 7) + '-01');
    if (from > to || +to - +from >= 366 * 86400000) {
      throw new BadRequestException('Choose an ordered date range of up to 366 days.');
    }
    return {from: dateKey(from), to: dateKey(to)};
  }

  async enrollment(query: OverviewDto) {
    const {org, timezone, today, now} = await this.context();
    return this.enrollmentSnapshot(org, timezone, now, this.dateRange(today, query));
  }

  private async enrollmentSnapshot(org: string, timezone: string, now: Date, range: {from: string; to: string}) {
    const [stats, groups, trends] = await this.db.$transaction([
      this.db.$queryRaw<Array<{active: number; entered: number; ended: number}>>`
        SELECT count(*) FILTER (WHERE enrolled_at <= ${now} AND (ended_at IS NULL OR ended_at > ${now}) AND status='ACTIVE')::int active,
          count(*) FILTER (WHERE enrolled_at >= ${range.from}::date::timestamp AT TIME ZONE ${timezone}
                            AND enrolled_at < (${range.to}::date+1)::timestamp AT TIME ZONE ${timezone})::int entered,
          count(*) FILTER (WHERE ended_at >= ${range.from}::date::timestamp AT TIME ZONE ${timezone}
                            AND ended_at < (${range.to}::date+1)::timestamp AT TIME ZONE ${timezone})::int ended
        FROM enrollments WHERE organization_id=${org}::uuid`,
      this.db.$queryRaw<Array<{id: string; name: string; status: string; capacity: number; active: number}>>`
        SELECT g.id,g.name,g.status,g.capacity,count(e.id)::int active FROM class_groups g
        LEFT JOIN enrollments e ON e.organization_id=g.organization_id AND e.class_group_id=g.id
          AND e.status='ACTIVE' AND e.enrolled_at<=${now} AND (e.ended_at IS NULL OR e.ended_at>${now})
        WHERE g.organization_id=${org}::uuid GROUP BY g.id ORDER BY g.name,g.id`,
      this.db.$queryRaw<Array<{month: string; entered: number; ended: number}>>`
        WITH bounds AS (
          SELECT ${range.from}::date::timestamp AT TIME ZONE ${timezone} AS start,
                 (${range.to}::date+1)::timestamp AT TIME ZONE ${timezone} AS finish
        ), events AS (
          SELECT enrolled_at AS occurred,true AS entered FROM enrollments,bounds WHERE organization_id=${org}::uuid AND enrolled_at>=start AND enrolled_at<finish
          UNION ALL
          SELECT ended_at,false FROM enrollments,bounds WHERE organization_id=${org}::uuid AND ended_at>=start AND ended_at<finish
        )
        SELECT to_char(occurred AT TIME ZONE ${timezone},'YYYY-MM') AS "month",
          count(*) FILTER (WHERE entered)::int entered,count(*) FILTER (WHERE NOT entered)::int ended
        FROM events GROUP BY 1 ORDER BY 1`
    ], {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});
    return {...range, timezone, ...stats[0], groups, trends};
  }

  async financial(query: OverviewDto) {
    const {org, today} = await this.context();
    return this.ledger.admin(org, this.dateRange(today, query), true);
  }

  async makeUps(query: MakeUpsReportQuery) {
    const {org, today, timezone} = await this.context();
    return this.makeUpSnapshot(org, today, timezone, query);
  }

  private async makeUpSnapshot(org: string, today: Date, timezone: string, query: MakeUpsReportQuery, countsOnly = false) {
    const phrase = query.search?.trim() ?? '';
    const cutoff = query.expiresWithin ? dateKey(addDays(today, query.expiresWithin + 1)) : null;
    const [clock] = await this.db.$queryRaw<Array<{instant: string}>>`SELECT credit_command_now()::text instant`;
    const [result] = await this.db.$queryRaw<Array<{counts: StatusCount[]; rows: unknown[]; total: number}>>(Prisma.sql`
      ${creditStateSql(org, clock.instant, query.studentId)},
      clock AS (SELECT ${clock.instant}::timestamptz AS instant), credits AS MATERIALIZED (
        SELECT c.id, a.id "absenceId", c.student_id "studentId", st.first_name "firstName", st.last_name "lastName",
          g.id "groupId", g.name "groupName", a.starts_at "originalAt", a.time_zone "originalZone", a.resolved_session_id "originalSessionId",
          c.expires_at "expiresAt", b.id "bookingId", destination.id "replacementId", destination.starts_at "replacementAt",
          destination.time_zone "replacementZone", dg.name "replacementGroup",
          COALESCE(source.state,'VERIFIED') "sourceState",
          CASE
            WHEN review.status='REQUIRED' THEN 'REVIEW'
            WHEN source.state='INVALIDATED' THEN 'INVALIDATED'
            WHEN source.state='HOLD' THEN 'HOLD'
            WHEN b.status='CONFIRMED' AND attendance.status IN ('PRESENT','LATE') THEN 'COMPLETED'
            WHEN b.status='CONFIRMED' AND attendance.status IN ('ABSENT','EXCUSED') THEN 'MISSED'
            WHEN b.status='CONFIRMED' THEN 'BOOKED'
            WHEN credit_state.status IN ('EXPIRED','REVOKED','FORFEITED','OFFSET','NOT_YET_AVAILABLE','CONSUMED') THEN credit_state.status
            WHEN credit_state.available-credit_state.account_debits>0 THEN 'AVAILABLE'
            ELSE 'UNAVAILABLE'
          END status
        FROM make_up_credits c JOIN credit_state ON credit_state.id=c.id
        JOIN absence_requests a ON a.id=c.absence_request_id AND a.organization_id=c.organization_id
        JOIN students st ON st.id=c.student_id AND st.organization_id=c.organization_id
        JOIN class_groups g ON g.id=c.class_group_id AND g.organization_id=c.organization_id
        CROSS JOIN clock
        LEFT JOIN credit_source_state source ON source.credit_id=c.id AND source.organization_id=c.organization_id
        LEFT JOIN make_up_review_cases review ON review.credit_id=c.id AND review.organization_id=c.organization_id
        LEFT JOIN LATERAL (
          SELECT b.* FROM make_up_bookings b WHERE b.organization_id=c.organization_id AND b.credit_id=c.id
          ORDER BY (b.status='CONFIRMED') DESC,b.confirmed_at DESC,b.id LIMIT 1
        ) b ON true
        LEFT JOIN class_sessions destination ON destination.organization_id=c.organization_id
          AND destination.id=CASE WHEN b.id IS NOT NULL THEN make_up_current_session(b.occurrence_root_session_id,b.organization_id,b.destination_class_group_id) END
        LEFT JOIN class_groups dg ON dg.organization_id=destination.organization_id AND dg.id=destination.class_group_id
        LEFT JOIN LATERAL (
          SELECT mark.status FROM make_up_participation_attendance mark
          JOIN attendance_sheets sheet ON sheet.id=mark.attendance_sheet_id AND sheet.organization_id=mark.organization_id
          WHERE mark.organization_id=c.organization_id AND mark.booking_id=b.id AND mark.active
            AND sheet.status='SUBMITTED' AND destination.status<>'CANCELLED' AND destination.ends_at<=clock.instant
            AND mark.class_session_id=destination.id LIMIT 1
        ) attendance ON true
        WHERE c.organization_id=${org}::uuid
          ${query.studentId ? Prisma.sql`AND c.student_id=${query.studentId}::uuid` : Prisma.empty}
          ${query.classGroupId ? Prisma.sql`AND c.class_group_id=${query.classGroupId}::uuid` : Prisma.empty}
          ${phrase ? Prisma.sql`AND strpos(lower(st.first_name||' '||st.last_name||' '||g.name),lower(${phrase}))>0` : Prisma.empty}
          ${cutoff ? Prisma.sql`AND c.expires_at>clock.instant AND c.expires_at<${cutoff}::date::timestamp AT TIME ZONE ${timezone}` : Prisma.empty}
      ), filtered AS (
        SELECT * FROM credits WHERE ${!query.status} OR status=${query.status ?? ''}
      ) SELECT
        COALESCE((SELECT jsonb_agg(to_jsonb(counts) ORDER BY status) FROM (SELECT status,count(*)::int count FROM credits GROUP BY status) counts),'[]') counts,
        ${countsOnly ? Prisma.sql`'[]'::jsonb` : Prisma.sql`COALESCE((SELECT jsonb_agg(to_jsonb(page) ORDER BY "expiresAt",id) FROM
          (SELECT * FROM filtered ORDER BY "expiresAt",id LIMIT ${PAGE_SIZE} OFFSET ${((query.page ?? 1)-1)*PAGE_SIZE}) page),'[]')`} rows,
        (SELECT count(*)::int FROM filtered) total`);
    return {...result, today: dateKey(today), timezone, page: query.page ?? 1, pageSize: PAGE_SIZE};
  }

  async dashboard() {
    const {org, timezone, today, now} = await this.context();
    const fromDate = dateKey(addDays(today, -29));
    const toDate = dateKey(today);
    const upcomingTo = dateKey(addDays(today, 7));
    const [summary, makeUps, financial, calendar, invites] = await Promise.all([
      this.attendance.summary({fromDate, toDate}),
      this.makeUpSnapshot(org, today, timezone, {page: 1, expiresWithin: 7, status: 'AVAILABLE'}, true),
      this.ledger.admin(org, this.dateRange(today, {}), true),
      this.sessions.listCalendar({fromDate: dateKey(addDays(today, -1)), toDate: dateKey(addDays(today, 9))}, 11),
      this.db.guardianInvitation.groupBy({by: ['guardianId'], where: {
        organizationId: org, revokedAt: null, acceptedAt: null, expiresAt: {gt: now}
      }})
    ]);
    return {fromDate, toDate, timezone, attendance: summary.attendance, pendingAttendance: summary.sessionsRequiringAttendance,
      expiringMakeUps: makeUps.total, openInvitations: invites.length, financial,
      upcomingTo, upcoming: calendar.data.entries.filter(row => {
        const day = dateKey(localDate(new Date(row.startsAt), timezone));
        return row.status !== 'CANCELLED' && day > toDate && day <= upcomingTo;
      }).sort((a,b) => +new Date(a.startsAt) - +new Date(b.startsAt)).slice(0, 12).map(row => ({
        id: row.id, sessionId: row.entryType === 'PERSISTED' ? row.id : null, groupId: row.classGroupId,
        date: dateKey(localDate(new Date(row.startsAt), timezone)), sessionDate: row.sessionDate, group: row.classGroup.name, start: row.startTime, startsAt: row.startsAt, timezone: row.timeZone,
        tutor: `${row.instructor.firstName} ${row.instructor.lastName}`, location: row.location ?? null
      }))};
  }
}
