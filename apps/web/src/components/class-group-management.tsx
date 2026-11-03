'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { CalendarDays, Check, Clock3, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { ApiError, apiRequest, ClassGroup, Instructor, jsonBody, Schedule } from '@/lib/management-api';
import { ManagementShell } from './management-shell';
import { EnrollmentManagement } from './enrollment-management';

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

export function ClassGroupDirectory() {
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [instructorId, setInstructorId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ status });
      if (search.trim()) params.set('search', search.trim());
      if (instructorId) params.set('instructorId', instructorId);
      setGroups(await apiRequest<ClassGroup[]>(`/class-groups?${params}`));
    } catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }, [search, status, instructorId]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ status });
    if (search.trim()) params.set('search', search.trim());
    if (instructorId) params.set('instructorId', instructorId);
    apiRequest<ClassGroup[]>(`/class-groups?${params}`).then((data) => {
      if (active) { setGroups(data); setError(''); }
    }).catch((err: unknown) => { if (active) setError(errorText(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, status, instructorId]);
  useEffect(() => { apiRequest<Instructor[]>('/instructors?status=ALL').then(setInstructors).catch((err) => setError(errorText(err))); }, []);

  return <ManagementShell active="classes" title="Class groups">
    <section className="welcome-row"><div><div className="eyebrow">PROGRAM MANAGEMENT</div><h1>Class groups</h1><p>Manage activity groups, instructors, and capacity.</p></div><button className="primary-button" onClick={() => setFormOpen(true)}><Plus size={17} /> Add class group</button></section>
    {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void load()}>Try again</button></div>}
    <section className="panel management-panel">
      <div className="table-toolbar"><div className="search-box"><Search size={15} /><input aria-label="Search class groups" placeholder="Search group or instructor" value={search} onChange={(event) => { setLoading(true); setSearch(event.target.value); }} /></div><select aria-label="Filter class groups by status" value={status} onChange={(event) => { setLoading(true); setStatus(event.target.value); }}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="ALL">All statuses</option></select><select aria-label="Filter class groups by instructor" value={instructorId} onChange={(event) => { setLoading(true); setInstructorId(event.target.value); }}><option value="">All instructors</option>{instructors.map((instructor) => <option value={instructor.id} key={instructor.id}>{instructor.firstName} {instructor.lastName}</option>)}</select></div>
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
    </section>
    {formOpen && <ClassGroupForm instructors={instructors} group={null} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); void load(); }} />}
  </ManagementShell>;
}

export function ClassGroupDetails() {
  const params = useParams<{ id: string }>();
  const [group, setGroup] = useState<ClassGroup | null>(null);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [scheduleEdit, setScheduleEdit] = useState<Schedule | null | undefined>(undefined);
  const [busySchedule, setBusySchedule] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setGroup(await apiRequest<ClassGroup>(`/class-groups/${params.id}`)); }
    catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }, [params.id]);
  useEffect(() => {
    let active = true;
    apiRequest<ClassGroup>(`/class-groups/${params.id}`).then((data) => {
      if (active) { setGroup(data); setError(''); }
    }).catch((err: unknown) => { if (active) setError(errorText(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params.id]);
  useEffect(() => { apiRequest<Instructor[]>('/instructors?status=ALL').then(setInstructors).catch((err) => setError(errorText(err))); }, []);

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
      <section className="welcome-row"><div><div className="eyebrow">ACTIVITY GROUP DETAILS</div><h1>{group.name}</h1><p>{group.description || 'No description added.'}</p></div><button className="primary-button" onClick={() => setEditing(true)}>Edit class group</button></section>
      <div className="detail-stats"><div className="stat-card"><div className="stat-label">Primary instructor</div><div className="stat-value small-value">{group.instructor.firstName} {group.instructor.lastName}</div><div className="stat-note">{group.instructor.email ?? 'No email added'} · {group.instructor.status.toLowerCase()}</div>{group.instructor.status === 'INACTIVE' && <span className="status-pill status-inactive">Assigned instructor is inactive</span>}</div><div className="stat-card"><div className="stat-label">Capacity</div><div className="stat-value">{group.activeEnrollmentCount}<span className="capacity-divider"> / </span>{group.capacity}</div><div className="stat-note">{group.isFull ? 'Class is full' : `${group.remainingCapacity} spots remaining`}</div></div><div className="stat-card"><div className="stat-label">Organization timezone</div><div className="stat-value small-value">{group.organization.timezone}</div><div className="stat-note">Weekly times use this local timezone</div></div></div>
      <section className="panel management-panel schedule-panel" id="recurring-schedules"><div className="panel-header"><div><h2>Weekly schedule</h2><p>Recurring times; individual class sessions are not generated.</p></div><button className="primary-button" onClick={() => setScheduleEdit(null)}><Plus size={16} /> Add schedule</button></div>
        {scheduleNotice && <div className="success-message" role="status">{scheduleNotice}</div>}
        <div className="management-list">{group.recurringSchedules.map((schedule) => <article className="management-row" key={schedule.id}><div className="class-color"><Clock3 size={18} /></div><div className="management-main"><strong>{weekday(schedule.dayOfWeek)}</strong><small>{formatLocalTime(schedule.startTime)}–{formatLocalTime(schedule.endTime)} · {group.organization.timezone}</small></div><div className="management-actions"><button className="secondary-button" onClick={() => setScheduleEdit(schedule)}>Edit</button><button className="secondary-button" disabled={busySchedule === schedule.id} onClick={() => void removeSchedule(schedule)}>{busySchedule === schedule.id ? 'Removing…' : 'Remove'}</button></div></article>)}{group.recurringSchedules.length === 0 && <div className="management-state">No weekly schedules yet. Add the first schedule for this group.</div>}</div>
        {group.archivedSchedules.length > 0 && <div className="management-list archived-schedule-list"><h3>Archived schedules</h3>{group.archivedSchedules.map((schedule) => <article className="management-row" key={schedule.id}><div className="class-color"><Clock3 size={18} /></div><div className="management-main"><strong>{weekday(schedule.dayOfWeek)} <span className="status-pill status-inactive">Archived</span></strong><small>{formatLocalTime(schedule.startTime)}–{formatLocalTime(schedule.endTime)} · {group.organization.timezone}</small></div></article>)}</div>}
      </section>
      <EnrollmentManagement classGroupId={group.id} onChanged={() => void load()} />
    </>}
    {editing && group && <ClassGroupForm instructors={instructors} group={group} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void load(); }} />}
    {scheduleEdit !== undefined && group && <ScheduleForm groupId={group.id} schedule={scheduleEdit} onClose={() => setScheduleEdit(undefined)} onSaved={() => { setScheduleEdit(undefined); void load(); }} />}
  </ManagementShell>;
}

function ClassGroupForm({ instructors, group, onClose, onSaved }: { instructors: Instructor[]; group: ClassGroup | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [instructorId, setInstructorId] = useState(group?.instructorId ?? instructors[0]?.id ?? '');
  const [capacity, setCapacity] = useState(String(group?.capacity ?? 20));
  const [status, setStatus] = useState(group?.status ?? 'ACTIVE');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const activeInstructors = instructors.filter((instructor) => instructor.status === 'ACTIVE');
  const retainedInactiveInstructor = group?.instructor.status === 'INACTIVE'
    ? group.instructor
    : undefined;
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
      const body = { name: name.trim(), description: description.trim() || null, instructorId, capacity: Number(capacity), ...(group ? { status } : {}) };
      await apiRequest(group ? `/class-groups/${group.id}` : '/class-groups', { method: group ? 'PATCH' : 'POST', ...jsonBody(body) });
      setSuccess(true); window.setTimeout(onSaved, 450);
    } catch (err) { if (err instanceof ApiError && err.fields) setErrors(err.fields); setError(errorText(err)); }
    finally { setSubmitting(false); lock.current = false; }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="student-modal management-form" role="dialog" aria-modal="true" aria-labelledby="class-form-title">
    <div className="modal-heading"><div className="modal-icon"><CalendarDays size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="modal-intro"><h2 id="class-form-title">{group ? 'Edit class group' : 'Add class group'}</h2><p>Set the primary instructor and the maximum active enrollment.</p></div>
    {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>Class group {group ? 'updated' : 'added'}</strong><p>Your class list is refreshing.</p></div></div> : <form noValidate onSubmit={submit}>
      <label>Class group name<input aria-label="Class group name" aria-invalid={Boolean(errors.name)} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Bharatanatyam Beginners — Saturday batch" />{errors.name && <small className="field-error" role="alert">{errors.name}</small>}</label>
      <label>Primary instructor<select aria-label="Primary instructor" aria-invalid={Boolean(errors.instructorId)} value={instructorId} onChange={(event) => setInstructorId(event.target.value)}><option value="">Choose instructor</option>{activeInstructors.map((instructor) => <option key={instructor.id} value={instructor.id}>{instructor.firstName} {instructor.lastName}</option>)}{retainedInactiveInstructor && <option value={retainedInactiveInstructor.id} disabled>{retainedInactiveInstructor.firstName} {retainedInactiveInstructor.lastName} — inactive (current assignment)</option>}</select>{errors.instructorId && <small className="field-error" role="alert">{errors.instructorId}</small>}{retainedInactiveInstructor && <small>Current inactive assignment is retained unless you select an active instructor.</small>}</label>
      <label>Maximum capacity<input aria-label="Maximum capacity" aria-invalid={Boolean(errors.capacity)} type="number" min="1" step="1" value={capacity} onChange={(event) => setCapacity(event.target.value)} />{errors.capacity && <small className="field-error" role="alert">{errors.capacity}</small>}{group && <small>Current active enrollment: {group.activeEnrollmentCount}</small>}</label>
      <label>Description <small>OPTIONAL</small><textarea aria-label="Description" value={description} onChange={(event) => setDescription(event.target.value)} rows={3} /></label>
      {group && <label>Status<select aria-label="Class group status" value={status} onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? 'Saving…' : group ? 'Save changes' : 'Add class group'}</button></div>
    </form>}
  </section></div>;
}

function ScheduleForm({ groupId, schedule, onClose, onSaved }: { groupId: string; schedule: Schedule | null; onClose: () => void; onSaved: () => void }) {
  const [dayOfWeek, setDayOfWeek] = useState(String(schedule?.dayOfWeek ?? 6));
  const [startTime, setStartTime] = useState(schedule?.startTime ?? '09:00');
  const [endTime, setEndTime] = useState(schedule?.endTime ?? '10:00');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    if (endTime <= startTime) { setError('End time must be after start time.'); setFieldErrors({ endTime: 'End time must be later than start time.' }); return; }
    lock.current = true; setSubmitting(true); setError(''); setFieldErrors({});
    try {
      await apiRequest(schedule ? `/class-groups/${groupId}/schedules/${schedule.id}` : `/class-groups/${groupId}/schedules`, {
        method: schedule ? 'PATCH' : 'POST', ...jsonBody({ dayOfWeek: Number(dayOfWeek), startTime, endTime })
      });
      setSuccess(true);
      window.setTimeout(onSaved, 450);
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ApiError) setFieldErrors(err.fields ?? {});
    }
    finally { setSubmitting(false); lock.current = false; }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="student-modal management-form" role="dialog" aria-modal="true" aria-labelledby="schedule-form-title">
    <div className="modal-heading"><div className="modal-icon"><Clock3 size={19} /></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="modal-intro"><h2 id="schedule-form-title">{schedule ? 'Edit weekly schedule' : 'Add weekly schedule'}</h2><p>Times are local to the organization timezone.</p></div>
    {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>Schedule {schedule ? 'updated' : 'added'}</strong><p>The weekly timetable is refreshing.</p></div></div> : <form noValidate onSubmit={submit}><label>Day of week<select aria-label="Day of week" value={dayOfWeek} onChange={(event) => setDayOfWeek(event.target.value)}>{WEEKDAYS.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}</select></label><div className="form-grid"><label>Start time<input aria-label="Start time" aria-invalid={Boolean(fieldErrors.startTime)} type="time" required value={startTime} onChange={(event) => { setStartTime(event.target.value); setError(''); setFieldErrors({}); }} />{fieldErrors.startTime && <small className="field-error" role="alert">{fieldErrors.startTime}</small>}</label><label>End time<input aria-label="End time" aria-invalid={Boolean(fieldErrors.endTime)} type="time" required value={endTime} onChange={(event) => { setEndTime(event.target.value); setError(''); setFieldErrors({}); }} />{fieldErrors.endTime && <small className="field-error" role="alert">{fieldErrors.endTime}</small>}</label></div>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? 'Saving…' : schedule ? 'Save schedule' : 'Add schedule'}</button></div></form>}
  </section></div>;
}
