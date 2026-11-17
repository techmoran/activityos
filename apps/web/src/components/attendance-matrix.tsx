'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ManagementShell } from './management-shell';
import { AttendanceNavigation } from './attendance-navigation';
import { LookupSelect } from './lookup-select';
import { DirectoryPagination } from './directory-pagination';
import { apiRequest } from '@/lib/management-api';
import { loadAttendanceMatrix, type AttendanceMatrix, type MatrixState } from '@/lib/attendance-matrix-api';
import { matrixPeriodRange, useMatrixQuery, type MatrixPeriod } from '@/lib/attendance-matrix-query';

const labels: Record<MatrixState, string> = { PRESENT: 'Present', ABSENT: 'Absent', LATE: 'Late', EXCUSED: 'Excused', UNMARKED: 'Unmarked', NOT_ENROLLED: 'Not Enrolled', NEEDS_REVIEW: 'Needs review' };
export function AttendanceMatrixPage() {
  const [query, update] = useMatrixQuery();
  const [org, setOrg] = useState<{ timezone: string } | null>(null);
  const [orgError, setOrgError] = useState('');
  const [group, setGroup] = useState<{ id: string; name: string } | null>(null);
  const [result, setResult] = useState<{ key: string; data: AttendanceMatrix } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<{ timezone: string }>('/organization', { signal: abort.signal }).then(data => { if (!abort.signal.aborted) { setOrg(data); setOrgError(''); } })
      .catch(e => { if (!abort.signal.aborted) setOrgError(e instanceof Error ? e.message : 'Could not load organization timezone.'); });
    return () => abort.abort();
  }, [refresh]);
  const today = org ? new Intl.DateTimeFormat('sv-SE', { timeZone: org.timezone }).format(new Date()) : '';
  const range = query.period === 'custom' ? { fromDate: query.fromDate, toDate: query.toDate } : today ? matrixPeriodRange(query.period, today) : { fromDate: '', toDate: '' };
  const params = new URLSearchParams({ classGroupId: query.classGroupId, ...range, page: String(query.page), pageSize: String(query.pageSize) });
  const requestKey = `${params}&refresh=${refresh}`;
  const ready = !!org && !!query.classGroupId && !!range.fromDate && !!range.toDate;
  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    const search = new URLSearchParams(requestKey); search.delete('refresh');
    loadAttendanceMatrix(search, abort.signal).then(data => {
      if (abort.signal.aborted) return;
      if (data.pagination.page !== query.page) { update({ page: data.pagination.page }, false); return; }
      setResult({ key: requestKey, data }); setFailure(null);
    }).catch(e => { if (!abort.signal.aborted) setFailure({ key: requestKey, message: e instanceof Error ? e.message : 'Could not load attendance.' }); });
    return () => abort.abort();
  }, [ready, requestKey, query.page, update]);
  const data = ready && result?.key === requestKey ? result.data : null;
  const error = orgError || (ready && failure?.key === requestKey ? failure.message : '');
  return <ManagementShell active="attendance" title="Attendance">
    <AttendanceNavigation active="matrix" />
    <section className="welcome-row"><div><h1>Student attendance</h1><p>Select a Class Group and period to view historical attendance.</p></div></section>
    <section className="panel attendance-matrix-controls" aria-label="Attendance report selection">
      <LookupSelect<{ id: string; name: string }> endpoint="/class-groups/lookup" label="Class Group" status="ALL" value={query.classGroupId}
        selectedOption={group?.id === query.classGroupId ? group : data?.classGroup} onChange={(id, option) => { setGroup(option); update({ classGroupId: id }); }} renderOption={g => g.name} />
      <label>Period<select aria-label="Period" value={query.period} onChange={e => {
        const period = e.target.value as MatrixPeriod;
        update({ period, ...(period === 'custom' ? range : { fromDate: '', toDate: '' }) });
      }}><option value="last30">Last 30 days</option><option value="month">This month</option><option value="previousMonth">Previous month</option><option value="custom">Custom range</option></select></label>
      {query.period === 'custom' && <><label>From date<input aria-label="From date" type="date" value={range.fromDate} onChange={e => update({ fromDate: e.target.value })} /></label><label>To date<input aria-label="To date" type="date" value={range.toDate} onChange={e => update({ toDate: e.target.value })} /></label></>}
    </section>
    {error && <div role="alert" className="form-error">{error} <button type="button" onClick={() => setRefresh(n => n+1)}>Retry</button></div>}
    {!query.classGroupId && <p className="panel attendance-matrix-message">Select a Class Group to view attendance.</p>}
    {query.classGroupId && !error && !ready && <p role="status">{org ? 'Choose both dates for the custom range.' : 'Loading organization timezone…'}</p>}
    {ready && !data && !error && <p role="status">Loading student attendance…</p>}
    {data && !error && <>
      <p>{data.classGroup.name} · {data.range.fromDate}–{data.range.toDate} · {data.reportingTimezone}</p>
      {!data.columns.length ? <p className="panel attendance-matrix-message">No saved sessions for this class in this period.</p> : <>
        {!data.summary.submittedSessions && <p className="attendance-notice">Sessions exist, but no attendance has been submitted. Draft and unmarked states are shown; official percentages are unavailable.</p>}
        {!!data.summary.submittedSessions && !data.summary.officialSessions && <p className="attendance-notice">No ended, noncancelled sessions have submitted attendance. Future submissions are excluded until the session ends.</p>}
        {!data.rows.length && <p className="panel attendance-matrix-message">No students were eligible at these session times and no saved participation exists.</p>}
        {data.diagnostics.length > 0 && <div role="alert" className="form-error"><strong>Historical records need review.</strong><p>Saved marks and enrollment identities are preserved. Affected percentages may be unavailable.</p><ul>{[...new Set(data.diagnostics.map(d => d.message))].map(message => <li key={message}>{message}</li>)}</ul></div>}
        <div className="attendance-matrix-scroll" role="region" aria-label="Student attendance matrix" tabIndex={0}>
          <table className="attendance-matrix-table"><caption>Regular enrollment attendance. Draft and future marks are excluded from official percentages. Make-up participation is shown separately.</caption>
            <thead><tr><th scope="col">Student</th>{data.columns.map(s => <th scope="col" key={s.id}><Link href={`/class-sessions?sessionId=${s.id}`}>{s.reportingDate}<br />{new Intl.DateTimeFormat('en-US',{ timeZone: data.reportingTimezone, hour: 'numeric', minute: '2-digit' }).format(new Date(s.startsAt))}–{new Intl.DateTimeFormat('en-US',{ timeZone: data.reportingTimezone, hour: 'numeric', minute: '2-digit' }).format(new Date(s.endsAt))}</Link><small>{s.status === 'CANCELLED' ? 'Cancelled' : s.sheet?.status === 'SUBMITTED' ? 'Submitted' : s.sheet?.status === 'DRAFT' ? 'Draft' : 'Not initialized'}{s.timing !== 'ENDED' && ' · Future / in progress'}{!s.official && ' · Excluded from rate'}</small></th>)}<th scope="col">Attendance %</th></tr></thead>
            <tbody>{data.rows.map(row => <tr key={row.student.id}><th scope="row">{row.student.firstName} {row.student.lastName}{row.student.status === 'INACTIVE' && <small>Inactive</small>}</th>{row.cells.map(cell => <td key={cell.sessionId}><span className={`attendance-status-badge attendance-status-${cell.state.toLowerCase()}`}>{labels[cell.state]}</span>{cell.needsReview && cell.state !== 'NEEDS_REVIEW' && <small>Needs review · saved evidence retained</small>}{cell.makeUp.map(m => <small key={m.id}>Make-up: {m.status ? labels[m.status as MatrixState] : 'Unmarked'}{!m.active && ' · Inactive history'} · Excluded from regular rate</small>)}</td>)}<td>{row.attendance.percentage === null ? 'N/A' : `${new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(row.attendance.percentage)}%`}<small>{row.attendance.numerator}/{row.attendance.denominator}{!row.attendance.valid && ' · Needs review'}</small></td></tr>)}</tbody>
          </table>
        </div>
        <DirectoryPagination pagination={data.pagination} onPageChange={page => update({ page }, false)} onPageSizeChange={pageSize => update({ pageSize })} />
      </>}
      <p className="attendance-workspace-note">Attendance % = 100 × (Present + Late) / (Present + Late + Absent), using ended, submitted, noncancelled sessions only. Excused, Unmarked and Not Enrolled do not contribute. No denominator means N/A.</p>
      <p className="attendance-workspace-note" aria-label="Attendance legend">Present · Absent · Late · Excused · Unmarked · Not Enrolled · Needs review. Mark and submit attendance in Calendar session details.</p>
    </>}
  </ManagementShell>;
}
