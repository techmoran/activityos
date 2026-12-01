import { apiRequest, type PaginationMetadata } from './management-api';
export type ReportMetric = { numerator: number; denominator: number; rate: number | null; valid?: boolean };
export type ReportDiagnostic = { code: string; sheetCount: number; unmarkedCount: number; message: string };
export type ReportMetrics = {
  sessionCount: number; submittedSessions: number; dueSessions: number; submittedDueSessions: number; sessionsRequiringAttendance: number;
  cancelledSessions: number; cancelledSubmittedSessions: number; earlySubmittedSessions: number;
  presentCount: number; lateCount: number; absentCount: number; excusedCount: number; totalAttendanceRecords: number;
  malformedSubmittedSheets: number; unmarkedSubmittedRecords: number; invalidOfficialSheets: number;
  attendance: ReportMetric; submissionCompletion: ReportMetric; diagnostics: ReportDiagnostic[];
};
export type ReportContext = {
  selectedClassGroup?: { id: string; name: string } | null;
  organization: { id: string; name: string; timezone: string }; reportingTimezone: string;
  range: { fromDate: string; toDate: string; startsAt: string; endsBefore: string }; asOf: string; metricPolicy: string;
};
export type ReportSummary = ReportContext & ReportMetrics & {makeUpAttendance?: Pick<ReportMetrics, 'presentCount' | 'lateCount' | 'absentCount' | 'excusedCount'>};
export type GroupReports = ReportContext & { items: Array<ReportMetrics & { id: string; name: string }>; pagination: PaginationMetadata };
export type TrendReports = ReportContext & { grouping: 'week' | 'month'; buckets: Array<ReportMetrics & { bucketStart: string; bucketEnd: string; rangeStart: string; rangeEnd: string }> };
export type StudentReport = ReportContext & {
  student: { id: string; firstName: string; lastName: string; status: string }; summary: ReportMetrics; summaryScope: 'SAVED_ROSTER_HISTORY'; pagination: PaginationMetadata;
  entries: Array<{ recordId: string; enrollmentId: string; attendanceStatus: string | null; sheetStatus: string; sheetId: string; revision: number; submittedAt: string | null;
    sessionId: string; classGroupId: string; classGroupName: string; sessionDate: string; startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string; sessionStatus: string;
    instructorId: string; instructorName: string; origin: string; sourceOccurrenceDate: string | null; recurringScheduleId: string | null; rescheduledFromSessionId: string | null; replacementSessionId: string | null; makeUpSessionId?: string | null; official: boolean; unmarkedSheetRecords: number }>;
};
export const reportRequest = <T>(path: string, query: URLSearchParams, signal: AbortSignal) => apiRequest<T>(`${path}?${query}`, { signal });
export const reportRate = (metric: ReportMetric) => metric.rate === null ? 'N/A' : new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(metric.rate);
