'use client';
import {ReplacementCompatibility} from './replacement-compatibility';
import {SectionsPanel} from './attendance-sections';

import { ScheduleClassDialog } from './schedule-class-dialog';

import { ClassGroupPolicySection } from './credit-policy-panel';
import Link from 'next/link';
import {ClassGroupBilling} from './class-group-billing';
import React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { CalendarDays, Check, Clock3, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { ApiError, apiRequest, apiRequestPaginated, ClassGroup, ClassGroupInstructorAssignment, Instructor, jsonBody, PaginationMetadata, RecurringSchedulePause, RecurringScheduleVersion, Schedule } from '@/lib/management-api';
import { ManagementShell } from './management-shell';
import { EnrollmentManagement } from './enrollment-management';
import { useDirectoryQueryState } from '@/lib/directory-query-state';
import { DirectoryPagination } from './directory-pagination';
import { LookupSelect } from './lookup-select';

const WEEKDAYS = [
  { value: 1, label: 'Monday' }, { value: 2, label: 'Tuesday' }, { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' }, { value: 5, label: 'Friday' }, { value: 6, label: 'Saturday' }, { value: 7, label: 'Sunday' }
];
function errorText(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.'; }
function weekday(value: number) { return WEEKDAYS.find((day) => day.value === value)?.label ?? 'Unknown day'; }
function formatLocalTime(value: string) {
  const [rawHour, minute] = value.split(':').map(Number);
  const period = rawHour < 12 ? 'AM' : 'PM';
  const hour = rawHour % 12 || 12;
  return `${hour}:${String(minute).padStart(2, '0')} ${period}`;
}
function scheduleSummary(schedule: Schedule) {
  return `${weekday(schedule.dayOfWeek)} ${formatLocalTime(schedule.startTime)}–${formatLocalTime(schedule.endTime)}`;
}
function localToday(timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function addLocalDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function displaySessionDate(date: string, timezone: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', month: 'short', day: 'numeric' })
    .format(new Date(`${date}T12:00:00.000Z`));
}
function nextEffectiveDate(versions: RecurringScheduleVersion[], timezone: string) {
  const today = localToday(timezone);
  const latest = versions.at(-1);
  return latest && latest.effectiveFrom >= today ? addLocalDays(latest.effectiveFrom, 1) : today;
}
function currentVersion(versions: RecurringScheduleVersion[], timezone: string) {
  const today = localToday(timezone);
  return versions.find((version) => version.effectiveFrom <= today && (!version.effectiveTo || today < version.effectiveTo));
}
function effectiveRange(version: RecurringScheduleVersion) {
  return version.effectiveTo ? `Effective ${version.effectiveFrom} to before ${version.effectiveTo}` : `Effective from ${version.effectiveFrom}`;
}
function versionScheduleSummary(version: RecurringScheduleVersion) {
  if (version.frequency === 'MONTHLY') {
    const cadence = version.interval === 1 ? 'Every month' : `Every ${version.interval} months`;
    const pattern = version.pattern === 'MONTHLY_DAY_OF_MONTH' ? `day ${version.dayOfMonth}`
      : version.pattern === 'MONTHLY_LAST_DAY' ? 'last day'
        : version.pattern === 'MONTHLY_LAST_WEEKDAY' ? `last ${weekday(version.weekday ?? 0)}`
          : `${['', 'first', 'second', 'third', 'fourth', 'fifth'][version.ordinal ?? 0]} ${weekday(version.weekday ?? 0)}`;
    return `${cadence} · ${pattern} · ${formatLocalTime(version.startTime)}–${formatLocalTime(version.endTime)}`;
  }
  const cadence = version.interval === 1 ? 'Every week' : `Every ${version.interval} weeks`;
  return `${cadence} · ${version.weekdays.map(weekday).join(', ')} ${formatLocalTime(version.startTime)}–${formatLocalTime(version.endTime)}`;
}

export function ClassGroupDirectory() {
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [query, updateQuery] = useDirectoryQueryState({ status: 'ACTIVE', sortBy: 'name' });
  const { page, pageSize, search, status, instructorId, sortBy, sortOrder } = query;
  const [pagination, setPagination] = useState<PaginationMetadata>({ page, pageSize, totalRecords: 0, totalPages: 0 });
  const [selectedInstructor, setSelectedInstructor] = useState<Instructor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize), sortBy: sortBy || 'name', sortOrder });
      if (search.trim()) params.set('search', search.trim());
      if (instructorId) params.set('instructorId', instructorId);
      const result = await apiRequestPaginated<ClassGroup>(`/class-groups?${params}`);
      setGroups(result.data); setPagination(result.pagination);
      if (page > Math.max(1, result.pagination.totalPages)) updateQuery({ page: Math.max(1, result.pagination.totalPages) });
    } catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }, [search, status, instructorId, page, pageSize, sortBy, sortOrder, updateQuery]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize), sortBy: sortBy || 'name', sortOrder });
    if (search.trim()) params.set('search', search.trim());
    if (instructorId) params.set('instructorId', instructorId);
    const timer = window.setTimeout(() => apiRequestPaginated<ClassGroup>(`/class-groups?${params}`).then((result) => {
      if (active) { setGroups(result.data); setPagination(result.pagination); setError(''); if (page > Math.max(1, result.pagination.totalPages)) updateQuery({ page: Math.max(1, result.pagination.totalPages) }); }
    }).catch((err: unknown) => { if (active) setError(errorText(err)); })
      .finally(() => { if (active) setLoading(false); }), 120);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search, status, instructorId, page, pageSize, sortBy, sortOrder, updateQuery]);
  useEffect(() => { if (instructorId) apiRequest<Instructor>(`/instructors/${instructorId}`).then(setSelectedInstructor).catch(() => undefined); }, [instructorId]);

  return <ManagementShell active="classes" title="Class groups">
    <section className="welcome-row"><div><div className="eyebrow">PROGRAM MANAGEMENT</div><h1>Class groups</h1><p>Manage activity groups, instructors, and capacity.</p></div><button className="primary-button" onClick={() => setFormOpen(true)}><Plus size={17} /> Add class group</button></section>
    {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void load()}>Try again</button></div>}
    <section className="panel management-panel">
      <div className="table-toolbar"><div className="search-box"><Search size={15} /><input aria-label="Search class groups" placeholder="Search group or instructor" value={search} onChange={(event) => { setLoading(true); updateQuery({ search: event.target.value }, true); }} /></div><select aria-label="Filter class groups by status" value={status} onChange={(event) => { setLoading(true); updateQuery({ status: event.target.value }, true); }}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="ALL">All statuses</option></select><LookupSelect<Instructor> endpoint="/instructors/lookup" label="Filter by instructor" status="ALL" value={instructorId} selectedOption={selectedInstructor} onChange={(id, option) => { setSelectedInstructor(option); setLoading(true); updateQuery({ instructorId: id }, true); }} renderOption={(instructor) => `${instructor.firstName} ${instructor.lastName}`} placeholder="Search instructors" /></div>
      <div className="management-list">
        {loading && <div className="management-state"><LoaderCircle className="spin" size={18} /> Loading class groups…</div>}
        {!loading && !error && groups.map((group) => <Link className="management-row management-row-link" key={group.id} href={`/class-groups/${group.id}`}>
          <div className="class-color"><CalendarDays size={18} /></div>
          <div className="management-main"><strong>{group.name}</strong><small>{group.instructor.firstName} {group.instructor.lastName} · {group.recurringSchedules.length} weekly schedule{group.recurringSchedules.length === 1 ? '' : 's'}</small>{group.instructor.status === 'INACTIVE' && <span className="status-pill status-inactive">Assigned instructor is inactive</span>}{group.description && <span className="management-subline">{group.description}</span>}<span className="management-subline schedule-summary">{group.recurringSchedules.map(scheduleSummary).join(' · ') || 'No weekly schedule configured'} · {group.organization.timezone}</span></div>
          <div className="capacity-display"><strong>{group.activeEnrollmentCount}/{group.capacity}</strong><small>{group.isFull ? 'Full' : `${group.remainingCapacity} spots left`}</small></div>
          <span className={`status-pill ${group.status === 'ACTIVE' ? 'status-active' : 'status-inactive'}`}>{group.status}</span>
        </Link>)}
        {!loading && !error && groups.length === 0 && <div className="management-state">No class groups match these filters.</div>}
      </div>
      <DirectoryPagination pagination={pagination} onPageChange={(next) => { setLoading(true); updateQuery({ page: next }); }} onPageSizeChange={(next) => { setLoading(true); updateQuery({ pageSize: next }, true); }} />
    </section>
    {formOpen && <ClassGroupForm group={null} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); void load(); }} />}
  </ManagementShell>;
}

export function ClassGroupDetails() {
  const params = useParams<{ id: string }>();
  const [group, setGroup] = useState<ClassGroup | null>(null);
  const [scheduleVersions, setScheduleVersions] = useState<Record<string, RecurringScheduleVersion[]>>({});
  const [schedulePauses, setSchedulePauses] = useState<Record<string, RecurringSchedulePause[]>>({});
  const [pauseImpacts, setPauseImpacts] = useState<Record<string, string[]>>({});
  const [instructorAssignments, setInstructorAssignments] = useState<ClassGroupInstructorAssignment[]>([]);
  const [scheduleVersionError, setScheduleVersionError] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [schedulingClass, setSchedulingClass] = useState(false);
  const [scheduledSessionId, setScheduledSessionId] = useState('');
  const [scheduleEdit, setScheduleEdit] = useState<Schedule | null | undefined>(undefined);
  const [pauseSchedule, setPauseSchedule] = useState<Schedule | null>(null);
  const [busySchedule, setBusySchedule] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [groupSessions, setGroupSessions] = useState<GroupSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const fetchGroupSessions = useCallback(async (currentGroup: ClassGroup) => {
    const today = localToday(currentGroup.organization.timezone);
    const params = new URLSearchParams({
      classGroupId: currentGroup.id,
      fromDate: addLocalDays(today, -90),
      toDate: addLocalDays(today, 90),
      pageSize: '100'
    });
    setSessionsLoading(true);
    setSessionsError('');
    try { setGroupSessions(await apiRequest<GroupSession[]>(`/class-sessions?${params}`)); }
    catch (cause) { setSessionsError(errorText(cause)); }
    finally { setSessionsLoading(false); }
  }, []);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const nextGroup = await apiRequest<ClassGroup>(`/class-groups/${params.id}`);
      const organization = await apiRequest<{ name: string }>('/organization');
      setOrganizationName(organization.name);
      const assignments = await apiRequest<{ timezone: string; compatibilityInstructor: Instructor; assignments: ClassGroupInstructorAssignment[] }>(`/class-groups/${params.id}/instructor-assignments`);
      setGroup({ ...nextGroup, instructor: assignments.compatibilityInstructor, instructorId: assignments.compatibilityInstructor.id });
      void fetchGroupSessions(nextGroup);
      setInstructorAssignments(assignments.assignments);
      try {
        const results = await Promise.all(nextGroup.recurringSchedules.map(async (schedule) => {
          const result = await apiRequest<{ versions: RecurringScheduleVersion[] }>(`/class-groups/${params.id}/schedules/${schedule.id}/versions`);
          const pauseResult = await apiRequest<{ pauses: RecurringSchedulePause[] }>(`/class-groups/${params.id}/schedules/${schedule.id}/pauses`);
          const version = currentVersion(result.versions, nextGroup.organization.timezone);
          let impacts: string[] = [];
          if (version) {
            const fromDate = localToday(nextGroup.organization.timezone);
            const toDate = addLocalDays(fromDate, 55);
            const projection = await apiRequest<{ skipped: Array<{ date: string; reason: string }> }>(`/class-groups/${params.id}/schedules/${schedule.id}/versions/${version.id}/occurrences?${new URLSearchParams({ fromDate, toDate })}`);
            impacts = projection.skipped.filter((item) => item.reason === 'PAUSED').map((item) => item.date);
          }
          return { id: schedule.id, versions: result.versions, pauses: pauseResult.pauses, impacts };
        }));
        setScheduleVersions(Object.fromEntries(results.map((result) => [result.id, result.versions])));
        setSchedulePauses(Object.fromEntries(results.map((result) => [result.id, result.pauses])));
        setPauseImpacts(Object.fromEntries(results.map((result) => [result.id, result.impacts])));
        setScheduleVersionError('');
      } catch (err) { setScheduleVersions({}); setScheduleVersionError(errorText(err)); }
    }
    catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }, [params.id, fetchGroupSessions]);
  useEffect(() => {
    let active = true;
    apiRequest<ClassGroup>(`/class-groups/${params.id}`).then(async (data) => {
      if (!active) return;
      const [assignmentData, organization] = await Promise.all([
        apiRequest<{ timezone: string; compatibilityInstructor: Instructor; assignments: ClassGroupInstructorAssignment[] }>(`/class-groups/${params.id}/instructor-assignments`),
        apiRequest<{ name: string }>('/organization')
      ]);
      if (active) {
        setGroup({ ...data, instructor: assignmentData.compatibilityInstructor, instructorId: assignmentData.compatibilityInstructor.id });
        setInstructorAssignments(assignmentData.assignments);
        setOrganizationName(organization.name);
        void fetchGroupSessions(data);
      }
      setError('');
      try {
        const results = await Promise.all(data.recurringSchedules.map(async (schedule) => {
          const result = await apiRequest<{ versions: RecurringScheduleVersion[] }>(`/class-groups/${params.id}/schedules/${schedule.id}/versions`);
          const pauseResult = await apiRequest<{ pauses: RecurringSchedulePause[] }>(`/class-groups/${params.id}/schedules/${schedule.id}/pauses`);
          const version = currentVersion(result.versions, data.organization.timezone);
          let impacts: string[] = [];
          if (version) {
            const fromDate = localToday(data.organization.timezone);
            const toDate = addLocalDays(fromDate, 55);
            const projection = await apiRequest<{ skipped: Array<{ date: string; reason: string }> }>(`/class-groups/${params.id}/schedules/${schedule.id}/versions/${version.id}/occurrences?${new URLSearchParams({ fromDate, toDate })}`);
            impacts = projection.skipped.filter((item) => item.reason === 'PAUSED').map((item) => item.date);
          }
          return { id: schedule.id, versions: result.versions, pauses: pauseResult.pauses, impacts };
        }));
        if (active) {
          setScheduleVersions(Object.fromEntries(results.map((result) => [result.id, result.versions])));
          setSchedulePauses(Object.fromEntries(results.map((result) => [result.id, result.pauses])));
          setPauseImpacts(Object.fromEntries(results.map((result) => [result.id, result.impacts])));
          setScheduleVersionError('');
        }
      } catch (err) {
        if (active) { setScheduleVersions({}); setSchedulePauses({}); setPauseImpacts({}); setScheduleVersionError(errorText(err)); }
      }
    }).catch((err: unknown) => { if (active) setError(errorText(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params.id, fetchGroupSessions]);

  const weeklySessionCount = group?.recurringSchedules.reduce((total, schedule) => {
    const version = currentVersion(scheduleVersions[schedule.id] ?? [], group.organization.timezone);
    if (version) return total + (version.frequency === 'WEEKLY' ? version.weekdays.length : 0);
    return total + (scheduleVersions[schedule.id] ? 0 : 1);
  }, 0) ?? 0;
  const upcomingAssignmentCount = instructorAssignments.filter((assignment) => assignment.status === 'UPCOMING').length;
  const historicalAssignmentCount = instructorAssignments.filter((assignment) => assignment.status === 'ENDED').length;

  async function removeSchedule(schedule: Schedule) {
    if (!window.confirm(`Remove the recurring schedule ${scheduleSummary(schedule)}? Existing generated sessions will be preserved.`)) return;
    setBusySchedule(schedule.id); setError(''); setScheduleNotice('');
    try {
      const result = await apiRequest<{ archived: boolean }>(`/class-groups/${params.id}/schedules/${schedule.id}`, { method: 'DELETE' });
      if (result.archived) setScheduleNotice('Schedule archived. Its generated class sessions remain available in history.');
      await load();
    }
    catch (err) { setError(errorText(err)); }
    finally { setBusySchedule(''); }
  }

  return <ManagementShell active="classes" title="Class group details">
    <div className="management-back"><Link href="/class-groups">← All class groups</Link></div>
    {loading && <div className="management-state"><LoaderCircle className="spin" size={18} /> Loading class group…</div>}
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => void load()}>Try again</button></div>}
    {!loading && group && <>
      <section className="panel class-group-overview" aria-labelledby="class-group-title">
        <div className="class-group-overview-heading"><div><div className="eyebrow">CLASS GROUP WORKSPACE · {organizationName || 'ORGANIZATION'}</div><div className="class-group-title-line"><h1 id="class-group-title">{group.name}</h1><span className={`status-pill ${group.status === 'ACTIVE' ? 'status-active' : 'status-inactive'}`}>{group.status}</span></div><p>{group.description || 'No description added.'}</p></div><div className="session-top-actions">{group.status === 'ACTIVE' && <button className="primary-button" onClick={() => setSchedulingClass(true)}>Schedule Class</button>}<a className="secondary-button" href="#class-group-billing">Billing &amp; tuition</a><button className="secondary-button" onClick={() => setEditing(true)}>Edit group</button></div></div>
        <div className="class-group-overview-facts">
          <div><span>Active students</span><strong>{group.activeEnrollmentCount} <small>/ {group.capacity}</small></strong><small>{group.isFull ? 'Class is full' : `${group.remainingCapacity} spots remaining`}</small></div>
          <div><span>Current instructor</span><strong>{group.instructor.firstName} {group.instructor.lastName}</strong><small>{group.instructor.status === 'INACTIVE' ? 'Assigned instructor is inactive' : group.instructor.email ?? 'No email added'}</small></div>
          <div><span>Weekly sessions</span><strong>{weeklySessionCount}</strong><small>From current weekly recurrence rules</small></div>
          <div><span>Organization timezone</span><strong>{group.organization.timezone}</strong><small>{organizationName || 'Local schedule time'}</small></div>
        </div>
      </section>
      <ClassGroupBilling key={group.id} groupId={group.id} hasRecurringSchedule={group.recurringSchedules.length > 0} />
      <details className="panel workspace-section workspace-students" open>
        <summary><span className="workspace-section-title">Students</span><span className="workspace-section-meta">{group.activeEnrollmentCount} active · {group.remainingCapacity} spots available</span></summary>
        <div className="workspace-section-content"><EnrollmentManagement classGroupId={group.id} onChanged={() => void load()} /></div>
      </details>
      <SectionsPanel groupId={group.id}/><ReplacementCompatibility groupId={group.id}/><InstructorAssignmentPanel groupId={group.id} timezone={group.organization.timezone} assignments={instructorAssignments} currentInstructorId={group.instructorId} upcomingCount={upcomingAssignmentCount} historicalCount={historicalAssignmentCount} onSaved={(notice) => { setScheduleNotice(notice); void load(); }} />
      <details className="panel workspace-section workspace-schedules" id="recurring-schedules" open>
        <summary><span className="workspace-section-title">Recurring schedule</span><span className="workspace-section-meta">{group.recurringSchedules.length} schedule{group.recurringSchedules.length === 1 ? '' : 's'} · {group.organization.timezone}</span></summary>
        <div className="workspace-section-content">
        <section className="management-panel schedule-panel workspace-inner-panel"><div className="panel-header"><div><h2>Weekly and monthly timetable</h2><p>Pauses suppress projected occurrences; they do not archive schedules or change sessions.</p></div><button className="primary-button" onClick={() => setScheduleEdit(null)}><Plus size={16} /> Add schedule</button></div>
        {scheduleNotice && <div className="success-message" role="status">{scheduleNotice}</div>}
        {scheduleVersionError && <div className="error-banner" role="alert"><span>Could not load schedule versions: {scheduleVersionError}</span><button onClick={() => void load()}>Try again</button></div>}
        <div className="management-list">{group.recurringSchedules.map((schedule) => {
          const versions = scheduleVersions[schedule.id] ?? [];
          const version = currentVersion(versions, group.organization.timezone);
          const today = localToday(group.organization.timezone);
          const nextVersion = versions.find((candidate) => candidate.effectiveFrom > today);
          const pauses = schedulePauses[schedule.id] ?? [];
          const activePause = pauses.find((pause) => pause.status === 'ACTIVE');
          const upcomingPauses = pauses.filter((pause) => pause.status === 'UPCOMING');
          const impactedDates = pauseImpacts[schedule.id] ?? [];
          return <article className="management-row schedule-pause-row" key={schedule.id}><div className="class-color"><Clock3 size={18} /></div><div className="management-main"><strong>{version ? versionScheduleSummary(version) : scheduleSummary(schedule)}</strong><small>{group.organization.timezone}</small>{version ? <span className="management-subline">{effectiveRange(version)}</span> : <span className="management-subline">No effective schedule version found</span>}{nextVersion && <span className="management-subline">Next: {versionScheduleSummary(nextVersion)} · {effectiveRange(nextVersion)}</span>}
            {activePause && <span className="status-pill status-inactive">Paused {activePause.endsBefore ? `through ${addLocalDays(activePause.endsBefore, -1)}` : 'indefinitely'}</span>}
            {upcomingPauses.map((pause) => <span className="management-subline" key={pause.id}>Planned pause: {pause.startsOn}–{pause.endsBefore ? addLocalDays(pause.endsBefore, -1) : 'indefinitely'}</span>)}
            {impactedDates.length > 0 && <span className="management-subline">Upcoming occurrences skipped during pause: {impactedDates.join(', ')}</span>}
          </div><div className="management-actions"><button className="secondary-button" disabled={!scheduleVersions[schedule.id]?.length} onClick={() => setScheduleEdit(schedule)}>Edit</button><button className="secondary-button" disabled={busySchedule === schedule.id} onClick={() => setPauseSchedule(schedule)}>{activePause ? 'Manage pause' : 'Pause'}</button><button className="secondary-button" disabled={busySchedule === schedule.id} onClick={() => void removeSchedule(schedule)}>{busySchedule === schedule.id ? 'Removing…' : 'Archive'}</button></div></article>;
        })}{group.recurringSchedules.length === 0 && <div className="management-state">No recurring schedules yet. Add the first schedule for this group.</div>}</div>
        {group.archivedSchedules.length > 0 && <div className="management-list archived-schedule-list"><h3>Archived schedules</h3>{group.archivedSchedules.map((schedule) => <article className="management-row" key={schedule.id}><div className="class-color"><Clock3 size={18} /></div><div className="management-main"><strong>{weekday(schedule.dayOfWeek)} <span className="status-pill status-inactive">Archived</span></strong><small>{formatLocalTime(schedule.startTime)}–{formatLocalTime(schedule.endTime)} · {group.organization.timezone}</small></div></article>)}</div>}
        </section>
        </div>
      </details>
      <ClassGroupPolicySection groupId={group.id} timezone={group.organization.timezone} />
      <details className="panel workspace-section workspace-sessions">
        <summary><span className="workspace-section-title">Sessions and history</span><span className="workspace-section-meta">{groupSessions.length} saved session{groupSessions.length === 1 ? '' : 's'} · {group.organization.timezone}</span></summary>
        <div className="workspace-section-content">
          <p className="workspace-session-intro">Recent and upcoming saved sessions for this class group. Open a session in the Provider Calendar to view its full change history and available actions.</p>
          {sessionsLoading && <div className="management-state"><LoaderCircle className="spin" size={17} /> Loading sessions…</div>}
          {sessionsError && <div className="error-banner" role="alert"><span>Could not load this group’s sessions: {sessionsError}</span><button onClick={() => { if (group) void fetchGroupSessions(group); }}>Try again</button></div>}
          {!sessionsLoading && !sessionsError && groupSessions.length === 0 && <div className="management-state">No saved sessions in the recent or upcoming 90-day window.</div>}
          {!sessionsLoading && !sessionsError && groupSessions.length > 0 && <div className="workspace-session-list">
            {groupSessions.slice(0, 8).map((session) => <article className="workspace-session-row" key={session.id}>
              <div className="workspace-session-date"><strong>{displaySessionDate(session.sessionDate, session.timeZone)}</strong><small>{session.sessionDate}</small></div>
              <div className="workspace-session-details"><strong>{formatLocalTime(session.startTime)}–{formatLocalTime(session.endTime)}</strong><small>{session.instructor.firstName} {session.instructor.lastName} · {session.timeZone}</small>{session.cancellationReason && <small>Cancellation: {session.cancellationReason}</small>}</div>
              <span className={`status-pill ${session.status === 'SCHEDULED' ? 'status-active' : 'status-inactive'}`}>{session.status.replaceAll('_', ' ')}</span>
            </article>)}
            {groupSessions.length > 8 && <p className="workspace-session-more">Showing 8 of {groupSessions.length} saved sessions.</p>}
          </div>}
          <div className="workspace-session-link"><span>Session change history and management actions are available in the calendar.</span><Link className="secondary-button" href="/class-sessions">Open Provider Calendar</Link></div>
        </div>
      </details>
    </>}
    {editing && group && <ClassGroupForm group={group} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void load(); }} />}
    {scheduledSessionId && <p className="success-banner" role="status">Class scheduled successfully. <Link href={`/class-sessions?sessionId=${scheduledSessionId}`}>View scheduled class</Link></p>}
    {schedulingClass && group && <ScheduleClassDialog timeZone={group.organization.timezone} initialGroup={group} onClose={() => setSchedulingClass(false)} onScheduled={(session) => { setSchedulingClass(false); setScheduledSessionId(session.id ?? ''); setScheduleNotice(session.id ? '' : 'Series saved. The organization is closed on its initial dates.'); if (!session.id) void load(); void fetchGroupSessions(group); }} />}
    {scheduleEdit !== undefined && group && <ScheduleForm groupId={group.id} timezone={group.organization.timezone} schedule={scheduleEdit} initialVersions={scheduleEdit ? scheduleVersions[scheduleEdit.id] : undefined} scheduleVersionError={scheduleVersionError} onClose={() => setScheduleEdit(undefined)} onSaved={(notice) => { setScheduleEdit(undefined); if (notice) setScheduleNotice(notice); void load(); }} />}
    {pauseSchedule && group && <SchedulePauseForm groupId={group.id} schedule={pauseSchedule} timezone={group.organization.timezone} pauses={schedulePauses[pauseSchedule.id] ?? []} onClose={() => setPauseSchedule(null)} onSaved={(notice) => { setPauseSchedule(null); setScheduleNotice(notice); void load(); }} />}
  </ManagementShell>;
}

type GroupSession = {
  id: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  status: string;
  cancellationReason: string | null;
  instructor: { firstName: string; lastName: string };
};

function InstructorAssignmentPanel({ groupId, timezone, assignments, currentInstructorId, upcomingCount, historicalCount, onSaved }: { groupId: string; timezone: string; assignments: ClassGroupInstructorAssignment[]; currentInstructorId: string; upcomingCount: number; historicalCount: number; onSaved: (notice: string) => void }) {
  const [instructorId, setInstructorId] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const today = localToday(timezone);
  const latest = assignments.at(-1);
  const minimumDate = latest && latest.effectiveFrom >= today ? addLocalDays(latest.effectiveFrom, 1) : today;


  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const nextErrors: Record<string, string> = {};
    if (!instructorId || instructorId === assignments.at(-1)?.instructorId) nextErrors.instructorId = 'Choose a different active instructor.';
    if (!effectiveFrom) nextErrors.effectiveFrom = 'Choose an effective local date.';
    else if (effectiveFrom < minimumDate) nextErrors.effectiveFrom = `Choose ${minimumDate} or a later date. Existing assignment history is preserved.`;
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    lock.current = true; setSubmitting(true); setError('');
    try {
      await apiRequest(`/class-groups/${groupId}/instructor-assignments`, { method: 'POST', ...jsonBody({ instructorId, effectiveFrom }) });
      onSaved(`Instructor change scheduled for ${effectiveFrom} (${timezone}). The prior assignment ends at that boundary; session instructor snapshots are unchanged.`);
      setInstructorId(''); setEffectiveFrom('');
    } catch (cause) {
      setError(errorText(cause));
      if (cause instanceof ApiError) setFieldErrors(cause.fields ?? {});
    } finally { lock.current = false; setSubmitting(false); }
  }

  const currentAssignment = assignments.find((assignment) => assignment.status === 'CURRENT');
  return <details className="panel workspace-section workspace-instructor">
    <summary><span className="workspace-section-title">Instructor assignments</span><span className="workspace-section-meta">Current: {currentAssignment ? `${currentAssignment.instructor.firstName} ${currentAssignment.instructor.lastName}` : 'not available'} · {upcomingCount} upcoming · {historicalCount} historical</span></summary>
    <div className="workspace-section-content">
    <section className="management-panel schedule-panel workspace-inner-panel" aria-labelledby="instructor-assignment-heading">
    <div className="panel-header"><div><h2 id="instructor-assignment-heading">Permanent instructor assignment</h2><p>Controls the class group’s primary instructor. Individual class-session instructor snapshots remain unchanged.</p></div></div>
    <div className="management-list">
      {assignments.map((assignment) => <article className="management-row" key={assignment.id}>
        <div className="class-color"><CalendarDays size={18} /></div>
        <div className="management-main"><strong>{assignment.instructor.firstName} {assignment.instructor.lastName}{assignment.instructor.id === currentInstructorId && assignment.status === 'CURRENT' ? ' · Current' : ''}</strong><small>{assignment.effectiveTo ? `Effective ${assignment.effectiveFrom} to before ${assignment.effectiveTo}` : `Effective from ${assignment.effectiveFrom}`}</small>{assignment.instructor.status === 'INACTIVE' && <span className="status-pill status-inactive">Instructor is inactive</span>}</div>
        <span className={`status-pill ${assignment.status === 'CURRENT' ? 'status-active' : assignment.status === 'UPCOMING' ? 'status-warning' : 'status-inactive'}`}>{assignment.status === 'UPCOMING' ? 'Upcoming' : assignment.status === 'ENDED' ? 'Historical' : 'Current'}</span>
      </article>)}
      {assignments.length === 0 && <div className="management-state">No instructor assignment history is available.</div>}
    </div>
    <form className="instructor-assignment-form" noValidate onSubmit={submit}>
      <div className="form-grid"><div><LookupSelect<Instructor> endpoint="/instructors/lookup" required error={fieldErrors.instructorId} label="New primary instructor" status="ACTIVE" value={instructorId} onChange={(id) => { setInstructorId(id); setFieldErrors((errors) => ({ ...errors, instructorId: '' })); }} renderOption={(instructor) => `${instructor.firstName} ${instructor.lastName}`} placeholder="Search active instructors" /></div><label>Assignment effective date<input aria-label="Assignment effective from" type="date" min={minimumDate} value={effectiveFrom} onChange={(event) => { setEffectiveFrom(event.target.value); setFieldErrors((errors) => ({ ...errors, effectiveFrom: '' })); }} />{fieldErrors.effectiveFrom && <small className="field-error" role="alert">{fieldErrors.effectiveFrom}</small>}</label></div>
      <small>Times and effective dates use {timezone}. The compatibility instructor changes only when this local date becomes effective. Adding a new assignment closes the previous assignment at the same boundary.</small>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button className="primary-button" type="submit" disabled={submitting}>{submitting ? 'Scheduling…' : 'Schedule instructor change'}</button></div>
    </form>
    </section>
    </div>
  </details>;
}

function ClassGroupForm({ group, onClose, onSaved }: { group: ClassGroup | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [instructorId, setInstructorId] = useState(group ? group.instructorId : '');
  const [capacity, setCapacity] = useState(String(group?.capacity ?? 20));
  const [status, setStatus] = useState(group?.status ?? 'ACTIVE');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const savedTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
  }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Class group name is required.';
    if (name.trim().length > 120) nextErrors.name = 'Name must be 120 characters or fewer.';
    if (!instructorId) nextErrors.instructorId = 'Choose an active instructor.';
    if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1) nextErrors.capacity = 'Capacity must be a positive whole number.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    lock.current = true; setSubmitting(true); setError('');
    try {
      const body = { name: name.trim(), description: description.trim() || null, ...(!group ? { instructorId } : {}), capacity: Number(capacity), ...(group ? { status } : {}) };
      await apiRequest(group ? `/class-groups/${group.id}` : '/class-groups', { method: group ? 'PATCH' : 'POST', ...jsonBody(body) });
      setSuccess(true);
      savedTimer.current = window.setTimeout(() => { savedTimer.current = null; onSaved(); }, 450);
    } catch (err) { if (err instanceof ApiError && err.fields) setErrors(err.fields); setError(errorText(err)); }
    finally { setSubmitting(false); lock.current = false; }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="student-modal management-form" role="dialog" aria-modal="true" aria-labelledby="class-form-title">
    <div className="modal-heading"><div className="modal-icon"><CalendarDays size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="modal-intro"><h2 id="class-form-title">{group ? 'Edit class group' : 'Add class group'}</h2><p>Set the primary instructor and the maximum active enrollment.</p></div>
    {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>Class group {group ? 'updated' : 'added'}</strong><p>Your class list is refreshing.</p></div></div> : <form noValidate onSubmit={submit}>
      <label>Class group name<input aria-label="Class group name" aria-invalid={Boolean(errors.name)} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Bharatanatyam Beginners — Saturday batch" />{errors.name && <small className="field-error" role="alert">{errors.name}</small>}</label>
      {!group && <div aria-invalid={Boolean(errors.instructorId)}><LookupSelect<Instructor> endpoint="/instructors/lookup" required error={errors.instructorId} label="Primary instructor" status="ACTIVE" value={instructorId} onChange={(id) => setInstructorId(id)} renderOption={(instructor) => `${instructor.firstName} ${instructor.lastName}`} placeholder="Search active instructors" /></div>}
      {group && <div className="schedule-version-notice" role="note">Permanent instructor changes are managed through effective-dated assignments. Individual class-session instructor snapshots are not changed.</div>}
      <label>Maximum capacity<input aria-label="Maximum capacity" aria-invalid={Boolean(errors.capacity)} type="number" min="1" step="1" value={capacity} onChange={(event) => setCapacity(event.target.value)} />{errors.capacity && <small className="field-error" role="alert">{errors.capacity}</small>}{group && <small>Current active enrollment: {group.activeEnrollmentCount}</small>}</label>
      <label>Description <small>OPTIONAL</small><textarea aria-label="Description" value={description} onChange={(event) => setDescription(event.target.value)} rows={3} /></label>
      {group && <label>Status<select aria-label="Class group status" value={status} onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? 'Saving…' : group ? 'Save changes' : 'Add class group'}</button></div>
    </form>}
  </section></div>;
}

function ScheduleForm({ groupId, timezone, schedule, initialVersions, scheduleVersionError, onClose, onSaved }: { groupId: string; timezone: string; schedule: Schedule | null; initialVersions?: RecurringScheduleVersion[]; scheduleVersionError?: string; onClose: () => void; onSaved: (notice?: string) => void }) {
  const versions = initialVersions ?? [];
  const latestVersion = versions.at(-1);
  const effectiveVersion = currentVersion(versions, timezone);
  const baseVersion = effectiveVersion ?? latestVersion;
  const [dayOfWeek, setDayOfWeek] = useState(String(schedule?.dayOfWeek ?? 6));
  const [weekdays, setWeekdays] = useState<number[]>(baseVersion?.weekdays ?? (schedule ? [schedule.dayOfWeek] : [6]));
  const [frequency, setFrequency] = useState<'WEEKLY' | 'MONTHLY'>(baseVersion?.frequency ?? 'WEEKLY');
  const [monthlyPattern, setMonthlyPattern] = useState<RecurringScheduleVersion['pattern']>(baseVersion?.frequency === 'MONTHLY' ? baseVersion.pattern : 'MONTHLY_DAY_OF_MONTH');
  const [interval, setInterval] = useState(String(baseVersion?.interval ?? 1));
  const [dayOfMonth, setDayOfMonth] = useState(String(baseVersion?.dayOfMonth ?? 15));
  const [ordinal, setOrdinal] = useState(String(baseVersion?.ordinal ?? 1));
  const [monthlyWeekday, setMonthlyWeekday] = useState(String(baseVersion?.weekday ?? 6));
  const [ambiguousTimeResolution, setAmbiguousTimeResolution] = useState<'EARLIER' | 'LATER'>(baseVersion?.ambiguousTimeResolution ?? 'EARLIER');
  const [startTime, setStartTime] = useState(baseVersion?.startTime ?? schedule?.startTime ?? '09:00');
  const [endTime, setEndTime] = useState(baseVersion?.endTime ?? schedule?.endTime ?? '10:00');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [anchorLocalDate, setAnchorLocalDate] = useState(baseVersion?.anchorLocalDate ?? (schedule ? localToday(timezone) : ''));
  const [confirmLegacyAnchor, setConfirmLegacyAnchor] = useState(false);
  const [resetAnchor, setResetAnchor] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const savedTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
  }, []);

  const requiresAnchorConfirmation = Boolean(schedule && (!baseVersion || baseVersion.anchorProvenance === 'MIGRATION_INFERRED'));

  function clearField(field: string) {
    setFieldErrors((current) => { const next = { ...current }; delete next[field]; return next; });
    setError('');
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const nextErrors: Record<string, string> = {};
    if (endTime <= startTime) nextErrors.endTime = 'End time must be later than start time.';
    if (schedule && !effectiveFrom) nextErrors.effectiveFrom = 'Choose when this version becomes effective.';
    if (schedule && effectiveFrom && effectiveFrom < nextEffectiveDate(versions, timezone)) {
      nextErrors.effectiveFrom = 'Choose today or a later date after the latest version starts.';
    }
    if (frequency === 'WEEKLY' && weekdays.length === 0) nextErrors.weekdays = 'Select at least one weekday.';
    const maximumInterval = frequency === 'WEEKLY' ? 52 : 12;
    if (!Number.isInteger(Number(interval)) || Number(interval) < 1 || Number(interval) > maximumInterval) nextErrors.interval = `Choose a whole number from 1 to ${maximumInterval} ${frequency === 'WEEKLY' ? 'weeks' : 'months'}.`;
    if (frequency === 'MONTHLY' && monthlyPattern === 'MONTHLY_DAY_OF_MONTH' && (!Number.isInteger(Number(dayOfMonth)) || Number(dayOfMonth) < 1 || Number(dayOfMonth) > 31)) nextErrors.dayOfMonth = 'Choose a day from 1 to 31.';
    if (schedule && requiresAnchorConfirmation && !confirmLegacyAnchor) nextErrors.confirmAnchor = 'Confirm the recurrence anchor before creating a version.';
    if (schedule && resetAnchor && anchorLocalDate > effectiveFrom) nextErrors.anchorLocalDate = 'The recurrence anchor must be on or before the effective date.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    lock.current = true; setSubmitting(true); setError(''); setFieldErrors({});
    try {
      if (schedule) {
        if (!baseVersion) throw new Error('The existing schedule version could not be loaded. Reload the class group and try again.');
        await apiRequest<{ version: RecurringScheduleVersion }>(`/class-groups/${groupId}/schedules/${schedule.id}/versions`, {
          method: 'POST', ...jsonBody({
            effectiveFrom,
            anchorLocalDate: resetAnchor ? anchorLocalDate : baseVersion.anchorLocalDate,
            confirmAnchor: true,
            ...(resetAnchor ? { resetAnchor: true } : {}),
            ...recurrencePayload(),
            ambiguousTimeResolution,
            startTime,
            endTime
          })
        });
      } else {
        // The API creates the stable schedule and its initial provider-confirmed
        // version atomically, so a partial-success state cannot be shown here.
        if (frequency === 'WEEKLY' && !weekdays.includes(Number(dayOfWeek))) {
          setFieldErrors({ weekdays: 'Include the primary weekday in the selected weekdays.' });
          return;
        }
        await apiRequest<Schedule>(`/class-groups/${groupId}/schedules`, {
          method: 'POST', ...jsonBody({ ...(frequency === 'WEEKLY' ? { dayOfWeek: Number(dayOfWeek) } : {}), ...recurrencePayload(), ambiguousTimeResolution, startTime, endTime })
        });
      }
      setSuccess(true);
      const notice = schedule
        ? `Schedule version saved for ${effectiveFrom}. Calendar projection and session generation still use the existing timetable; no sessions were regenerated.`
        : 'Schedule and initial provider-confirmed version saved. Calendar projection and session generation still use the legacy weekly timetable until a later cutover.';
      savedTimer.current = window.setTimeout(() => { savedTimer.current = null; onSaved(notice); }, 450);
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ApiError) setFieldErrors(err.fields ?? {});
    }
    finally { setSubmitting(false); lock.current = false; }
  }
  function recurrencePayload() {
    return frequency === 'WEEKLY'
      ? { frequency, pattern: 'WEEKLY_DAYS', intervalWeeks: Number(interval), weekdays }
      : {
          frequency,
          pattern: monthlyPattern,
          intervalMonths: Number(interval),
          ...(monthlyPattern === 'MONTHLY_DAY_OF_MONTH' ? { dayOfMonth: Number(dayOfMonth) } : {}),
          ...(monthlyPattern === 'MONTHLY_NTH_WEEKDAY' ? { ordinal: Number(ordinal), weekday: Number(monthlyWeekday) } : {}),
          ...(monthlyPattern === 'MONTHLY_LAST_WEEKDAY' ? { weekday: Number(monthlyWeekday) } : {})
        };
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="student-modal management-form" role="dialog" aria-modal="true" aria-labelledby="schedule-form-title">
    <div className="modal-heading"><div className="modal-icon"><Clock3 size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="modal-intro"><h2 id="schedule-form-title">{schedule ? 'Edit recurring schedule' : 'Add recurring schedule'}</h2><p>Times are local to {timezone}.</p></div>
    {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>{schedule ? 'Schedule version saved' : 'Schedule added'}</strong><p>{schedule ? `Effective ${effectiveFrom}. Existing calendar projections and generated sessions have not changed.` : 'The schedule and recurrence rule were saved together. Calendar projection and session generation still use the legacy weekly timetable until a later cutover.'}</p></div></div> : <form noValidate onSubmit={submit}>
      {schedule ? <>
        {baseVersion && <div className="management-state"><strong>{effectiveVersion ? 'Current effective version' : 'Latest schedule version'}</strong><span>{versionScheduleSummary(baseVersion)}</span><span>{effectiveRange(baseVersion)} · anchor {baseVersion.anchorLocalDate}</span></div>}
        {!baseVersion && <div className="form-error" role="alert">No schedule version is available. Reload the class group before editing this schedule.</div>}
        {scheduleVersionError && <div className="form-error" role="alert">{scheduleVersionError}</div>}
        <div className="schedule-version-notice" role="note">This saves a new version without changing prior versions. Calendar projection and session generation do not use this version yet, and no sessions will be created or changed.</div>
        <label>Effective from<input aria-label="Effective from" type="date" required min={nextEffectiveDate(versions, timezone)} value={effectiveFrom} aria-invalid={Boolean(fieldErrors.effectiveFrom)} onChange={(event) => { setEffectiveFrom(event.target.value); clearField('effectiveFrom'); }} /><small>Choose the local date when this version begins. The previous version ends at this boundary.</small>{fieldErrors.effectiveFrom && <small className="field-error" role="alert">{fieldErrors.effectiveFrom}</small>}</label>
      </> : <small>The first provider-confirmed recurrence version will begin today in the organization timezone.</small>}
      <label>Recurrence<select aria-label="Recurrence frequency" value={frequency} onChange={(event) => { setFrequency(event.target.value as 'WEEKLY' | 'MONTHLY'); clearField('frequency'); }}><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option></select></label>
      {frequency === 'WEEKLY' ? <>
        {!schedule && <label>Primary weekday<select aria-label="Primary weekday" value={dayOfWeek} onChange={(event) => { setDayOfWeek(event.target.value); const value = Number(event.target.value); setWeekdays((current) => current.includes(value) ? current : [...current, value].sort((a, b) => a - b)); }}>{WEEKDAYS.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}</select></label>}
        <fieldset className="weekday-checkboxes"><legend>Days of week</legend><div>{WEEKDAYS.map((day) => <label key={day.value}><input type="checkbox" aria-label={day.label} checked={weekdays.includes(day.value)} onChange={(event) => { setWeekdays((current) => event.target.checked ? [...current, day.value].sort((a, b) => a - b) : current.filter((value) => value !== day.value)); clearField('weekdays'); }} />{day.label}</label>)}</div>{fieldErrors.weekdays && <small className="field-error" role="alert">{fieldErrors.weekdays}</small>}</fieldset>
        <label>Repeat every (weeks)<input aria-label="Repeat every weeks" type="number" min="1" max="52" step="1" value={interval} aria-invalid={Boolean(fieldErrors.interval)} onChange={(event) => { setInterval(event.target.value); clearField('interval'); }} /><small>1 means every week; 2 means every other week.</small>{fieldErrors.interval && <small className="field-error" role="alert">{fieldErrors.interval}</small>}</label>
      </> : <>
        <label>Monthly pattern<select aria-label="Monthly pattern" value={monthlyPattern} onChange={(event) => { setMonthlyPattern(event.target.value as RecurringScheduleVersion['pattern']); clearField('monthlyPattern'); }}><option value="MONTHLY_DAY_OF_MONTH">Day of month</option><option value="MONTHLY_LAST_DAY">Last day of month</option><option value="MONTHLY_NTH_WEEKDAY">Ordinal weekday</option><option value="MONTHLY_LAST_WEEKDAY">Last weekday</option></select></label>
        {monthlyPattern === 'MONTHLY_DAY_OF_MONTH' && <label>Day of month<input aria-label="Day of month" type="number" min="1" max="31" step="1" value={dayOfMonth} aria-invalid={Boolean(fieldErrors.dayOfMonth)} onChange={(event) => { setDayOfMonth(event.target.value); clearField('dayOfMonth'); }} /><small>Months without this date are skipped.</small>{fieldErrors.dayOfMonth && <small className="field-error" role="alert">{fieldErrors.dayOfMonth}</small>}</label>}
        {monthlyPattern === 'MONTHLY_NTH_WEEKDAY' && <div className="form-grid"><label>Ordinal<select aria-label="Weekday ordinal" value={ordinal} onChange={(event) => setOrdinal(event.target.value)}>{[['1', 'First'], ['2', 'Second'], ['3', 'Third'], ['4', 'Fourth'], ['5', 'Fifth']].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select><small>Months without a fifth weekday are skipped.</small></label><label>Weekday<select aria-label="Monthly weekday" value={monthlyWeekday} onChange={(event) => setMonthlyWeekday(event.target.value)}>{WEEKDAYS.map((day) => <option value={day.value} key={day.value}>{day.label}</option>)}</select></label></div>}
        {monthlyPattern === 'MONTHLY_LAST_WEEKDAY' && <label>Weekday<select aria-label="Monthly weekday" value={monthlyWeekday} onChange={(event) => setMonthlyWeekday(event.target.value)}>{WEEKDAYS.map((day) => <option value={day.value} key={day.value}>{day.label}</option>)}</select></label>}
        <label>Repeat every (months)<input aria-label="Repeat every months" type="number" min="1" max="12" step="1" value={interval} aria-invalid={Boolean(fieldErrors.interval)} onChange={(event) => { setInterval(event.target.value); clearField('interval'); }} />{fieldErrors.interval && <small className="field-error" role="alert">{fieldErrors.interval}</small>}</label>
      </>}
      <div className="form-grid"><label>Start time<input aria-label="Start time" aria-invalid={Boolean(fieldErrors.startTime)} type="time" required value={startTime} onChange={(event) => { setStartTime(event.target.value); clearField('startTime'); }} />{fieldErrors.startTime && <small className="field-error" role="alert">{fieldErrors.startTime}</small>}</label><label>End time<input aria-label="End time" aria-invalid={Boolean(fieldErrors.endTime)} type="time" required value={endTime} onChange={(event) => { setEndTime(event.target.value); clearField('endTime'); }} />{fieldErrors.endTime && <small className="field-error" role="alert">{fieldErrors.endTime}</small>}</label></div>
      <label>When a local time repeats<select aria-label="DST ambiguity resolution" value={ambiguousTimeResolution} onChange={(event) => setAmbiguousTimeResolution(event.target.value as 'EARLIER' | 'LATER')}><option value="EARLIER">Use earlier occurrence</option><option value="LATER">Use later occurrence</option></select><small>Spring-forward times that do not exist are skipped.</small></label>
      {schedule && baseVersion && <>
        {requiresAnchorConfirmation && <label className="inline-checkbox"><input type="checkbox" aria-label="Confirm recurrence anchor" checked={confirmLegacyAnchor} onChange={(event) => { setConfirmLegacyAnchor(event.target.checked); clearField('confirmAnchor'); }} />I confirm {anchorLocalDate || baseVersion.anchorLocalDate} as the recurrence anchor for this legacy schedule.</label>}
        {fieldErrors.confirmAnchor && <small className="field-error" role="alert">{fieldErrors.confirmAnchor}</small>}
        <label className="inline-checkbox"><input type="checkbox" aria-label="Reset recurrence anchor" checked={resetAnchor} onChange={(event) => { setResetAnchor(event.target.checked); if (event.target.checked) setAnchorLocalDate(effectiveFrom || localToday(timezone)); clearField('anchorLocalDate'); }} />Intentionally reset the recurrence anchor</label>
        {resetAnchor && <label>New recurrence anchor<input aria-label="New recurrence anchor" type="date" max={effectiveFrom} value={anchorLocalDate} aria-invalid={Boolean(fieldErrors.anchorLocalDate)} onChange={(event) => { setAnchorLocalDate(event.target.value); clearField('anchorLocalDate'); }} />{fieldErrors.anchorLocalDate && <small className="field-error" role="alert">{fieldErrors.anchorLocalDate}</small>}</label>}
      </>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting || Boolean(schedule && !baseVersion)}>{submitting ? 'Saving…' : schedule ? 'Save new version' : 'Add schedule'}</button></div>
    </form>}
  </section></div>;
}

function SchedulePauseForm({ groupId, schedule, timezone, pauses, onClose, onSaved }: { groupId: string; schedule: Schedule; timezone: string; pauses: RecurringSchedulePause[]; onClose: () => void; onSaved: (notice: string) => void }) {
  const [startsOn, setStartsOn] = useState(localToday(timezone));
  const [endsBefore, setEndsBefore] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const active = pauses.find((pause) => pause.status === 'ACTIVE');
  const upcoming = pauses.filter((pause) => pause.status === 'UPCOMING');
  const endpoint = `/class-groups/${groupId}/schedules/${schedule.id}/pauses`;

  async function run(action: () => Promise<void>, notice: string) {
    if (lock.current) return;
    lock.current = true; setSubmitting(true); setError(''); setFieldError('');
    try { await action(); onSaved(notice); }
    catch (cause) {
      setError(errorText(cause));
      if (cause instanceof ApiError) setFieldError(cause.fields?.startsOn ?? cause.fields?.endsBefore ?? cause.fields?.resumedOn ?? '');
    } finally { lock.current = false; setSubmitting(false); }
  }

  function createPause() {
    if (!startsOn) { setFieldError('Choose the local date when the pause begins.'); return; }
    if (endsBefore && endsBefore <= startsOn) { setFieldError('Resume date must be later than the pause start date.'); return; }
    void run(async () => {
      await apiRequest(`${endpoint}`, { method: 'POST', ...jsonBody({ startsOn, ...(endsBefore ? { endsBefore } : {}) }) });
    }, endsBefore ? 'Pause planned. Matching recurrence dates will be skipped; no sessions were modified.' : 'Schedule paused indefinitely. Matching recurrence dates will be skipped; no sessions were modified.');
  }

  function resumePause(pause: RecurringSchedulePause) {
    const resumedOn = localToday(timezone);
    if (!window.confirm(`Resume this schedule on ${resumedOn} in ${timezone}?`)) return;
    void run(async () => {
      await apiRequest(`${endpoint}/${pause.id}/resume`, { method: 'POST', ...jsonBody({ resumedOn }) });
    }, `Schedule recurrence resumes on ${resumedOn}; its original cadence and anchor are preserved.`);
  }

  function cancelPause(pause: RecurringSchedulePause) {
    if (!window.confirm('Cancel this planned pause?')) return;
    void run(async () => {
      await apiRequest(`${endpoint}/${pause.id}/cancel`, { method: 'POST', ...jsonBody({}) });
    }, 'Planned pause cancelled.');
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose(); }}><section className="student-modal management-form" role="dialog" aria-modal="true" aria-labelledby="schedule-pause-title">
    <div className="modal-heading"><div className="modal-icon"><Clock3 size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close" disabled={submitting}><X size={18} /></button></div>
    <div className="modal-intro"><h2 id="schedule-pause-title">Schedule pause</h2><p>Dates are local to {timezone}. Pausing suppresses recurrence projections and does not archive the schedule or alter existing class sessions.</p></div>
    {active && <div className="management-state"><strong>Currently paused</strong><span>{active.startsOn} through {active.endsBefore ? addLocalDays(active.endsBefore, -1) : 'indefinitely'}</span><button className="secondary-button" onClick={() => resumePause(active)} disabled={submitting}>{submitting ? 'Saving…' : 'Resume today'}</button></div>}
    {upcoming.map((pause) => <div className="management-state" key={pause.id}><strong>Upcoming pause</strong><span>{pause.startsOn} through {pause.endsBefore ? addLocalDays(pause.endsBefore, -1) : 'indefinitely'}</span><button className="secondary-button" onClick={() => cancelPause(pause)} disabled={submitting}>{submitting ? 'Saving…' : 'Cancel planned pause'}</button></div>)}
    <form noValidate onSubmit={(event) => { event.preventDefault(); createPause(); }}>
      <label>Pause starts on<input type="date" aria-label="Pause starts on" value={startsOn} min={localToday(timezone)} onChange={(event) => { setStartsOn(event.target.value); setFieldError(''); }} />{fieldError && <small className="field-error" role="alert">{fieldError}</small>}</label>
      <label>Planned resume date <small>OPTIONAL</small><input type="date" aria-label="Planned resume date" value={endsBefore} min={startsOn ? addLocalDays(startsOn, 1) : undefined} onChange={(event) => { setEndsBefore(event.target.value); setFieldError(''); }} /><small>Leave blank to pause indefinitely. The resume date is the first active recurrence date.</small></label>
      <div className="schedule-version-notice" role="note">The recurrence anchor remains unchanged. No catch-up sessions are created. Existing calendar projection and session generation are not changed by this pause.</div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? 'Saving…' : 'Pause schedule'}</button></div>
    </form>
    {(active || upcoming.length > 0) && error && <div className="form-error" role="alert">{error}</div>}
    {(active || upcoming.length > 0) && <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Close</button></div>}
  </section></div>;
}
