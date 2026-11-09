import { apiRequest, type PaginationMetadata } from './management-api';
import type { AttendanceProjection } from '@/components/occurrence-attendance-action';
export type WorkspaceEntry = {
  id: string; entryType: 'PERSISTED' | 'PROJECTED'; sessionId: string | null;
  classGroup: { id: string; name: string }; instructor: { id: string; name: string };
  sessionDate: string; startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string;
  scheduleStatus: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED'; attendanceState: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' | null;
  markedCount: number | null; totalCount: number | null; timing: 'UPCOMING' | 'IN_PROGRESS' | 'ENDED'; needsAttention: boolean;
  bucket: string; action: 'TAKE_ATTENDANCE' | 'CONTINUE' | 'VIEW_ATTENDANCE' | 'VIEW_SESSION' | 'MATERIALIZE';
  replacementSessionId: string | null; rescheduledFromSessionId: string | null; materialization: AttendanceProjection | null;
};
export type AttendanceWorkspaceResponse = {
  selectedClassGroup?: { id: string; name: string } | null;
  organization: { id: string; name: string; timezone: string }; timeZone: string; range: { fromDate: string; toDate: string }; asOf: string;
  entries: WorkspaceEntry[]; pagination: PaginationMetadata;
  summary: { scope: 'COMPLETE_FILTERED_DATASET'; total: number; buckets: Record<string, number>; needsAttentionCount: number; draftCount: number; submittedCount: number };
  diagnostics: { reasonCode: string; message: string; classGroupId: string; occurrenceDate?: string }[];
};
export const loadAttendanceWorkspace = (query: string, signal: AbortSignal) => apiRequest<AttendanceWorkspaceResponse>(`/attendance/workspace?${query}`, { signal });
