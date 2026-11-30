'use client';
import { RecurrenceFields,recurrenceDefaults } from './recurrence-fields';
import { SessionMakeUpPanel } from './session-make-up-panel';
import {LookupSelect} from './lookup-select';


import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { EntityAutocomplete } from './entity-autocomplete';
import { ApiError, apiRequest, apiRequestPaginated, jsonBody, type ClassGroup, type Instructor, type ClassGroupInstructorAssignment } from '@/lib/management-api';

function lookup<T>(endpoint: string, search: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), pageSize: '25', status: 'ACTIVE' });
  if (search) params.set('search', search);
  return apiRequestPaginated<T>(`${endpoint}?${params}`, { signal });
}
const loadClassGroups = (search: string, page: number, signal: AbortSignal) => lookup<ClassGroup>('/class-groups/lookup', search, page, signal);
const loadInstructors = (search: string, page: number, signal: AbortSignal) => lookup<Instructor>('/instructors/lookup', search, page, signal);

export type ScheduledClass = { id: string | null; sessionDate: string; classGroupId: string };
export function organizationToday(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function oneHourLater(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h < 23 ? `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}` : '';
}
export function scheduleTimeLabel(time: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'Choose time';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function TimeField({ label, value, onChange, error, disabled }: { label: string; value: string; onChange: (value: string) => void; error?: string; disabled: boolean }) {
  const errorId = useId();
  const [h, m] = value ? value.split(':').map(Number) : [NaN, NaN];
  const period = h >= 12 ? 'PM' : 'AM';
  return <fieldset className="schedule-time-field" data-field={label === 'Start Time' ? 'startTime' : 'endTime'} disabled={disabled} aria-describedby={error ? errorId : undefined}><legend>{label}</legend><div>
    <select aria-invalid={!!error} aria-describedby={error ? errorId : undefined} aria-label={`${label} hour`} value={Number.isNaN(h) ? '' : String(h % 12 || 12)} onChange={(e) => { const hour = Number(e.target.value); onChange(`${String(hour % 12 + (period === 'PM' ? 12 : 0)).padStart(2, '0')}:${String(Number.isNaN(m) ? 0 : m).padStart(2, '0')}`); }}><option value="" disabled>Hour</option>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select>
    <span>:</span><select aria-invalid={!!error} aria-describedby={error ? errorId : undefined} aria-label={`${label} minute`} value={Number.isNaN(m) ? '' : String(m)} onChange={(e) => onChange(`${String(Number.isNaN(h) ? 0 : h).padStart(2, '0')}:${e.target.value.padStart(2, '0')}`)}><option value="" disabled>Min</option>{Array.from({ length: 60 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, '0')}</option>)}</select>
    <select aria-invalid={!!error} aria-describedby={error ? errorId : undefined} aria-label={`${label} AM/PM`} value={period} onChange={(e) => onChange(`${String((Number.isNaN(h) ? 0 : h % 12) + (e.target.value === 'PM' ? 12 : 0)).padStart(2, '0')}:${String(Number.isNaN(m) ? 0 : m).padStart(2, '0')}`)}><option>AM</option><option>PM</option></select>
  </div>{error && <small id={errorId} role="alert" className="field-error">{error}</small>}</fieldset>;
}

/** Shared one-time and recurring creation. Local wall-clock values go unchanged to the existing API. */
export function ScheduleClassDialog({ timeZone, initialDate, initialStartTime = '17:00', initialGroup, onClose, onScheduled }: {
  timeZone: string; initialDate?: string; initialStartTime?: string; initialGroup?: ClassGroup;
  onClose: () => void; onScheduled: (session: ScheduledClass) => void;
}) {
  const [acceptMakeUp,setAcceptMakeUp]=useState<boolean|null>(null);const acceptTouched=useRef(false);
  useEffect(()=>{const a=new AbortController();apiRequest<{acceptMakeUpBookingsByDefault:boolean}>('/organization/scheduling-preferences',{signal:a.signal}).then(p=>{if(!a.signal.aborted&&!acceptTouched.current)setAcceptMakeUp(p.acceptMakeUpBookingsByDefault??false)}).catch(()=>{});return()=>a.abort()},[]);
  const [recurring,setRecurring]=useState(false),[recurrence,setRecurrence]=useState(()=>recurrenceDefaults(initialDate??organizationToday(timeZone)));
  const commandKey=useRef<string|null>(null);
  const [section,setSection]=useState(''),[location,setLocation]=useState(''),[capacity,setCapacity]=useState('');
  const dateId = useId();
  const dateErrorId = useId();
  const resolutionErrorId = useId();
  const focusRequest = useRef<string | null>(null);
  const initialGroupPresent = useRef(!!initialGroup);
  const [timeTouched, setTimeTouched] = useState(false);
  const [group, setGroup] = useState<ClassGroup | undefined>(initialGroup);
  const [date, setDate] = useState(initialDate ?? organizationToday(timeZone));
  const [start, setStart] = useState(initialStartTime);
  const [end, setEnd] = useState(oneHourLater(initialStartTime));
  const [instructor, setInstructor] = useState<Instructor | null>(null);
  const [assignments, setAssignments] = useState<ClassGroupInstructorAssignment[]>([]);
  const [assignmentState, setAssignmentState] = useState(initialGroup ? 'Loading instructor assignment…' : '');
  const [explicitInstructor, setExplicitInstructor] = useState(false);
  const [resolution, setResolution] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertainOutcome, setUncertainOutcome] = useState(false);
  const lock = useRef(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const launcher = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector<HTMLElement>(initialGroupPresent.current ? '[data-field="sessionDate"]' : '[data-field="classGroupId"]')?.focus();
    return () => { document.body.style.overflow = previousOverflow; if (launcher?.isConnected) launcher.focus(); };
  }, []);
  useEffect(() => {
    setSection('');
    if (!group) return;
    let active = true;
    apiRequest<{ assignments: ClassGroupInstructorAssignment[] }>(`/class-groups/${group.id}/instructor-assignments`).then((result) => {
      if (active) { setAssignments(result.assignments ?? []); setAssignmentState(''); }
    }).catch(() => { if (active) setAssignmentState('Could not load instructor assignments. Choose an instructor for this class.'); });
    return () => { active = false; };
  }, [group]);
  // Assignment dates are organization-local half-open dates. Never use the compatibility mirror.
  const applicable = assignments.filter((a) => a.effectiveFrom.slice(0, 10) <= date && (!a.effectiveTo || date < a.effectiveTo.slice(0, 10)) && a.instructor.status === 'ACTIVE');
  const assigned = applicable.length === 1 ? applicable[0].instructor as Instructor : null;
  const selectedInstructor = explicitInstructor ? instructor : assigned;
  function clearErrors(...fields: string[]) {
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !fields.includes(key))));
    setError('');
  }
  const changeDate = (value: string) => { setDate(value); setResolution(''); clearErrors('sessionDate', 'startTime', 'endTime', 'ambiguousTimeResolution'); };
  const changeTime = (setter: (v: string) => void, value: string) => { setter(value); setTimeTouched(true); setResolution(''); clearErrors('startTime', 'endTime', 'ambiguousTimeResolution'); };
  const validClock = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const earlyRangeError = timeTouched && validClock(start) && validClock(end) && end <= start ? 'End time must be later than start time on the same date.' : '';
  const endError = errors.endTime || earlyRangeError;
  useEffect(() => {
    const field = focusRequest.current;
    if (!field) return;
    focusRequest.current = null;
    const element = panel.current?.querySelector<HTMLElement>(`[data-field="${field}"]`);
    if (element?.matches('input,select,button,[tabindex]')) element.focus();
    else element?.querySelector<HTMLElement>('input,select,button')?.focus();
  }, [errors, error]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || uncertainOutcome) return;
    const next: Record<string, string> = {};
    if (!group || group.status !== 'ACTIVE') next.classGroupId = 'Select a class from the suggestions.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) next.sessionDate = 'Choose a valid date.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) next.startTime = 'Choose a valid start time.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) next.endTime = 'End time must be later than start time on the same date.';
    if (!selectedInstructor || selectedInstructor.status !== 'ACTIVE') next.instructorId = 'Choose an active instructor.';
    if(recurring&&(!recurrence.weekdays.length||recurrence.intervalWeeks<1||recurrence.intervalWeeks>52))next.form='Choose at least one weekday and a week interval from 1 to 52.';
    focusRequest.current = Object.keys(next)[0] ?? null;
    setErrors(next); setError('');
    if (Object.keys(next).length) return;
    lock.current = true; setBusy(true);
    try {
      const result = await apiRequest<ScheduledClass>(recurring?'/recurring-classes':'/class-sessions', { method: 'POST', ...jsonBody({ ...(recurring?{weekdays:recurrence.weekdays,intervalWeeks:recurrence.intervalWeeks,endType:recurrence.endType,...(recurrence.endType==='DATE'?{endDate:recurrence.endDate}:{}),...(recurrence.endType==='COUNT'?{occurrenceCount:recurrence.occurrenceCount}:{}),idempotencyKey:commandKey.current??(commandKey.current=crypto.randomUUID())}:{}), ...(acceptMakeUp!==null?{acceptMakeUpBookings:acceptMakeUp}:{}), classGroupId: group!.id, sessionDate: date, startTime: start, endTime: end, instructorId: selectedInstructor!.id, ...(resolution ? { ambiguousTimeResolution: resolution } : {}),...(section?{attendanceSectionId:section}:{}),...(location.trim()?{location:location.trim()}:{}),...(capacity?{capacityLimit:Number(capacity)}:{}) }) });
      onScheduled(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not schedule this class. Please try again.');
      if (cause instanceof ApiError) {
        const fields = cause.fields ?? {};
        focusRequest.current = ['classGroupId', 'sessionDate', 'startTime', 'endTime', 'instructorId', 'ambiguousTimeResolution'].find((key) => fields[key]) ?? 'form';
        setErrors(fields);
      }
      else { focusRequest.current = 'form'; setUncertainOutcome(true); }
    } finally { lock.current = false; setBusy(false); }
  }
  const longDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T12:00:00Z`)) ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`)) : 'Choose a date';
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !lock.current) onClose(); }} onKeyDown={(e) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (!lock.current) onClose(); }
    if (e.key === 'Tab') {
      const controls = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]') ?? []).filter((el) => el.tabIndex >= 0 && !el.closest('fieldset:disabled'));
      if (!controls.length) { e.preventDefault(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  }}><section ref={panel} className="student-modal schedule-class-dialog" role="dialog" aria-modal="true" aria-labelledby="schedule-class-title" aria-describedby="schedule-class-subtitle">
    <div className="modal-heading"><div><h2 id="schedule-class-title">Schedule Class</h2><p id="schedule-class-subtitle">Choose a class, date and time.</p></div><button type="button" className="icon-button" aria-label="Close Schedule Class" disabled={busy} onClick={onClose}><X size={18} /></button></div>
    <form className="management-form" onSubmit={submit} noValidate>
      <EntityAutocomplete<ClassGroup> label="Class Group" placeholder="Start typing a class name..." required fieldName="classGroupId" invalidSelectionMessage="Select a class from the suggestions."
        value={group ?? null} disabled={busy} getLabel={(g) => g.name} loadOptions={loadClassGroups} error={errors.classGroupId}
        onChange={(g) => { clearErrors('classGroupId', 'instructorId'); setGroup(g ?? undefined); setAssignmentState(g ? 'Loading instructor assignment…' : ''); setAssignments([]); setInstructor(null); setExplicitInstructor(false); setResolution(''); }} />
      <fieldset className="schedule-type recurrence-type"><legend>Schedule type</legend><label><input type="radio" name="schedule-type" value="one-time" checked={!recurring} disabled={busy} onChange={()=>{setRecurring(false);commandKey.current=null}}/>One-time</label><label><input type="radio" name="schedule-type" value="recurring" checked={recurring} disabled={busy} onChange={()=>{setRecurring(true);commandKey.current=null}}/>Recurring</label></fieldset>
      <div><label htmlFor={dateId}>{recurring?'Start date':'Date'}</label><input id={dateId} data-field="sessionDate" type="date" value={date} disabled={busy} aria-invalid={!!errors.sessionDate} aria-describedby={errors.sessionDate ? dateErrorId : undefined} onChange={(e) => changeDate(e.target.value)} />{errors.sessionDate && <small id={dateErrorId} role="alert" className="field-error">{errors.sessionDate}</small>}</div>
      {recurring&&<RecurrenceFields value={recurrence} onChange={v=>{setRecurrence(v);commandKey.current=null}} disabled={busy}/>}
      {group&&<LookupSelect<{id:string;name:string}> key={`attendance-section:${group.id}`} label="Attendance section" endpoint={`/class-groups/${group.id}/attendance-sections`} value={section} onChange={setSection} renderOption={s=>s.name} placeholder="Optional; legacy group-wide roster"/>}
      <div className="form-grid"><label>Location<input aria-label="Session location" maxLength={200} value={location} onChange={e=>setLocation(e.target.value)}/></label><label>Session capacity<input aria-label="Session capacity" type="number" min={1} max={group?.capacity??10000} value={capacity} placeholder={String(group?.capacity??'Class Group limit')} onChange={e=>setCapacity(e.target.value)}/><small>Blank inherits Class Group capacity. A lower limit is enforced against regular and confirmed make-up participants.</small></label></div>
      <SessionMakeUpPanel checked={acceptMakeUp??false} disabled={busy} onChange={checked=>{acceptTouched.current=true;setAcceptMakeUp(checked)}}/><p className="schedule-zone">All dates and times use {timeZone}.</p>
      <div className="form-grid"><TimeField label="Start Time" value={start} onChange={(v) => changeTime(setStart, v)} error={errors.startTime} disabled={busy} /><TimeField label="End Time" value={end} onChange={(v) => changeTime(setEnd, v)} error={endError} disabled={busy} /></div>
      <EntityAutocomplete<Instructor> key={`instructor:${group?.id ?? 'no-group'}`} label="Instructor" placeholder="Start typing an instructor name..." required fieldName="instructorId" invalidSelectionMessage="Select an instructor from the suggestions."
        value={selectedInstructor} disabled={busy} getLabel={(i) => `${i.firstName} ${i.lastName}`} loadOptions={loadInstructors} error={errors.instructorId}
        onChange={(i) => { clearErrors('instructorId'); setExplicitInstructor(true); setInstructor(i); }} />
      <small>{!group ? 'Select a class to suggest its instructor.' : assignmentState || (assigned ? 'Suggested for this date. Changes apply to this class only.' : 'Choose an instructor for this class only.')}</small>
      {(errors.ambiguousTimeResolution || resolution) && <label>Repeated local time<select data-field="ambiguousTimeResolution" aria-invalid={!!errors.ambiguousTimeResolution} aria-describedby={errors.ambiguousTimeResolution ? resolutionErrorId : undefined} aria-label="Repeated local time" value={resolution} disabled={busy} onChange={(e) => setResolution(e.target.value)}><option value="">Choose an occurrence</option><option value="EARLIER">Earlier occurrence</option><option value="LATER">Later occurrence</option></select><small id={resolutionErrorId} className="field-error" role="alert">{errors.ambiguousTimeResolution}</small></label>}
      <section className="schedule-preview" aria-label="Schedule summary" aria-live="polite"><strong>{group?.name ?? 'Choose a class group'}</strong><span>{longDate} · {scheduleTimeLabel(start)} – {scheduleTimeLabel(end)}</span><span>{selectedInstructor ? `${selectedInstructor.firstName} ${selectedInstructor.lastName}` : 'Choose an instructor'} · this class only</span><p>{errors.startTime || endError ? 'Check the time range before scheduling.' : recurring?'A recurring series will be scheduled.':'One class session will be scheduled.'}</p></section>
      {error && <div className="form-error" data-field="form" tabIndex={-1} role="alert">{error}</div>}
      {uncertainOutcome && <p role="alert">The response was lost, so this class may already be scheduled. Close this dialog and check the Calendar before trying again.</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy || uncertainOutcome}>{busy ? 'Scheduling…' : 'Schedule Class'}</button></div>
    </form>
  </section></div>;
}
