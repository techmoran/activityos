'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AttendanceNavigation } from './attendance-navigation';
import { ManagementShell } from './management-shell';
import { DirectoryPagination } from './directory-pagination';
import { LookupSelect } from './lookup-select';
import { OccurrenceAttendanceConfirmation, useOccurrenceAttendance } from './occurrence-attendance-action';
import { loadAttendanceWorkspace, type AttendanceWorkspaceResponse, type WorkspaceEntry } from '@/lib/attendance-workspace-api';
import { attendanceDateRange, useAttendanceWorkspaceQuery, workspaceRequestQuery } from '@/lib/attendance-workspace-query';

const label = (value: string) => value.toLowerCase().replaceAll('_', ' ').replace(/^./, (s) => s.toUpperCase());
const sessionLink = (id: string) => `/class-sessions?sessionId=${encodeURIComponent(id)}`;
export function AttendanceWorkspace() {
  const router = useRouter();
  const [query, update] = useAttendanceWorkspaceQuery();
  const key = workspaceRequestQuery(query);
  const [data, setData] = useState<AttendanceWorkspaceResponse | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<WorkspaceEntry | null>(null);
  const [group, setGroup] = useState<{ id: string; name: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const materialization = useOccurrenceAttendance<{ id: string; status: string }>((session) => {
    setSelected(null);
    router.push(session.status === 'CANCELLED' ? sessionLink(session.id) : `/class-sessions/${session.id}/attendance`);
  });
  useEffect(() => {
    const abort = new AbortController(), current = ++sequence.current;
    // Defer initial state updates as in other workspace fetch effects; cleanup cancels both paths.
    const timer = window.setTimeout(() => {
      setLoading(true); setError('');
      loadAttendanceWorkspace(key, abort.signal).then((result) => {
        if (abort.signal.aborted || current !== sequence.current) return;
        setData(result);
        if (result.pagination.page !== query.page) update({ page: result.pagination.page }, false);
      }).catch((cause: unknown) => { if (!abort.signal.aborted && current === sequence.current) setError(cause instanceof Error ? cause.message : 'Could not load attendance.'); })
        .finally(() => { if (!abort.signal.aborted && current === sequence.current) setLoading(false); });
    }, 0);
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [key, refresh, query.page, update]);
  useEffect(() => { const focus = () => setRefresh((n) => n + 1); window.addEventListener('focus', focus); return () => window.removeEventListener('focus', focus); }, []);
  useEffect(() => { if (selected) dialog.current?.showModal(); else dialog.current?.close(); }, [selected]);
  function preset(value: 'today' | 'week' | 'last7') {
    if (!data) return;
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: data.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    update(attendanceDateRange(value, today));
  }
  const range = { fromDate: query.fromDate || data?.range.fromDate || '', toDate: query.toDate || data?.range.toDate || '' };
  return <ManagementShell active="attendance" title="Attendance">
    <AttendanceNavigation active="workspace" />
    <div className="welcome-row"><div><h1>Attendance</h1><p>Prepare rosters, continue drafts and review submitted attendance.</p><p>{data?.organization.name} {data && `· Dates use ${data.timeZone}`}</p></div><button className="secondary-button" disabled={loading} onClick={() => setRefresh((n) => n + 1)}>Refresh</button></div>
    {data && !loading && !error && <><div className="attendance-workspace-summary" aria-label="Attendance summary">
      <button className="panel" onClick={() => update({ attention: 'NEEDS_ATTENTION', attendanceState: 'ALL' })}><strong>{data.summary.needsAttentionCount}</strong><span>Needs attention</span></button>
      <button className="panel" onClick={() => update({ attendanceState: 'DRAFT', attention: 'ALL' })}><strong>{data.summary.draftCount}</strong><span>Draft</span></button>
      <button className="panel" onClick={() => update({ attendanceState: 'SUBMITTED', attention: 'ALL' })}><strong>{data.summary.submittedCount}</strong><span>Submitted</span></button>
    </div><p className="attendance-workspace-note">Counts cover all filtered results. Needs attention includes overdue drafts and is not an additional total.</p></>}
    <section className="panel attendance-workspace-filters" aria-label="Attendance filters">
      <div className="attendance-date-presets">{(['today', 'week', 'last7'] as const).map((value) => <button className="secondary-button" key={value} disabled={!data} onClick={() => preset(value)}>{value === 'today' ? 'Today' : value === 'week' ? 'This week' : 'Last seven days'}</button>)}</div>
      <label>From date<input aria-label="From date" type="date" value={range.fromDate} onChange={(e) => update({ ...range, fromDate: e.target.value })} /></label>
      <label>To date<input aria-label="To date" type="date" value={range.toDate} onChange={(e) => update({ ...range, toDate: e.target.value })} /></label>
      <LookupSelect<{ id: string; name: string }> endpoint="/class-groups/lookup" label="Class group" status="ALL" value={query.classGroupId} selectedOption={group?.id === query.classGroupId ? group : data?.selectedClassGroup} onChange={(id, option) => { setGroup(option); update({ classGroupId: id }); }} renderOption={(item) => item.name} />
      <label>Attendance state<select aria-label="Attendance state" value={query.attendanceState} onChange={(e) => update({ attendanceState: e.target.value })}>{['ALL', 'NOT_STARTED', 'DRAFT', 'SUBMITTED'].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Source<select aria-label="Source" value={query.entryType} onChange={(e) => update({ entryType: e.target.value })}>{['ALL', 'PERSISTED', 'PROJECTED'].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Scheduling state<select aria-label="Scheduling state" value={query.scheduleStatus} onChange={(e) => update({ scheduleStatus: e.target.value })}>{['ALL', 'SCHEDULED', 'COMPLETED', 'CANCELLED'].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Attention<select aria-label="Attention" value={query.attention} onChange={(e) => update({ attention: e.target.value })}><option value="ALL">All</option><option value="NEEDS_ATTENTION">Needs attention</option></select></label>
      <button className="secondary-button" onClick={() => { setGroup(null); update({ classGroupId: '', attendanceState: 'ALL', entryType: 'ALL', attention: 'ALL', scheduleStatus: 'ALL' }); }}>Clear filters</button>
      <small>Choose up to 31 calendar days. Projected classes are not overdue attendance.</small>
    </section>
    {loading && <p role="status">Loading attendance workspace…</p>}
    {error && <div role="alert" className="form-error">{error} <button className="secondary-button" onClick={() => setRefresh((n) => n + 1)}>Retry</button></div>}
    {!loading && !error && data && <>
      <p className="attendance-workspace-note">Last updated {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: data.timeZone }).format(new Date(data.asOf))} · {data.timeZone}</p>
      {data.diagnostics.length > 0 && <details className="panel attendance-workspace-notices"><summary>{data.diagnostics.length} scheduling notices</summary><ul>{data.diagnostics.map((item, index) => <li key={`${item.reasonCode}:${index}`}>{item.occurrenceDate} · {item.message} <Link href={`/class-groups/${item.classGroupId}`}>View group</Link></li>)}</ul></details>}
      {data.entries.length === 0 ? <div className="panel attendance-workspace-empty">No classes match these dates and filters.</div> : <div className="attendance-workspace-list" aria-label="Classes for attendance">{data.entries.map((entry) => <article className="panel attendance-workspace-row" key={entry.id}>
        <div><Link href={`/class-groups/${entry.classGroup.id}`}><strong>{entry.classGroup.name}</strong></Link><p>{entry.sessionDate} · {entry.startTime}–{entry.endTime} · {entry.timeZone}</p><p>{entry.instructor.name}</p>{entry.timeZone !== data.timeZone && <small>Effective timezone differs from reporting timezone ({data.timeZone}).</small>}</div>
        <div><span className="status-pill">{label(entry.scheduleStatus)}</span><p>{entry.entryType === 'PROJECTED' ? 'Projected · Not saved' : label(entry.attendanceState ?? 'NOT_STARTED')} · {label(entry.timing)}</p>{entry.needsAttention && <strong className="attendance-workspace-attention">{entry.attendanceState === 'DRAFT' ? 'Needs attention' : 'Needs attendance'}</strong>}<p>{entry.totalCount === null ? 'Roster not initialized' : `${entry.markedCount} of ${entry.totalCount} marked`}</p></div>
        <div className="attendance-workspace-actions">{entry.action === 'MATERIALIZE' ? <button className="primary-button" onClick={() => { materialization.reset(); setSelected(entry); }}>Take Attendance</button> : entry.action === 'VIEW_SESSION' ? null : <Link className="primary-button" href={`/class-sessions/${entry.sessionId}/attendance`}>{entry.action === 'CONTINUE' ? 'Continue' : entry.action === 'VIEW_ATTENDANCE' ? 'View Attendance' : 'Take Attendance'}</Link>}
          {entry.sessionId && <Link className="secondary-button" href={sessionLink(entry.sessionId)}>View Session</Link>}
          {entry.replacementSessionId && <Link href={sessionLink(entry.replacementSessionId)}>View replacement</Link>}
          {entry.rescheduledFromSessionId && <Link href={sessionLink(entry.rescheduledFromSessionId)}>View original</Link>}
        </div>
      </article>)}</div>}
      <DirectoryPagination pagination={data.pagination} onPageChange={(page) => update({ page }, false)} onPageSizeChange={(pageSize) => update({ pageSize })} />
    </>}
    <dialog ref={dialog} className="attendance-workspace-dialog" aria-labelledby="session-dialog-title" onCancel={(event) => { if (materialization.busy) event.preventDefault(); else setSelected(null); }}>
      {selected && <OccurrenceAttendanceConfirmation description={`${selected.classGroup.name} · ${selected.sessionDate} · ${selected.startTime}–${selected.endTime} · ${selected.timeZone}`} busy={materialization.busy} error={materialization.error} needsRefresh={materialization.needsRefresh} onBack={() => setSelected(null)} refreshLabel="Refresh workspace" onRefresh={() => { setSelected(null); setRefresh((n) => n + 1); }} onConfirm={() => { if (selected.materialization) void materialization.confirm(selected.materialization); }} />}
    </dialog>
  </ManagementShell>;
}
