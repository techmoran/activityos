'use client';
import React, { useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest, jsonBody } from '@/lib/management-api';

export type AttendanceProjection = {
  classGroupId: string; scheduleId: string; sessionDate: string;
  scheduleVersionId: string; timezoneVersionId: string; instructorAssignmentId: string | null;
};

/** Shared Stage 6A request coordinator. Display never persists or initializes a roster. */
export function useOccurrenceAttendance<T extends { id: string; status: string }>(onSaved: (session: T) => void) {
  const lock = useRef(false), request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [needsRefresh, setNeedsRefresh] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  const reset = () => { setError(''); setNeedsRefresh(false); };
  async function confirm(projection: AttendanceProjection) {
    if (lock.current || needsRefresh) return;
    lock.current = true; const abort = new AbortController(); request.current = abort;
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ session: T; created: boolean }>(`/class-groups/${projection.classGroupId}/schedules/${projection.scheduleId}/materialize`, { method: 'POST', signal: abort.signal, ...jsonBody({
        sourceOccurrenceDate: projection.sessionDate, expectedScheduleVersionId: projection.scheduleVersionId,
        expectedTimezoneVersionId: projection.timezoneVersionId, expectedInstructorAssignmentId: projection.instructorAssignmentId
      }) });
      if (!abort.signal.aborted) onSaved(result.session);
    } catch (cause) {
      if (!abort.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not open attendance.');
        setNeedsRefresh(cause instanceof ApiError && (cause.status === 409 || cause.status === 404));
      }
    } finally { lock.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return { busy, error, needsRefresh, reset, confirm };
}

export function OccurrenceAttendanceConfirmation({ description, busy, error, needsRefresh, onBack, onRefresh, onConfirm, refreshLabel = 'Refresh calendar' }: {
  description: string; busy: boolean; error: string; needsRefresh: boolean;
  onBack: () => void; onRefresh: () => void; onConfirm: () => void; refreshLabel?: string;
}) {
  return <>
    <div className="modal-intro"><h2 id="session-dialog-title">Save this occurrence for attendance?</h2><p>{description}</p></div>
    <p className="projection-route-note">A dated class must be saved before you can record attendance. Confirm to save or open this occurrence. You will initialize its student roster on the Attendance page; no students are marked by this action.</p>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={onBack}>Back</button>{needsRefresh ? <button className="primary-button" disabled={busy} onClick={onRefresh}>{refreshLabel}</button> : <button className="primary-button" disabled={busy} onClick={onConfirm}>{busy ? 'Opening attendance…' : 'Confirm and open attendance'}</button>}</div>
  </>;
}
