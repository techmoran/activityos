'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ManagementShell } from './management-shell';
import { ReportingNavigation } from './reporting-navigation';
import { DirectoryPagination } from './directory-pagination';
import { LookupSelect } from './lookup-select';
import { apiRequest } from '@/lib/management-api';
import { reportRequest, reportRate, type ReportMetrics, type ReportSummary, type GroupReports, type TrendReports, type StudentReport } from '@/lib/attendance-reports-api';
import { reportDatePreset, useAttendanceReportQuery } from '@/lib/attendance-reports-query';

type CatalogStudent = { id: string; firstName: string; lastName: string; status?: string };
type Reports = { summary: ReportSummary; groups: GroupReports; trends: TrendReports; student: StudentReport | null };
function Breakdown({ metrics }: { metrics: ReportMetrics }) {
  return <dl className="report-breakdown"><div><dt>Present</dt><dd>{metrics.presentCount}</dd></div><div><dt>Late</dt><dd>{metrics.lateCount}</dd></div><div><dt>Absent</dt><dd>{metrics.absentCount}</dd></div><div><dt>Excused</dt><dd>{metrics.excusedCount}</dd></div></dl>;
}
function Diagnostics({ metrics }: { metrics: ReportMetrics }) {
  return metrics.diagnostics.length ? <div role="alert" className="form-error">{metrics.diagnostics.map((d) => <p key={d.code}>{d.message} {d.sheetCount} sheet(s), {d.unmarkedCount} unmarked record(s).</p>)}</div> : null;
}
export function AttendanceReports() {
  const [query, update] = useAttendanceReportQuery();
  const [organization, setOrganization] = useState<{ id: string; name: string; timezone: string } | null>(null);
  const [catalogError,setCatalogError] = useState(''), [error,setError] = useState(''), [loading,setLoading] = useState(true), [refresh,setRefresh] = useState(0);
  const [data,setData] = useState<Reports | null>(null), [selectedGroup,setSelectedGroup] = useState<{ id: string; name: string } | null>(null), [selectedStudent,setSelectedStudent] = useState<CatalogStudent | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<{ id: string; name: string; timezone: string }>('/organization',{ signal: abort.signal }).then((org) => {
      if (!abort.signal.aborted) { setOrganization(org); setCatalogError(''); }
    }).catch((cause: unknown) => { if (!abort.signal.aborted) setCatalogError(cause instanceof Error ? cause.message : 'Could not load organization.'); });
    return () => abort.abort();
  }, [refresh]);
  const today = organization ? new Intl.DateTimeFormat('sv-SE',{ timeZone: organization.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()) : '';
  const defaults = today ? reportDatePreset('last30',today) : { fromDate: '', toDate: '' };
  const fromDate = query.fromDate || defaults.fromDate, toDate = query.toDate || defaults.toDate;
  const timezone = organization?.timezone ?? '';
  useEffect(() => {
    if (!timezone || !fromDate || !toDate) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true); setError('');
      const params = new URLSearchParams({ fromDate,toDate }); if (query.classGroupId) params.set('classGroupId',query.classGroupId);
      if (query.instructorId) params.set('instructorId',query.instructorId);
      if (query.studentId) params.set('studentId',query.studentId);
      const groupParams = new URLSearchParams(params); groupParams.set('page',String(query.groupPage)); groupParams.set('pageSize',String(query.pageSize));
      const trendParams = new URLSearchParams(params); trendParams.set('grouping',query.grouping);
      const historyParams = new URLSearchParams(params); historyParams.set('page',String(query.studentPage)); historyParams.set('pageSize',String(query.pageSize));
      Promise.all([
        reportRequest<ReportSummary>('/attendance/reports/summary',params,abort.signal),
        reportRequest<GroupReports>('/attendance/reports/class-groups',groupParams,abort.signal),
        reportRequest<TrendReports>('/attendance/reports/trends',trendParams,abort.signal),
        query.studentId ? reportRequest<StudentReport>(`/students/${encodeURIComponent(query.studentId)}/attendance/history`,historyParams,abort.signal) : Promise.resolve(null)
      ]).then(([summary,groups,trends,student]) => {
        if (abort.signal.aborted) return;
        setData({ summary,groups,trends,student });
        const patch: { groupPage?: number; studentPage?: number } = {};
        if (groups.pagination.page !== query.groupPage) patch.groupPage = groups.pagination.page;
        if (student && student.pagination.page !== query.studentPage) patch.studentPage = student.pagination.page;
        if (Object.keys(patch).length) update(patch,false);
      }).catch((cause: unknown) => { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load attendance reports.'); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    },0);
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [fromDate,toDate,query.classGroupId,query.instructorId,query.studentId,query.groupPage,query.studentPage,query.pageSize,query.grouping,timezone,refresh,update]);
  const workspaceFrom = data ? [data.summary.range.fromDate,new Date(Date.parse(`${data.summary.range.toDate}T00:00:00Z`)-30*86400000).toISOString().slice(0,10)].sort().at(-1)! : '';
  return <ManagementShell active="reporting" title="Attendance reports">
    <ReportingNavigation active="attendance" />
    <section className="welcome-row"><div><div className="eyebrow">ATTENDANCE INSIGHTS</div><h1>Attendance reports</h1><p>Historical attendance and submission completion.</p></div><button className="secondary-button" disabled={loading && !catalogError} onClick={() => setRefresh((n)=>n+1)}>Refresh reports</button></section>
    <p className="attendance-workspace-note">Official rates use ended, noncancelled sessions with submitted attendance. Regular rates count present and late marks. Reports show the current submitted snapshot. Replacement attendance is reported separately.</p>
    <section className="panel attendance-workspace-filters" aria-label="Report filters">
      <div className="attendance-date-presets">{(['last30','month','year'] as const).map((value)=><button className="secondary-button" key={value} disabled={!today} onClick={()=>update(reportDatePreset(value,today))}>{value==='last30'?'Last 30 days':value==='month'?'This month':'This year'}</button>)}</div>
      <label>From date<input type="date" aria-label="From date" value={fromDate} onChange={(e)=>update({ fromDate:e.target.value,toDate })} /></label><label>To date<input type="date" aria-label="To date" value={toDate} onChange={(e)=>update({ fromDate,toDate:e.target.value })} /></label>
      <LookupSelect<{ id: string; name: string }> endpoint="/class-groups/lookup" label="Class group" status="ALL" value={query.classGroupId} selectedOption={selectedGroup?.id===query.classGroupId?selectedGroup:data?.summary.selectedClassGroup} onChange={(id,group)=>{ setSelectedGroup(group);update({ classGroupId:id }); }} renderOption={(group)=>group.name} />
      <LookupSelect<CatalogStudent> endpoint="/students/lookup" label="Student" status="ALL" value={query.studentId} selectedOption={selectedStudent?.id===query.studentId?selectedStudent:data?.student?.student} onChange={(id,student)=>{setSelectedStudent(student);update({studentId:id,studentPage:1},false);}} renderOption={(student)=>`${student.firstName} ${student.lastName}${student.status==='INACTIVE'?' · Inactive':''}`} />
      <LookupSelect<CatalogStudent> endpoint="/instructors/lookup" label="Instructor" status="ALL" value={query.instructorId} onChange={id=>update({instructorId:id})} renderOption={item=>item.firstName + ' ' + item.lastName}/>
      <label>Trend grouping<select aria-label="Trend grouping" value={query.grouping} onChange={(e)=>update({ grouping:e.target.value as 'week'|'month' },false)}><option value="week">Weekly</option><option value="month">Monthly</option></select></label>
      <button className="secondary-button" onClick={()=>{ setSelectedGroup(null);setSelectedStudent(null);update({ classGroupId:'',studentId:'',instructorId:'' }); }}>Clear filters</button>
      <small>{organization ? `${organization.name} · Reporting timezone: ${organization.timezone}` : 'Loading reporting timezone…'} · Maximum 366 inclusive days.</small>
    </section>
    {(catalogError||error) && <div className="form-error" role="alert">{catalogError||error} <button className="secondary-button" onClick={()=>setRefresh((n)=>n+1)}>Retry reports</button></div>}
    {loading&&!catalogError&&!error&&<p role="status">Loading attendance reports…</p>}
    {!loading&&!error&&!catalogError&&data&&<>
      <p className="attendance-workspace-note">{data.summary.range.fromDate}–{data.summary.range.toDate} · {data.summary.reportingTimezone} · Updated {new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:data.summary.reportingTimezone}).format(new Date(data.summary.asOf))}</p>
      <Diagnostics metrics={data.summary} />
      <section className="attendance-report-kpis" aria-label="Report summary">
        <div className="panel"><h2>Attendance rate</h2><strong>{reportRate(data.summary.attendance)}</strong><p>{data.summary.attendance.numerator} attended / {data.summary.attendance.denominator} counted</p><small>Excused records excluded from denominator.</small></div>
        <div className="panel"><h2>Submission completion</h2><strong>{reportRate(data.summary.submissionCompletion)}</strong><p>{data.summary.submissionCompletion.numerator} submitted / {data.summary.submissionCompletion.denominator} due sessions</p></div>
        <div className="panel"><h2>Needs attendance</h2><strong>{data.summary.sessionsRequiringAttendance}</strong><p>Ended sessions without submitted attendance.</p><Link href={`/attendance/operations?fromDate=${workspaceFrom}&toDate=${data.summary.range.toDate}&attention=NEEDS_ATTENTION${query.classGroupId?`&classGroupId=${encodeURIComponent(query.classGroupId)}`:''}`}>Open workspace</Link><small>Shows up to the last 31 days of this reporting period.</small></div>
      </section>
      <Breakdown metrics={data.summary} />
      {data.summary.makeUpAttendance && <p className="attendance-workspace-note">Submitted replacement attendance · {data.summary.makeUpAttendance.presentCount} present · {data.summary.makeUpAttendance.lateCount} late · {data.summary.makeUpAttendance.absentCount} absent · {data.summary.makeUpAttendance.excusedCount} excused.</p>}
      <p className="attendance-workspace-note">{data.summary.totalAttendanceRecords} official roster records · {data.summary.submittedSessions} submitted sessions overall · Excluded: {data.summary.cancelledSubmittedSessions} cancelled submitted session(s), {data.summary.earlySubmittedSessions} early submitted session(s).</p>
      <section className="panel attendance-report-panel"><h2>Class-group comparison</h2>{data.groups.items.length===0?<p>No persisted sessions in this reporting period.</p>:<div className="attendance-report-table" tabIndex={0} role="region" aria-label="Class-group comparison table"><table><caption>Current group names; all matching historical groups included</caption><thead><tr><th scope="col">Class group</th><th scope="col">Due</th><th scope="col">Submitted due</th><th scope="col">Completion</th><th scope="col">Present</th><th scope="col">Late</th><th scope="col">Absent</th><th scope="col">Excused</th><th scope="col">Attendance rate</th></tr></thead><tbody>{data.groups.items.map((group)=><tr key={group.id}><th scope="row"><Link href={`/class-groups/${group.id}`}>{group.name}</Link></th><td>{group.dueSessions}</td><td>{group.submittedDueSessions}</td><td>{reportRate(group.submissionCompletion)}</td><td>{group.presentCount}</td><td>{group.lateCount}</td><td>{group.absentCount}</td><td>{group.excusedCount}</td><td>{reportRate(group.attendance)}{!group.attendance.valid&&' · Check data'}</td></tr>)}</tbody></table></div>}<DirectoryPagination pagination={data.groups.pagination} onPageChange={(groupPage)=>update({ groupPage },false)} onPageSizeChange={(pageSize)=>update({ pageSize })} /></section>
      <section className="panel attendance-report-panel"><h2>Attendance trend</h2><div className="attendance-report-table" tabIndex={0} role="region" aria-label="Attendance trend table"><table><caption>{query.grouping==='week'?'Weekly':'Monthly'} counts · First and last periods are clipped to the selected dates</caption><thead><tr><th scope="col">Reporting period</th><th scope="col">Present</th><th scope="col">Late</th><th scope="col">Absent</th><th scope="col">Excused</th><th scope="col">Attendance rate</th></tr></thead><tbody>{data.trends.buckets.map((bucket)=><tr key={bucket.bucketStart}><th scope="row">{bucket.rangeStart}–{bucket.rangeEnd}</th><td>{bucket.presentCount}</td><td>{bucket.lateCount}</td><td>{bucket.absentCount}</td><td>{bucket.excusedCount}</td><td>{reportRate(bucket.attendance)}</td></tr>)}</tbody></table></div></section>
      <section className="panel attendance-report-panel"><h2>Student attendance history</h2>
        {!data.student?<p>Select a student to inspect saved attendance, including inactive students.</p>:<><h3>{data.student.student.firstName} {data.student.student.lastName} · {data.student.student.status}</h3><p>Attendance rate: {reportRate(data.student.summary.attendance)} ({data.student.summary.attendance.numerator}/{data.student.summary.attendance.denominator})</p><p className="attendance-workspace-note">Saved rosters only. Missing attendance records are not inferred absences.</p><Diagnostics metrics={data.student.summary}/><Breakdown metrics={data.student.summary}/>
          {data.student.entries.length===0?<p>No saved attendance records for this student in the selected period.</p>:<div className="attendance-report-history">{data.student.entries.map((entry)=><article key={entry.recordId}><div><strong>{entry.classGroupName}</strong><p>{entry.sessionDate} · {entry.startTime}–{entry.endTime} · {entry.timeZone}</p>{entry.timeZone!==data.summary.reportingTimezone&&<small>Reporting date: {new Intl.DateTimeFormat('sv-SE',{timeZone:data.summary.reportingTimezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(entry.startsAt))} ({data.summary.reportingTimezone})</small>}<p>{entry.attendanceStatus??'UNMARKED'} · {entry.sheetStatus} · {entry.sessionStatus}{!entry.official?' · Excluded from official rate':''}</p><small>Enrollment {entry.enrollmentId} · {entry.origin}</small></div><div className="attendance-workspace-actions"><Link className="secondary-button" href={`/class-sessions/${entry.sessionId}/attendance`}>View attendance</Link>{entry.makeUpSessionId&&<Link href={`/class-sessions?sessionId=${entry.makeUpSessionId}`}>View make-up class</Link>}{entry.replacementSessionId&&<Link href={`/class-sessions?sessionId=${entry.replacementSessionId}`}>View replacement</Link>}{entry.rescheduledFromSessionId&&<Link href={`/class-sessions?sessionId=${entry.rescheduledFromSessionId}`}>View original</Link>}</div></article>)}</div>}
          <DirectoryPagination pagination={data.student.pagination} onPageChange={(studentPage)=>update({studentPage},false)} onPageSizeChange={(pageSize)=>update({pageSize})}/></>}
      </section>
    </>}
  </ManagementShell>;
}
