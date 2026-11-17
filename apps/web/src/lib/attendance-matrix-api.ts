import { apiRequest, type PaginationMetadata } from './management-api';
export type MatrixState = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | 'UNMARKED' | 'NOT_ENROLLED' | 'NEEDS_REVIEW';
export type AttendanceMatrix = {
  organization: { id: string; name: string; timezone: string };
  classGroup: { id: string; name: string; status: string }; reportingTimezone: string; asOf: string;
  range: { fromDate: string; toDate: string }; metricPolicy: string;
  columns: Array<{ id: string; sessionDate: string; reportingDate: string; startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string;
    status: string; timing: string; official: boolean; officialValid: boolean; sheet: { id: string; status: string; revision: number; submittedAt: string | null } | null }>;
  rows: Array<{ student: { id: string; firstName: string; lastName: string; status: string };
    cells: Array<{ sessionId: string; state: MatrixState; needsReview: boolean; eligibleEnrollmentIds: string[]; participation: string | null;
      record: { id: string; enrollmentId: string; status: string | null } | null;
      makeUp: Array<{ id: string; bookingId: string; status: string | null; active: boolean }> }>;
    attendance: { numerator: number; denominator: number; percentage: number | null; valid: boolean } }>;
  pagination: PaginationMetadata; diagnostics: Array<{ code: string; message: string; studentId?: string; sessionId?: string }>;
  summary: { sessions: number; submittedSessions: number; officialSessions: number; students: number };
};
export const loadAttendanceMatrix = (params: URLSearchParams, signal: AbortSignal) => apiRequest<AttendanceMatrix>(`/attendance/reports/matrix?${params}`, { signal });
