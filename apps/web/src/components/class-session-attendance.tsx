'use client';

import Link from 'next/link';
import React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, LoaderCircle, Save } from 'lucide-react';
import { ApiError, apiRequest, jsonBody } from '@/lib/management-api';
import { ManagementShell } from './management-shell';

type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | null;
type AttendanceRecord = {
  id: string;
  studentId: string;
  student: { id: string; firstName: string; lastName: string };
  enrollmentId: string;
  status: AttendanceStatus;
  arrivalAt: string | null;
};
type AttendanceSnapshot = {
  initialized: boolean;
  session: {
    id: string;
    classGroupId: string;
    classGroup: { id: string; name: string };
    instructorId: string;
    instructor: { id: string; firstName: string; lastName: string };
    sessionDate: string;
    startTime: string;
    endTime: string;
    timeZone: string;
    startsAt: string;
    endsAt: string;
    status: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
    origin: 'GENERATED' | 'MANUAL_ONE_TIME' | 'RESCHEDULE_REPLACEMENT' | 'LEGACY_UNCLASSIFIED';
    recurringScheduleId: string | null;
  };
  sheet: null | {
    id: string;
    status: 'DRAFT' | 'SUBMITTED';
    rosterSnapshottedAt: string;
    revision: number;
    submittedAt: string | null;
    submittedByActorId: string | null;
  };
  records: AttendanceRecord[];
  summary: { total: number; marked: number; unmarked: number };
};

const STATUSES: { value: Exclude<AttendanceStatus, null>; label: string; color: string }[] = [
  { value: 'PRESENT', label: 'Present', color: 'present' },
  { value: 'ABSENT', label: 'Absent', color: 'absent' },
  { value: 'LATE', label: 'Late', color: 'late' },
  { value: 'EXCUSED', label: 'Excused', color: 'excused' }
];

function getErrorMessage(error: unknown) {
  return error instanceof ApiError || error instanceof Error ? error.message : 'The attendance request failed. Please try again.';
}
function localDateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}
function localTimeLabel(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2020, 0, 1, hour, minute)));
}
function metadataTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
function statusLabel(status: AttendanceStatus) {
  return STATUSES.find((item) => item.value === status)?.label ?? 'Unmarked';
}
function statusClass(status: AttendanceStatus) {
  return status ? `attendance-status-${status.toLowerCase()}` : 'attendance-status-unmarked';
}

export function ClassSessionAttendance({ sessionId }: { sessionId: string }) {
  const [snapshot, setSnapshot] = useState<AttendanceSnapshot | null>(null);
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [loading, setLoading] = useState(true);
  const [initializing, setInitializing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [error, setError] = useState('');
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [errorAction, setErrorAction] = useState<'load' | 'initialize' | 'save' | 'submit'>('load');
  const [notice, setNotice] = useState('');
  const requestLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setErrorDetails([]);
    setErrorAction('load');
    try {
      const result = await apiRequest<AttendanceSnapshot>(`/class-sessions/${sessionId}/attendance`);
      setSnapshot(result);
      setDraftStatuses(Object.fromEntries(result.records.map((record) => [record.id, record.status])));
    } catch (cause) {
      setError(getErrorMessage(cause));
      setErrorDetails(cause instanceof ApiError ? Object.values(cause.fields ?? {}) : []);
      setErrorAction('load');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    const task = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(task);
  }, [load]);

  const currentStatus = useCallback((record: AttendanceRecord): AttendanceStatus =>
    Object.prototype.hasOwnProperty.call(draftStatuses, record.id) ? draftStatuses[record.id] : record.status,
  [draftStatuses]);
  const changedRecords = useMemo(() => snapshot?.records.filter((record) => currentStatus(record) !== record.status) ?? [], [snapshot, currentStatus]);
  const unsavedChanges = changedRecords.length > 0;
  const counts = useMemo(() => {
    const totals = { total: snapshot?.records.length ?? 0, PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, unmarked: 0 };
    for (const record of snapshot?.records ?? []) {
      const status = currentStatus(record);
      if (status === null) totals.unmarked += 1;
      else totals[status] += 1;
    }
    return totals;
  }, [snapshot, currentStatus]);

  useEffect(() => {
    if (!unsavedChanges) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const confirmNavigation = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === '_blank') return;
      if (!window.confirm('You have unsaved attendance changes. Leave without saving?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', confirmNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', confirmNavigation, true);
    };
  }, [unsavedChanges]);

  async function initialize() {
    if (requestLock.current || !snapshot || snapshot.session.status === 'CANCELLED') return;
    requestLock.current = true; setInitializing(true); setError(''); setErrorDetails([]); setErrorAction('initialize'); setNotice('');
    try {
      const result = await apiRequest<AttendanceSnapshot>(`/class-sessions/${sessionId}/attendance/initialize`, { method: 'POST', ...jsonBody({}) });
      setSnapshot(result);
      setDraftStatuses(Object.fromEntries(result.records.map((record) => [record.id, record.status])));
      setNotice('Attendance roster initialized from enrollment history for this session.');
    } catch (cause) { setError(getErrorMessage(cause)); setErrorDetails(cause instanceof ApiError ? Object.values(cause.fields ?? {}) : []); setErrorAction('initialize'); }
    finally { requestLock.current = false; setInitializing(false); }
  }

  async function saveDraft() {
    if (requestLock.current || !snapshot?.sheet || !unsavedChanges || snapshot.sheet.status !== 'DRAFT') return;
    requestLock.current = true; setSaving(true); setError(''); setErrorDetails([]); setErrorAction('save'); setNotice('');
    const updates = changedRecords.map((record) => ({ recordId: record.id, status: currentStatus(record) }));
    try {
      const result = await apiRequest<AttendanceSnapshot>(`/class-sessions/${sessionId}/attendance`, {
        method: 'PATCH', ...jsonBody({ updates })
      });
      setSnapshot(result);
      setDraftStatuses(Object.fromEntries(result.records.map((record) => [record.id, record.status])));
      setNotice('Draft attendance saved.');
    } catch (cause) {
      // Keep the edited local values so the provider can retry without re-entering them.
      setError(getErrorMessage(cause));
      setErrorDetails(cause instanceof ApiError ? Object.values(cause.fields ?? {}) : []);
      setErrorAction('save');
    } finally { requestLock.current = false; setSaving(false); }
  }

  async function submitAttendance() {
    if (requestLock.current || !snapshot?.sheet || snapshot.sheet.status !== 'DRAFT' || unsavedChanges || counts.unmarked > 0 || snapshot.session.status === 'CANCELLED') return;
    requestLock.current = true; setSubmitting(true); setError(''); setErrorDetails([]); setErrorAction('submit'); setNotice('');
    try {
      const result = await apiRequest<AttendanceSnapshot>(`/class-sessions/${sessionId}/attendance/submit`, { method: 'POST', ...jsonBody({}) });
      setSnapshot(result);
      setDraftStatuses(Object.fromEntries(result.records.map((record) => [record.id, record.status])));
      setConfirmingSubmit(false);
      setNotice('Attendance submitted. The roster is now read-only.');
    } catch (cause) { setError(getErrorMessage(cause)); setErrorDetails(cause instanceof ApiError ? Object.values(cause.fields ?? {}) : []); setErrorAction('submit'); }
    finally { requestLock.current = false; setSubmitting(false); }
  }

  const session = snapshot?.session;
  const sheet = snapshot?.sheet;
  const submitted = sheet?.status === 'SUBMITTED';
  const cancelled = session?.status === 'CANCELLED';
  const canEdit = sheet?.status === 'DRAFT' && !cancelled;

  return <ManagementShell active="sessions" title="Attendance">
    <div className="attendance-page">
      <div className="management-back"><Link href="/class-sessions">← Back to Class Sessions</Link></div>
      {loading && <div className="panel attendance-state" role="status"><LoaderCircle className="spin" size={18} /> Loading attendance…</div>}
      {error && <div className="error-banner" role="alert"><div><strong>Attendance could not be completed.</strong><span>{error}</span>{errorDetails.length > 0 && <ul>{errorDetails.map((detail, index) => <li key={`${detail}-${index}`}>{detail}</li>)}</ul>}</div><button type="button" onClick={() => errorAction === 'save' ? void saveDraft() : errorAction === 'initialize' ? void initialize() : void load()}>{errorAction === 'save' ? 'Retry save' : errorAction === 'initialize' ? 'Retry initialization' : 'Try again'}</button></div>}
      {notice && <div className="attendance-notice" role="status"><Check size={16} />{notice}</div>}
      {!loading && snapshot && session && <>
        <section className="panel attendance-session-card" aria-labelledby="attendance-title">
          <div className="attendance-session-heading">
            <div><div className="eyebrow">PROVIDER ATTENDANCE · {session.timeZone}</div><h1 id="attendance-title">{session.classGroup.name}</h1><p>{localDateLabel(session.sessionDate)} · {localTimeLabel(session.startTime)}–{localTimeLabel(session.endTime)} · {session.timeZone}</p></div>
            <span className={`status-pill ${session.status === 'SCHEDULED' ? 'status-active' : 'status-inactive'}`}>{session.status.replaceAll('_', ' ')}</span>
          </div>
          <div className="attendance-session-meta"><span>Instructor</span><strong>{session.instructor.firstName} {session.instructor.lastName}</strong><span>Session type</span><strong>{session.origin === 'MANUAL_ONE_TIME' || session.origin === 'RESCHEDULE_REPLACEMENT' ? 'One-time session' : session.recurringScheduleId ? 'Recurring session' : 'Saved session'}</strong></div>
        </section>

        {!snapshot.initialized && <section className="panel attendance-uninitialized">
          <div><h2>Attendance has not been initialized</h2><p>Opening this page does not create an attendance sheet. Initialize to snapshot students whose enrollment period covered this session.</p></div>
          {cancelled ? <div className="attendance-blocked" role="status">Cancelled sessions cannot start attendance.</div> : <button className="primary-button" type="button" disabled={initializing} onClick={() => void initialize()}>{initializing ? <><LoaderCircle className="spin" size={15} /> Initializing…</> : 'Take Attendance'}</button>}
        </section>}

        {snapshot.initialized && sheet && <>
          {submitted && <div className="attendance-submitted-banner" role="status"><Check size={17} /><div><strong>Attendance submitted</strong><span>{sheet.submittedAt ? `Submitted ${metadataTime(sheet.submittedAt)}` : 'Submission time not available'}{sheet.submittedByActorId ? ` · Actor ${sheet.submittedByActorId}` : ' · Actor not available'}</span></div></div>}
          {cancelled && !submitted && <div className="attendance-blocked" role="status">This session is cancelled. Its saved attendance is available to view, but editing and submission are unavailable.</div>}
          <section className="attendance-summary" aria-label="Attendance summary">
            {[
              ['Total roster', counts.total, 'total'], ['Present', counts.PRESENT, 'present'], ['Absent', counts.ABSENT, 'absent'],
              ['Late', counts.LATE, 'late'], ['Excused', counts.EXCUSED, 'excused'], ['Unmarked', counts.unmarked, 'unmarked']
            ].map(([label, count, color]) => <div className={`panel attendance-summary-card attendance-summary-${color}`} key={String(label)}><span>{label}</span><strong>{count}</strong></div>)}
          </section>
          <section className="panel attendance-roster" aria-labelledby="attendance-roster-title">
            <div className="attendance-roster-heading"><div><h2 id="attendance-roster-title">Student roster</h2><p>{sheet.status === 'DRAFT' ? 'Changes stay local until you save the draft.' : 'Submitted attendance is read-only.'}</p></div><span className={`attendance-sheet-state ${submitted ? 'is-submitted' : 'is-draft'}`}>{sheet.status === 'DRAFT' ? 'Draft' : 'Submitted'}</span></div>
            {unsavedChanges && <div className="attendance-unsaved" role="status">{changedRecords.length} unsaved change{changedRecords.length === 1 ? '' : 's'} · save before submitting or leaving this page.</div>}
            {snapshot.records.length === 0 ? <div className="attendance-empty"><strong>No eligible students in this session roster.</strong><span>The historical enrollment snapshot is empty. Students cannot be added manually here.</span></div> : <div className="attendance-roster-list">
              {snapshot.records.map((record) => {
                const status = currentStatus(record);
                const name = `${record.student.firstName} ${record.student.lastName}`;
                return <article className="attendance-roster-row" key={record.id}>
                  <Link className="attendance-student" href={`/students/${record.student.id}`}><span className="attendance-student-avatar">{record.student.firstName.slice(0, 1)}{record.student.lastName.slice(0, 1)}</span><span><strong>{name}</strong><small>Enrollment record preserved</small></span></Link>
                  <span className={`attendance-status-badge ${statusClass(status)}`}>{statusLabel(status)}</span>
                  <label className="attendance-select-label" htmlFor={`attendance-${record.id}`}>Attendance for {name}
                    <select id={`attendance-${record.id}`} aria-label={`Attendance for ${name}`} value={status ?? ''} disabled={!canEdit || saving || submitting} onChange={(event) => setDraftStatuses((current) => ({ ...current, [record.id]: (event.target.value || null) as AttendanceStatus }))}>
                      <option value="">Unmarked</option>{STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                </article>;
              })}
            </div>}
            {canEdit && <div className="attendance-actions">
              <div className="attendance-save-copy">{unsavedChanges ? 'Unsaved changes are not included in the submission.' : 'All changes are saved.'}</div>
              <button className="secondary-button" type="button" disabled={!unsavedChanges || saving || submitting} onClick={() => void saveDraft()}>{saving ? <><LoaderCircle className="spin" size={14} /> Saving…</> : <><Save size={14} /> Save Draft</>}</button>
              <button className="primary-button" type="button" disabled={counts.unmarked > 0 || unsavedChanges || saving || submitting} onClick={() => setConfirmingSubmit(true)}>Submit Attendance</button>
            </div>}
          </section>
          {confirmingSubmit && canEdit && <div className="attendance-confirm-backdrop" role="presentation">
            <section className="panel attendance-confirm" role="alertdialog" aria-modal="true" aria-labelledby="attendance-confirm-title" aria-describedby="attendance-confirm-copy">
              <h2 id="attendance-confirm-title">Submit attendance?</h2><p id="attendance-confirm-copy">This will finalize the roster for {localDateLabel(session.sessionDate)}. Submitted attendance cannot be edited in this workflow.</p>
              <div className="attendance-confirm-actions"><button className="secondary-button" type="button" disabled={submitting} onClick={() => setConfirmingSubmit(false)}>Keep editing</button><button className="primary-button" type="button" disabled={submitting || unsavedChanges || counts.unmarked > 0} onClick={() => void submitAttendance()}>{submitting ? 'Submitting…' : 'Confirm submission'}</button></div>
            </section>
          </div>}
        </>}
      </>}
    </div>
  </ManagementShell>;
}
