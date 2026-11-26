import { organizationScopeWhere } from '../common/demo-organization.service';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OccurrenceResolverService } from '../class-groups/occurrence-resolver.service';
import { getCalendarDates } from '../class-sessions/session-time';
import { ListAttendanceWorkspaceDto } from './dto/list-attendance-workspace.dto';

const LIMIT = 1000;
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const sourceKey = (schedule: string, date: string) => `${schedule}:${date}`;
export type WorkspaceEntry = {
  id: string; entryType: 'PERSISTED' | 'PROJECTED'; sessionId: string | null;
  classGroup: { id: string; name: string }; instructor: { id: string; name: string };
  sessionDate: string; startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string;
  scheduleStatus: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
  attendanceState: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' | null;
  markedCount: number | null; totalCount: number | null;
  timing: 'UPCOMING' | 'IN_PROGRESS' | 'ENDED'; needsAttention: boolean; bucket: string;
  action: 'TAKE_ATTENDANCE' | 'CONTINUE' | 'VIEW_ATTENDANCE' | 'VIEW_SESSION' | 'MATERIALIZE';
  replacementSessionId: string | null; rescheduledFromSessionId: string | null;
  materialization: null | { classGroupId: string; scheduleId: string; sessionDate: string; scheduleVersionId: string; timezoneVersionId: string; instructorAssignmentId: string | null };
};

/** No compatibility-mirror synchronization, session creation or per-row attendance calls. */
@Injectable()
export class AttendanceWorkspaceService {
  constructor(private readonly prisma: PrismaService, private readonly resolver: OccurrenceResolverService) {}

  async list(query: ListAttendanceWorkspaceDto) {
    const asOf = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const organization = await tx.organization.findUniqueOrThrow({ where: organizationScopeWhere(), select: { id: true, name: true, timezone: true } });
      const organizationId = organization.id;
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: organization.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(asOf);
      const fromDate = query.fromDate ?? today;
      const toDate = query.toDate ?? fromDate;
      try { getCalendarDates(fromDate, toDate, organization.timezone, 31); }
      catch (error) { throw new BadRequestException({ message: (error as Error).message, fields: { toDate: (error as Error).message } }); }
      // PostgreSQL resolves organization-local midnight boundaries, including DST changes.
      const [bounds] = await tx.$queryRaw<Array<{ start: Date; end: Date }>>`SELECT ${fromDate}::date::timestamp AT TIME ZONE ${organization.timezone} AS start, (${toDate}::date + 1)::timestamp AT TIME ZONE ${organization.timezone} AS end`;
      const candidateFrom = shift(fromDate, -2), candidateTo = shift(toDate, 2);
      const selectedClassGroup = query.classGroupId ? await tx.classGroup.findFirst({ where: { organizationId, id: query.classGroupId }, select: { id: true, name: true } }) : null;
      const groups = await tx.classGroup.findMany({ where: { organizationId, status: 'ACTIVE', ...(query.classGroupId ? { id: query.classGroupId } : {}) }, select: { id: true }, take: LIMIT + 1 });
      if (groups.length > LIMIT) this.tooMany();
      const resolutions = await this.resolver.resolveOccurrencesWithinTransaction(tx, organizationId, groups.map((group) => group.id), candidateFrom, candidateTo);
      const occurrences = resolutions.flatMap((result) => result.resolvedOccurrences).filter((item) => new Date(item.startsAt) >= bounds.start && new Date(item.startsAt) < bounds.end);
      // Read source identities even when the actual session was moved outside the window.
      const persisted = await tx.classSession.findMany({
        where: { organizationId, ...(query.classGroupId ? { classGroupId: query.classGroupId } : {}), OR: [
          { startsAt: { gte: bounds.start, lt: bounds.end } },
          { recurringScheduleId: { not: null }, sourceOccurrenceDate: { gte: new Date(`${candidateFrom}T00:00:00Z`), lte: new Date(`${candidateTo}T00:00:00Z`) } },
          { recurringScheduleId: { not: null }, sourceOccurrenceDate: null, sessionDate: { gte: new Date(`${candidateFrom}T00:00:00Z`), lte: new Date(`${candidateTo}T00:00:00Z`) } }
        ] }, omit: { sourceOccurrenceDate: false },
        include: { classGroup: { select: { id: true, name: true } }, instructor: { select: { id: true, firstName: true, lastName: true } }, rescheduledTo: { select: { id: true } } },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: LIMIT + 1
      });
      if (persisted.length > LIMIT) this.tooMany();
      const suppressed = new Set(persisted.filter((item) => item.recurringScheduleId).map((item) => sourceKey(item.recurringScheduleId!, (item.sourceOccurrenceDate ?? item.sessionDate).toISOString().slice(0, 10))));
      const visible = persisted.filter((item) => item.startsAt >= bounds.start && item.startsAt < bounds.end);
      const projected = occurrences.filter((item) => !suppressed.has(sourceKey(item.scheduleId, item.localDate)));
      if (visible.length + projected.length > LIMIT) this.tooMany();
      const sheets = await tx.attendanceSheet.findMany({ where: { organizationId, classSessionId: { in: visible.map((item) => item.id) } }, select: { id: true, classSessionId: true, status: true } });
      const counts = await tx.attendanceRecord.groupBy({ by: ['attendanceSheetId'], where: { organizationId, attendanceSheetId: { in: sheets.map((sheet) => sheet.id) } }, _count: { _all: true, status: true } });
      const sheetMap = new Map(sheets.map((sheet) => [sheet.classSessionId, sheet]));
      const countMap = new Map(counts.map((count) => [count.attendanceSheetId, count._count]));
      const [schema] = await tx.$queryRaw<Array<{ ready: boolean }>>`SELECT to_regclass('public.make_up_attendance_records') IS NOT NULL ready`;
      if (schema?.ready && sheets.length) {
        const makeUpCounts = await tx.$queryRaw<Array<{ sheet: string; total: number; marked: number }>>`SELECT attendance_sheet_id sheet,count(*)::int total,count(status)::int marked
          FROM make_up_attendance_records WHERE organization_id=${organizationId}::uuid AND active
          AND attendance_sheet_id IN (${Prisma.join(sheets.map(s => Prisma.sql`${s.id}::uuid`))}) GROUP BY attendance_sheet_id`;
        for (const row of makeUpCounts) {
          const current = countMap.get(row.sheet) ?? { _all: 0, status: 0 };
          countMap.set(row.sheet, { _all: current._all + row.total, status: current.status + row.marked });
        }
      }
      const entries: WorkspaceEntry[] = visible.map((item) => {
        const sheet = sheetMap.get(item.id), count = sheet ? countMap.get(sheet.id) : null;
        return this.decorate({ id: `session:${item.id}`, entryType: 'PERSISTED', sessionId: item.id, classGroup: item.classGroup,
          instructor: { id: item.instructorId, name: `${item.instructor.firstName} ${item.instructor.lastName}` }, sessionDate: item.sessionDate.toISOString().slice(0, 10), startTime: item.startTime, endTime: item.endTime, timeZone: item.timeZone,
          startsAt: item.startsAt.toISOString(), endsAt: item.endsAt.toISOString(), scheduleStatus: item.status,
          attendanceState: sheet?.status ?? 'NOT_STARTED', markedCount: sheet ? count?.status ?? 0 : null, totalCount: sheet ? count?._all ?? 0 : null,
          replacementSessionId: item.rescheduledTo?.id ?? null, rescheduledFromSessionId: item.rescheduledFromSessionId, materialization: null }, asOf);
      });
      for (const item of projected) entries.push(this.decorate({ id: `occurrence:${item.scheduleId}:${item.localDate}`, entryType: 'PROJECTED', sessionId: null,
        classGroup: { id: item.classGroupId, name: item.classGroupName }, instructor: { id: item.instructorId, name: item.instructorName }, sessionDate: item.localDate, startTime: item.localStartTime, endTime: item.localEndTime, timeZone: item.timezone,
        startsAt: item.startsAt, endsAt: item.endsAt, scheduleStatus: 'SCHEDULED', attendanceState: null, markedCount: null, totalCount: null,
        replacementSessionId: null, rescheduledFromSessionId: null,
        materialization: { classGroupId: item.classGroupId, scheduleId: item.scheduleId, sessionDate: item.localDate, scheduleVersionId: item.scheduleVersionId, timezoneVersionId: item.timezoneVersionId, instructorAssignmentId: item.instructorAssignmentId } }, asOf));
      const filtered = entries.filter((entry) => (query.entryType === 'ALL' || query.entryType === entry.entryType) && (query.attendanceState === 'ALL' || query.attendanceState === entry.attendanceState) && (query.scheduleStatus === 'ALL' || query.scheduleStatus === entry.scheduleStatus) && (query.attention === 'ALL' || entry.needsAttention));
      filtered.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id));
      const totalPages = Math.ceil(filtered.length / query.pageSize), page = Math.min(query.page, Math.max(1, totalPages));
      const buckets: Record<string, number> = {};
      for (const entry of filtered) buckets[entry.bucket] = (buckets[entry.bucket] ?? 0) + 1;
      return { organization, selectedClassGroup, timeZone: organization.timezone, range: { fromDate, toDate }, asOf: asOf.toISOString(), entries: filtered.slice((page - 1) * query.pageSize, page * query.pageSize),
        summary: { scope: 'COMPLETE_FILTERED_DATASET', total: filtered.length, buckets, needsAttentionCount: filtered.filter((entry) => entry.needsAttention).length, draftCount: filtered.filter((entry) => entry.attendanceState === 'DRAFT').length, submittedCount: filtered.filter((entry) => entry.attendanceState === 'SUBMITTED').length },
        pagination: { page, pageSize: query.pageSize, totalRecords: filtered.length, totalPages },
        diagnostics: resolutions.flatMap((result) => result.diagnostics).filter((diagnostic) => !diagnostic.occurrenceDate || diagnostic.occurrenceDate >= fromDate && diagnostic.occurrenceDate <= toDate)
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
  }

  private tooMany(): never { throw new BadRequestException({ message: 'Too many attendance workspace entries. Narrow the date range or class-group filter (maximum 1,000).', fields: { fromDate: 'Narrow the date range or class-group filter.' } }); }

  private decorate(entry: Omit<WorkspaceEntry, 'timing' | 'needsAttention' | 'bucket' | 'action'>, asOf: Date): WorkspaceEntry {
    const timing = Date.parse(entry.startsAt) > asOf.getTime() ? 'UPCOMING' : Date.parse(entry.endsAt) <= asOf.getTime() ? 'ENDED' : 'IN_PROGRESS';
    const needsAttention = entry.entryType === 'PERSISTED' && entry.scheduleStatus !== 'CANCELLED' && entry.attendanceState !== 'SUBMITTED' && timing === 'ENDED';
    const bucket = entry.scheduleStatus === 'CANCELLED' ? 'CANCELLED' : entry.entryType === 'PROJECTED' ? 'PROJECTED' : entry.attendanceState === 'SUBMITTED' ? 'SUBMITTED' : entry.attendanceState === 'DRAFT' ? 'DRAFT' : needsAttention ? 'NEEDS_ATTENDANCE' : timing === 'UPCOMING' ? 'UPCOMING' : 'IN_PROGRESS_NOT_STARTED';
    const action = entry.entryType === 'PROJECTED' ? 'MATERIALIZE' : entry.attendanceState === 'SUBMITTED' || entry.scheduleStatus === 'CANCELLED' && entry.attendanceState === 'DRAFT' ? 'VIEW_ATTENDANCE' : entry.scheduleStatus === 'CANCELLED' ? 'VIEW_SESSION' : entry.attendanceState === 'DRAFT' ? 'CONTINUE' : 'TAKE_ATTENDANCE';
    return { ...entry, timing, needsAttention, bucket, action };
  }
}
