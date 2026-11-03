'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, List, LoaderCircle, Plus, RefreshCw, X } from 'lucide-react';
import { ManagementShell } from './management-shell';
import { ApiError, apiRequest, jsonBody, type ClassGroup, type Instructor } from '@/lib/management-api';

type SessionStatus = 'SCHEDULED' | 'CANCELLED' | 'COMPLETED' | 'PROJECTED';
type Session = {
  id: string; entryType: 'PERSISTED'; classGroupId: string; instructorId: string; sessionDate: string;
  startTime: string; endTime: string; timeZone: string; startsAt: string; endsAt: string;
  status: SessionStatus; cancellationReason: string | null;
  classGroup: { id: string; name: string; status: string };
  instructor: { id: string; firstName: string; lastName: string; status: string };
  recurringSchedule?: { id: string; dayOfWeek: number; startTime: string; endTime: string } | null;
  rescheduledFrom?: { id: string; sessionDate: string } | null;
  rescheduledTo?: { id: string; sessionDate: string } | null;
  history?: { id: string; changeType: string; changedAt: string }[];
};
type ProjectedOccurrence = {
  id: string; entryType: 'PROJECTED'; scheduleId: string; classGroupId: string; instructorId: string;
  sessionDate: string; startTime: string; endTime: string; timeZone: string; status: 'PROJECTED'; dstAmbiguous: boolean;
  classGroup: { id: string; name: string; status: string };
  instructor: { id: string; firstName: string; lastName: string; status: string };
};
type CalendarEntry = Session | ProjectedOccurrence;
type CalendarResponse = {
  timeZone: string;
  entries: CalendarEntry[];
  skippedOccurrences: { scheduleId: string; classGroupId: string; classGroupName: string; sessionDate: string; startTime: string; endTime: string; reason: string }[];
};
type GenerationResult = {
  classGroupId: string; scheduleId: string; fromDate: string; toDate: string; timeZone: string;
  createdCount: number; alreadyExistingCount: number; skippedCount: number; dstAmbiguityCount: number;
  dstResolvedCount: number; conflictCount: number;
  createdSessions: { id: string; sessionDate: string; startTime: string; endTime: string }[];
  skippedOccurrences: { sessionDate: string; startTime: string; endTime: string; reason: string; affectedLocalTimes?: string[] }[];
  conflicts: { sessionDate: string; type: string; conflictingClassGroupName: string; startTime: string; endTime: string }[];
};
type View = 'week' | 'list';
type Dialog = 'create' | 'edit' | 'reschedule' | 'cancel' | 'generate' | 'details' | 'projection-details' | null;

const EMPTY_FORM = { sessionDate: '', startTime: '17:00', endTime: '18:00', classGroupId: '', instructorId: '', ambiguousTimeResolution: '' };

function localDateInZone(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function shiftDate(value: string, amount: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
function mondayOf(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString().slice(0, 10);
}
function dateLabel(value: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}
function timeLabel(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' }).format(new Date(Date.UTC(2020, 0, 1, hour, minute)));
}
function errorText(error: unknown) {
  return error instanceof ApiError || error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
function weekDates(start: string) { return Array.from({ length: 7 }, (_, index) => shiftDate(start, index)); }
function minuteOfDay(value: string) { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; }
function humanReason(value: string) {
  return value.replaceAll('_', ' ').toLowerCase().replace(/^./, (character) => character.toUpperCase());
}

function layoutOverlaps(sessions: CalendarEntry[]) {
  const sorted = [...sessions].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime));
  const laneEnds: number[] = [];
  const placed = sorted.map((session) => {
    const start = minuteOfDay(session.startTime);
    const end = minuteOfDay(session.endTime);
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    return { session, lane, start, end };
  });
  return placed.map((item) => ({ ...item, laneCount: laneEnds.length }));
}

export function ClassSessionsCalendar() {
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [timeZone, setTimeZone] = useState('America/Los_Angeles');
  const [weekStart, setWeekStart] = useState('');
  const [view, setView] = useState<View>('week');
  const [sessions, setSessions] = useState<CalendarEntry[]>([]);
  const [skippedOccurrences, setSkippedOccurrences] = useState<CalendarResponse['skippedOccurrences']>([]);
  const [loading, setLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [classGroupFilter, setClassGroupFilter] = useState('');
  const [instructorFilter, setInstructorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selected, setSelected] = useState<Session | null>(null);
  const [selectedProjection, setSelectedProjection] = useState<ProjectedOccurrence | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [cancelReason, setCancelReason] = useState('');
  const [generationGroupId, setGenerationGroupId] = useState('');
  const [generationScheduleId, setGenerationScheduleId] = useState('');
  const [generationFrom, setGenerationFrom] = useState('');
  const [generationTo, setGenerationTo] = useState('');
  const [generationResolution, setGenerationResolution] = useState('');
  const [generationResult, setGenerationResult] = useState<GenerationResult | null>(null);

  const dates = useMemo(() => weekStart ? weekDates(weekStart) : [], [weekStart]);
  const weekEnd = dates[6] ?? '';
  const visibleInstructors = instructors.filter((instructor) => instructor.status === 'ACTIVE' || instructor.id === selected?.instructorId);
  const selectedGroup = groups.find((group) => group.id === generationGroupId);
  const generationSchedules = selectedGroup?.recurringSchedules ?? [];

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const [groupResult, instructorResult, organization] = await Promise.all([
        apiRequest<ClassGroup[]>('/class-groups?status=ALL'),
        apiRequest<Instructor[]>('/instructors?status=ALL'),
        apiRequest<{ id: string; name: string; timezone: string }>('/organization')
      ]);
      setGroups(groupResult);
      setInstructors(instructorResult);
      const zone = organization.timezone;
      setTimeZone(zone);
      setWeekStart((current) => current || mondayOf(localDateInZone(zone)));
      const today = localDateInZone(zone);
      setGenerationFrom(today);
      setGenerationTo(shiftDate(today, 55));
    } catch (loadError) { setError(errorText(loadError)); }
    finally { setCatalogLoading(false); }
  }, []);

  const loadSessions = useCallback(async () => {
    if (!weekStart) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ fromDate: weekStart, toDate: weekEnd });
      if (classGroupFilter) params.set('classGroupId', classGroupFilter);
      if (instructorFilter) params.set('instructorId', instructorFilter);
      if (statusFilter) params.set('status', statusFilter);
      const result = await apiRequest<CalendarResponse>(`/class-sessions/calendar?${params.toString()}`);
      setSessions(result.entries);
      setSkippedOccurrences(result.skippedOccurrences);
      setTimeZone(result.timeZone);
    } catch (loadError) { setError(errorText(loadError)); }
    finally { setLoading(false); }
  }, [weekStart, weekEnd, classGroupFilter, instructorFilter, statusFilter]);

  useEffect(() => {
    const task = window.setTimeout(() => { void loadCatalog(); }, 0);
    return () => window.clearTimeout(task);
  }, [loadCatalog]);
  useEffect(() => {
    const task = window.setTimeout(() => { void loadSessions(); }, 0);
    return () => window.clearTimeout(task);
  }, [loadSessions]);

  function openCreate() {
    const today = localDateInZone(timeZone);
    const firstGroup = groups.find((group) => group.status === 'ACTIVE');
    setSelected(null);
    setForm({ ...EMPTY_FORM, sessionDate: today, classGroupId: firstGroup?.id ?? '', instructorId: firstGroup?.instructorId ?? '' });
    setError(''); setSuccess(''); setDialog('create');
  }
  async function openDetails(session: Session) {
    setSelected(session); setError(''); setSuccess(''); setDialog('details');
    try { setSelected({ ...await apiRequest<Omit<Session, 'entryType'>>(`/class-sessions/${session.id}`), entryType: 'PERSISTED' }); }
    catch (detailError) { setError(errorText(detailError)); }
  }
  async function openEntryDetails(entry: CalendarEntry) {
    if (entry.entryType === 'PROJECTED') {
      setSelected(null); setSelectedProjection(entry); setError(''); setSuccess(''); setDialog('projection-details');
      return;
    }
    setSelectedProjection(null);
    await openDetails(entry);
  }
  function openSessionForm(mode: 'edit' | 'reschedule') {
    if (!selected) return;
    setForm({ sessionDate: selected.sessionDate, startTime: selected.startTime, endTime: selected.endTime, classGroupId: selected.classGroupId, instructorId: selected.instructorId, ambiguousTimeResolution: '' });
    setError(''); setSuccess(''); setDialog(mode);
  }
  function changeForm(key: keyof typeof EMPTY_FORM, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveSession(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      const body = { sessionDate: form.sessionDate, startTime: form.startTime, endTime: form.endTime, instructorId: form.instructorId, ...(form.ambiguousTimeResolution ? { ambiguousTimeResolution: form.ambiguousTimeResolution } : {}) };
      if (dialog === 'create') {
        await apiRequest<Session>('/class-sessions', { method: 'POST', ...jsonBody({ ...body, classGroupId: form.classGroupId }) });
      } else if (selected && dialog === 'edit') {
        await apiRequest<Session>(`/class-sessions/${selected.id}`, { method: 'PATCH', ...jsonBody(body) });
      } else if (selected && dialog === 'reschedule') {
        await apiRequest<{ original: Session; replacement: Session }>(`/class-sessions/${selected.id}/reschedule`, { method: 'POST', ...jsonBody(body) });
      }
      setSuccess(dialog === 'reschedule' ? 'Replacement session created.' : 'Session saved.');
      setDialog(null); setSelected(null); await loadSessions();
    } catch (saveError) { setError(errorText(saveError)); }
    finally { setBusy(false); }
  }

  async function cancelSession(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true); setError('');
    try {
      await apiRequest<Session>(`/class-sessions/${selected.id}/cancel`, { method: 'POST', ...jsonBody({ reason: cancelReason }) });
      setSuccess('Session cancelled.'); setDialog(null); setSelected(null); await loadSessions();
    } catch (cancelError) { setError(errorText(cancelError)); }
    finally { setBusy(false); }
  }

  async function generateSessions(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !generationGroupId || !generationScheduleId) return;
    setBusy(true); setError(''); setSuccess(''); setGenerationResult(null);
    try {
      const result = await apiRequest<GenerationResult>(`/class-groups/${generationGroupId}/schedules/${generationScheduleId}/generate`, {
        method: 'POST', ...jsonBody({ fromDate: generationFrom, toDate: generationTo, ...(generationResolution ? { ambiguousTimeResolution: generationResolution } : {}) })
      });
      setGenerationResult(result);
      setSuccess(`Generation finished: ${result.createdCount} created, ${result.alreadyExistingCount} already existed, ${result.skippedCount} skipped.`);
      await loadSessions();
    } catch (generationError) { setError(errorText(generationError)); }
    finally { setBusy(false); }
  }

  function jumpToToday() { setWeekStart(mondayOf(localDateInZone(timeZone))); }
  function changeWeek(amount: number) { if (weekStart) setWeekStart(shiftDate(weekStart, amount * 7)); }
  const weekTitle = weekStart ? `${dateLabel(weekStart, { month: 'long', day: 'numeric' })} – ${dateLabel(weekEnd, { month: 'long', day: 'numeric', year: 'numeric' })}` : 'Loading week…';

  return <ManagementShell active="sessions" title="Class Sessions">
    <section className="sessions-page">
      <div className="welcome-row sessions-welcome">
        <div><div className="eyebrow"><CalendarDays size={13} /> PROVIDER SCHEDULE</div><h1>Class Sessions</h1><p>Manage upcoming classes in your organization’s local time.</p></div>
        <div className="session-top-actions"><button className="secondary-button" disabled={catalogLoading} onClick={() => { setGenerationResult(null); setError(''); setDialog('generate'); }}><RefreshCw size={15} /> Generate Sessions</button><button className="primary-button" onClick={openCreate}><Plus size={16} /> One-time Session</button></div>
      </div>
      {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
      {success && <div className="session-success" role="status">{success}<button aria-label="Dismiss message" onClick={() => setSuccess('')}><X size={15} /></button></div>}
      <section className="panel sessions-toolbar">
        <div className="session-week-controls"><button className="secondary-button today-button" onClick={jumpToToday}>Today</button><button className="icon-button week-arrow" aria-label="Previous week" onClick={() => changeWeek(-1)}><ChevronLeft size={18} /></button><button className="icon-button week-arrow" aria-label="Next week" onClick={() => changeWeek(1)}><ChevronRight size={18} /></button><h2>{weekTitle}</h2></div>
        <div className="session-view-toggle" role="group" aria-label="Calendar display"><button className={view === 'week' ? 'selected' : ''} onClick={() => setView('week')}><CalendarDays size={14} /> Week</button><button className={view === 'list' ? 'selected' : ''} onClick={() => setView('list')}><List size={14} /> List</button></div>
        <div className="session-filters">
          <label><span>Class group</span><select value={classGroupFilter} onChange={(event) => setClassGroupFilter(event.target.value)}><option value="">All groups</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
          <label><span>Instructor</span><select value={instructorFilter} onChange={(event) => setInstructorFilter(event.target.value)}><option value="">All instructors</option>{instructors.map((instructor) => <option key={instructor.id} value={instructor.id}>{instructor.firstName} {instructor.lastName}</option>)}</select></label>
          <label><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="SCHEDULED">Scheduled</option><option value="CANCELLED">Cancelled</option><option value="COMPLETED">Completed</option></select></label>
        </div>
      </section>
      <div className="session-zone-note"><span className="zone-dot" /> All dates and times shown in <strong>{timeZone}</strong></div>
      {skippedOccurrences.length > 0 && <div className="calendar-dst-warning" role="status"><strong>{skippedOccurrences.length} recurring occurrence{skippedOccurrences.length === 1 ? '' : 's'} not shown because the local time does not exist during the DST change.</strong><ul>{skippedOccurrences.map((item) => <li key={`${item.scheduleId}:${item.sessionDate}`}>{dateLabel(item.sessionDate)} · {item.classGroupName} · {timeLabel(item.startTime)}–{timeLabel(item.endTime)}</li>)}</ul></div>}
      {loading ? <div className="panel session-loading"><LoaderCircle className="spin" size={19} /> Loading calendar…</div> : view === 'week' ? <WeekCalendar dates={dates} sessions={sessions} onOpen={openEntryDetails} /> : <SessionList sessions={sessions} onOpen={openEntryDetails} onEdit={(session) => { setSelected(session); setSelectedProjection(null); setDialog('edit'); setForm({ sessionDate: session.sessionDate, startTime: session.startTime, endTime: session.endTime, classGroupId: session.classGroupId, instructorId: session.instructorId, ambiguousTimeResolution: '' }); }} onCancel={(session) => { setSelected(session); setSelectedProjection(null); setCancelReason(''); setError(''); setDialog('cancel'); }} />}
      <footer className="sessions-footer">{sessions.length} timetable entr{sessions.length === 1 ? 'y' : 'ies'} in this week · Organization timezone: {timeZone}</footer>
    </section>

    {dialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) { setDialog(null); setError(''); } }}>
      <section className="student-modal session-modal" role="dialog" aria-modal="true" aria-labelledby="session-dialog-title">
        <div className="modal-heading"><div className="modal-icon"><CalendarDays size={18} /></div><button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={() => { setDialog(null); setError(''); }}><X size={18} /></button></div>
        {dialog === 'details' && selected && <>
          <div className="modal-intro"><h2 id="session-dialog-title">{selected.classGroup.name}</h2><p>{dateLabel(selected.sessionDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {timeLabel(selected.startTime)}–{timeLabel(selected.endTime)} · {timeZone}</p></div>
          <div className="session-detail-grid"><span>Instructor</span><strong>{selected.instructor.firstName} {selected.instructor.lastName}</strong><span>Status</span><strong><StatusPill status={selected.status} /></strong><span>Session type</span><strong>{selected.recurringSchedule ? 'Recurring schedule' : 'One-time session'}</strong>{selected.cancellationReason && <><span>Cancellation reason</span><strong>{selected.cancellationReason}</strong></>}{selected.rescheduledFrom && <><span>Rescheduled from</span><strong>{dateLabel(selected.rescheduledFrom.sessionDate)}</strong></>}{selected.rescheduledTo && <><span>Replacement session</span><strong>{dateLabel(selected.rescheduledTo.sessionDate)}</strong></>}</div>
          {selected.status === 'SCHEDULED' && <div className="modal-actions"><button className="secondary-button" onClick={() => openSessionForm('edit')}>Edit</button><button className="secondary-button" onClick={() => openSessionForm('reschedule')}>Reschedule</button><button className="secondary-button danger-button" onClick={() => { setCancelReason(''); setDialog('cancel'); }}>Cancel session</button></div>}
        </>}
        {dialog === 'projection-details' && selectedProjection && <>
          <div className="modal-intro"><h2 id="session-dialog-title">Recurring timetable entry</h2><p>{selectedProjection.classGroup.name} · {dateLabel(selectedProjection.sessionDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {timeLabel(selectedProjection.startTime)}–{timeLabel(selectedProjection.endTime)}</p></div>
          <div className="session-detail-grid"><span>Entry</span><strong>Projected from the recurring weekly schedule</strong><span>Instructor</span><strong>{selectedProjection.instructor.firstName} {selectedProjection.instructor.lastName}</strong><span>Timezone</span><strong>{selectedProjection.timeZone}</strong>{selectedProjection.dstAmbiguous && <><span>Daylight saving</span><strong>This local time occurs twice. Choose EARLIER or LATER when generating dated sessions.</strong></>}</div>
          <div className="projection-route-note">This is not a saved ClassSession and cannot be edited or cancelled as a dated session.</div>
          <div className="modal-actions"><Link className="primary-button" href={`/class-groups/${selectedProjection.classGroupId}#recurring-schedules`}>Manage recurring schedule</Link><button className="secondary-button" onClick={() => setDialog(null)}>Close</button></div>
        </>}
        {(dialog === 'create' || dialog === 'edit' || dialog === 'reschedule') && <>
          <div className="modal-intro"><h2 id="session-dialog-title">{dialog === 'create' ? 'Create one-time session' : dialog === 'edit' ? 'Edit session' : 'Reschedule session'}</h2><p>Enter local date and time for {timeZone}. The API resolves timezone and daylight-saving rules.</p></div>
          <form className="management-form session-form" onSubmit={saveSession}>
            {dialog === 'create' && <label>Class group<select required value={form.classGroupId} onChange={(event) => { const group = groups.find((item) => item.id === event.target.value); setForm((current) => ({ ...current, classGroupId: event.target.value, instructorId: group?.instructorId ?? '' })); }}><option value="">Choose a class group</option>{groups.filter((group) => group.status === 'ACTIVE').map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}</select></label>}
            <div className="form-grid"><label>Date<input required type="date" value={form.sessionDate} onChange={(event) => changeForm('sessionDate', event.target.value)} /></label><label>Instructor<select required value={form.instructorId} onChange={(event) => changeForm('instructorId', event.target.value)}><option value="">Choose an instructor</option>{visibleInstructors.map((instructor) => <option value={instructor.id} key={instructor.id}>{instructor.firstName} {instructor.lastName}{instructor.status === 'INACTIVE' ? ' (inactive)' : ''}</option>)}</select></label><label>Starts at<input required type="time" value={form.startTime} onChange={(event) => changeForm('startTime', event.target.value)} /></label><label>Ends at<input required type="time" value={form.endTime} onChange={(event) => changeForm('endTime', event.target.value)} /></label></div>
            <label>DST repeated time<select value={form.ambiguousTimeResolution} onChange={(event) => changeForm('ambiguousTimeResolution', event.target.value)}><option value="">Use backend default; report ambiguous dates</option><option value="EARLIER">Use earlier occurrence</option><option value="LATER">Use later occurrence</option></select><small>Only applies when a local time occurs twice during the autumn clock change.</small></label>
            {error && <div className="form-error" role="alert">{error}</div>}
            <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setDialog(selected ? 'details' : null); setError(''); }}>Cancel</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : dialog === 'reschedule' ? 'Create replacement' : 'Save session'}</button></div>
          </form>
        </>}
        {dialog === 'cancel' && selected && <>
          <div className="modal-intro"><h2 id="session-dialog-title">Cancel session?</h2><p>{selected.classGroup.name} · {dateLabel(selected.sessionDate)} · {timeLabel(selected.startTime)}–{timeLabel(selected.endTime)}</p></div>
          <form className="management-form session-form" onSubmit={cancelSession}><label>Reason<input required maxLength={500} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} /></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => setDialog('details')}>Keep session</button><button className="primary-button danger-primary" disabled={busy}>{busy ? 'Cancelling…' : 'Confirm cancellation'}</button></div></form>
        </>}
        {dialog === 'generate' && <>
          <div className="modal-intro"><h2 id="session-dialog-title">Generate sessions</h2><p>Generate recurring occurrences up to eight weeks ahead. The server uses the organization timezone: <strong>{timeZone}</strong>.</p></div>
          <form className="management-form session-form" onSubmit={generateSessions}>
            <label>Class group<select required value={generationGroupId} onChange={(event) => { const group = groups.find((item) => item.id === event.target.value); setGenerationGroupId(event.target.value); setGenerationScheduleId(group?.recurringSchedules[0]?.id ?? ''); setGenerationResult(null); }}><option value="">Choose a class group</option>{groups.filter((group) => group.status === 'ACTIVE' && group.recurringSchedules.length).map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}</select></label>
            <label>Recurring schedule<select required value={generationScheduleId} onChange={(event) => setGenerationScheduleId(event.target.value)}><option value="">Choose a weekly schedule</option>{generationSchedules.map((schedule) => <option value={schedule.id} key={schedule.id}>{['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][schedule.dayOfWeek]} · {timeLabel(schedule.startTime)}–{timeLabel(schedule.endTime)}</option>)}</select></label>
            <div className="form-grid"><label>Start date<input required type="date" value={generationFrom} onChange={(event) => setGenerationFrom(event.target.value)} /></label><label>End date<input required type="date" value={generationTo} onChange={(event) => setGenerationTo(event.target.value)} /></label></div>
            <label>DST repeated time<select value={generationResolution} onChange={(event) => setGenerationResolution(event.target.value)}><option value="">Report ambiguous occurrences without creating them</option><option value="EARLIER">Resolve using earlier occurrence</option><option value="LATER">Resolve using later occurrence</option></select><small>The backend reports nonexistent local times and conflicts as skipped dates.</small></label>
            {error && <div className="form-error" role="alert">{error}</div>}
            {generationResult && <div className="generation-report" role="status"><strong>Generation results</strong><div className="generation-counts"><span><b>{generationResult.createdCount}</b> created</span><span><b>{generationResult.alreadyExistingCount}</b> already existed</span><span><b>{generationResult.skippedCount}</b> skipped</span><span><b>{generationResult.conflictCount}</b> conflicts</span><span><b>{generationResult.dstAmbiguityCount}</b> ambiguous</span></div>{(generationResult.skippedOccurrences.length > 0 || generationResult.conflicts.length > 0) && <ul>{generationResult.skippedOccurrences.map((item, index) => <li key={`skip-${index}`}>{dateLabel(item.sessionDate)} · {humanReason(item.reason)} · {timeLabel(item.startTime)}–{timeLabel(item.endTime)}</li>)}{generationResult.conflicts.map((item, index) => <li key={`conflict-${index}`}>{dateLabel(item.sessionDate)} · conflict with {item.conflictingClassGroupName} ({timeLabel(item.startTime)}–{timeLabel(item.endTime)})</li>)}</ul>}</div>}
            <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => setDialog(null)}>Close</button><button className="primary-button" disabled={busy || !generationScheduleId}>{busy ? 'Generating…' : 'Generate sessions'}</button></div>
          </form>
        </>}
      </section>
    </div>}
  </ManagementShell>;
}

function StatusPill({ status }: { status: SessionStatus }) {
  const label = status === 'SCHEDULED' ? 'Scheduled' : status === 'CANCELLED' ? 'Cancelled' : status === 'COMPLETED' ? 'Completed' : 'Projected';
  return <span className={`session-status status-${status.toLowerCase()}`}>{label}</span>;
}

function WeekCalendar({ dates, sessions, onOpen }: { dates: string[]; sessions: CalendarEntry[]; onOpen: (session: CalendarEntry) => void }) {
  const firstHour = Math.max(0, Math.min(7, ...sessions.map((session) => Math.floor(minuteOfDay(session.startTime) / 60))));
  const lastHour = Math.min(24, Math.max(22, ...sessions.map((session) => Math.ceil(minuteOfDay(session.endTime) / 60))));
  const hours = Array.from({ length: Math.max(1, lastHour - firstHour) }, (_, index) => firstHour + index);
  return <div className="panel week-calendar-scroll"><div className="week-calendar" style={{ '--calendar-height': `${hours.length * 64}px` } as React.CSSProperties}>
    <div className="calendar-corner">Local time</div>{dates.map((date) => <div className="calendar-day-header" key={date}><small>{dateLabel(date, { weekday: 'short' }).toUpperCase()}</small><strong>{dateLabel(date, { day: 'numeric' })}</strong></div>)}
    <div className="calendar-time-axis">{hours.map((hour) => <span key={hour}>{timeLabel(`${String(hour).padStart(2, '0')}:00`)}</span>)}</div>
    {dates.map((date) => {
      const daySessions = sessions.filter((session) => session.sessionDate === date);
      const laidOut = layoutOverlaps(daySessions);
      return <div className="calendar-day-column" key={date}>
        {hours.map((hour) => <div className="calendar-hour-line" key={hour} />)}
        {laidOut.map(({ session, lane, laneCount, start, end }) => {
          const top = ((start - firstHour * 60) / 60) * 64;
          const height = Math.max(48, ((end - start) / 60) * 64);
          return <button key={session.id} className={`calendar-session-card status-${session.status.toLowerCase()}`} style={{ top: `${top}px`, height: `${height}px`, left: `calc(${lane * 100 / laneCount}% + 2px)`, width: `calc(${100 / laneCount}% - 4px)` }} onClick={() => onOpen(session)} title={`${session.classGroup.name}, ${timeLabel(session.startTime)}–${timeLabel(session.endTime)}`}>
            <strong>{session.classGroup.name}</strong><span>{timeLabel(session.startTime)}–{timeLabel(session.endTime)}</span><small>{session.instructor.firstName} {session.instructor.lastName}</small><i>{session.entryType === 'PROJECTED' ? session.dstAmbiguous ? 'Recurring projection · DST ambiguous' : 'Recurring projection' : session.status === 'SCHEDULED' ? 'Scheduled' : session.status === 'CANCELLED' ? 'Cancelled' : 'Completed'}</i>
          </button>;
        })}
        {!daySessions.length && <div className="calendar-empty-day">No sessions</div>}
      </div>;
    })}
  </div></div>;
}

function SessionList({ sessions, onOpen, onEdit, onCancel }: { sessions: CalendarEntry[]; onOpen: (session: CalendarEntry) => void; onEdit: (session: Session) => void; onCancel: (session: Session) => void }) {
  if (!sessions.length) return <div className="panel session-empty"><CalendarDays size={24} /><strong>No sessions this week</strong><span>Try another week or adjust your filters.</span></div>;
  return <div className="panel session-list-panel"><div className="session-list-header"><span>Date & time</span><span>Class group</span><span>Instructor</span><span>Status</span><span>Actions</span></div>{sessions.map((session) => <article className="session-list-row" key={session.id}>
    <button className="session-date-link" onClick={() => onOpen(session)}><strong>{dateLabel(session.sessionDate, { weekday: 'short', month: 'short', day: 'numeric' })}</strong><small>{timeLabel(session.startTime)}–{timeLabel(session.endTime)}</small></button>
    <button className="session-list-group" onClick={() => onOpen(session)}>{session.classGroup.name}</button><span>{session.instructor.firstName} {session.instructor.lastName}</span><StatusPill status={session.status} />
    <div className="session-row-actions">{session.entryType === 'PROJECTED' ? <button onClick={() => onOpen(session)}>Schedule details</button> : <><button onClick={() => onEdit(session)}>Edit</button>{session.status === 'SCHEDULED' && <button className="danger-text" onClick={() => onCancel(session)}>Cancel</button>}</>}</div>
  </article>)}</div>;
}
