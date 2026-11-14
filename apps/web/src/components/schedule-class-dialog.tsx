'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { LookupSelect } from './lookup-select';
import { ApiError, apiRequest, jsonBody, type ClassGroup, type Instructor, type ClassGroupInstructorAssignment } from '@/lib/management-api';

export type ScheduledClass = { id: string; sessionDate: string; classGroupId: string };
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
  const [h, m] = value ? value.split(':').map(Number) : [NaN, NaN];
  const period = h >= 12 ? 'PM' : 'AM';
  return <fieldset className="schedule-time-field" disabled={disabled}><legend>{label}</legend><div>
    <select aria-label={`${label} hour`} value={Number.isNaN(h) ? '' : String(h % 12 || 12)} onChange={(e) => { const hour = Number(e.target.value); onChange(`${String(hour % 12 + (period === 'PM' ? 12 : 0)).padStart(2, '0')}:${String(Number.isNaN(m) ? 0 : m).padStart(2, '0')}`); }}><option value="" disabled>Hour</option>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select>
    <span>:</span><select aria-label={`${label} minute`} value={Number.isNaN(m) ? '' : String(m)} onChange={(e) => onChange(`${String(Number.isNaN(h) ? 0 : h).padStart(2, '0')}:${e.target.value.padStart(2, '0')}`)}><option value="" disabled>Min</option>{Array.from({ length: 60 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, '0')}</option>)}</select>
    <select aria-label={`${label} AM/PM`} value={period} onChange={(e) => onChange(`${String((Number.isNaN(h) ? 0 : h % 12) + (e.target.value === 'PM' ? 12 : 0)).padStart(2, '0')}:${String(Number.isNaN(m) ? 0 : m).padStart(2, '0')}`)}><option>AM</option><option>PM</option></select>
  </div>{error && <small role="alert" className="field-error">{error}</small>}</fieldset>;
}

/** One-time creation only. Local wall-clock values go unchanged to the existing API. */
export function ScheduleClassDialog({ timeZone, initialDate, initialStartTime = '17:00', initialGroup, onClose, onScheduled }: {
  timeZone: string; initialDate?: string; initialStartTime?: string; initialGroup?: ClassGroup;
  onClose: () => void; onScheduled: (session: ScheduledClass) => void;
}) {
  const [group, setGroup] = useState<ClassGroup | undefined>(initialGroup);
  const [date, setDate] = useState(initialDate ?? organizationToday(timeZone));
  const [start, setStart] = useState(initialStartTime);
  const [end, setEnd] = useState(oneHourLater(initialStartTime));
  const [instructor, setInstructor] = useState<Instructor | null>(null);
  const [assignments, setAssignments] = useState<ClassGroupInstructorAssignment[]>([]);
  const [assignmentState, setAssignmentState] = useState('');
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
    panel.current?.querySelector<HTMLElement>('input,select,button')?.focus();
    return () => { document.body.style.overflow = previousOverflow; if (launcher?.isConnected) launcher.focus(); };
  }, []);
  useEffect(() => {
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
  const changeDate = (value: string) => { setDate(value); setResolution(''); setErrors({}); };
  const changeTime = (setter: (v: string) => void, value: string) => { setter(value); setResolution(''); setErrors({}); };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || uncertainOutcome) return;
    const next: Record<string, string> = {};
    if (!group || group.status !== 'ACTIVE') next.classGroupId = 'Choose an active class group.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) next.sessionDate = 'Choose a valid date.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) next.startTime = 'Choose a valid start time.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) next.endTime = 'End time must be later than start time on the same date.';
    if (!selectedInstructor || selectedInstructor.status !== 'ACTIVE') next.instructorId = 'Choose an active instructor.';
    setErrors(next); setError('');
    if (Object.keys(next).length) return;
    lock.current = true; setBusy(true);
    try {
      const result = await apiRequest<ScheduledClass>('/class-sessions', { method: 'POST', ...jsonBody({ classGroupId: group!.id, sessionDate: date, startTime: start, endTime: end, instructorId: selectedInstructor!.id, ...(resolution ? { ambiguousTimeResolution: resolution } : {}) }) });
      onScheduled(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not schedule this class. Please try again.');
      if (cause instanceof ApiError) setErrors(cause.fields ?? {});
      else setUncertainOutcome(true);
    } finally { lock.current = false; setBusy(false); }
  }
  const longDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T12:00:00Z`)) ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`)) : 'Choose a date';
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !lock.current) onClose(); }} onKeyDown={(e) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (!lock.current) onClose(); }
    if (e.key === 'Tab') {
      const controls = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]') ?? []).filter((el) => !el.closest('fieldset:disabled'));
      if (!controls.length) { e.preventDefault(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  }}><section ref={panel} className="student-modal schedule-class-dialog" role="dialog" aria-modal="true" aria-labelledby="schedule-class-title" aria-describedby="schedule-class-subtitle">
    <div className="modal-heading"><div><h2 id="schedule-class-title">Schedule Class</h2><p id="schedule-class-subtitle">Choose a class, date and time.</p></div><button type="button" className="icon-button" aria-label="Close Schedule Class" disabled={busy} onClick={onClose}><X size={18} /></button></div>
    <form className="management-form" onSubmit={submit} noValidate>
      <LookupSelect<ClassGroup> endpoint="/class-groups/lookup" label="Class group" status="ACTIVE" value={group?.id ?? ''} selectedOption={group} disabled={busy} renderOption={(g) => g.name} onChange={(_, g) => { setGroup(g ?? undefined); setAssignments([]); setInstructor(null); setExplicitInstructor(false); setResolution(''); }} />
      {errors.classGroupId && <small role="alert" className="field-error">{errors.classGroupId}</small>}
      <fieldset className="schedule-type" disabled={busy}><legend>Schedule type</legend><label><input type="radio" name="schedule-type" checked readOnly /> One-time</label><label><input type="radio" name="schedule-type" disabled /> Recurring <small>Coming soon</small></label></fieldset>
      <label>Date<input type="date" value={date} disabled={busy} aria-invalid={!!errors.sessionDate} onChange={(e) => changeDate(e.target.value)} />{errors.sessionDate && <small role="alert" className="field-error">{errors.sessionDate}</small>}</label>
      <p className="schedule-zone">All dates and times use {timeZone}.</p>
      <div className="form-grid"><TimeField label="Start Time" value={start} onChange={(v) => changeTime(setStart, v)} error={errors.startTime} disabled={busy} /><TimeField label="End Time" value={end} onChange={(v) => changeTime(setEnd, v)} error={errors.endTime} disabled={busy} /></div>
      <LookupSelect<Instructor> endpoint="/instructors/lookup" label="Instructor" status="ACTIVE" value={selectedInstructor?.id ?? ''} selectedOption={selectedInstructor} disabled={busy} renderOption={(i) => `${i.firstName} ${i.lastName}`} onChange={(_, i) => { setExplicitInstructor(true); setInstructor(i); }} />
      <small>{assignmentState || (assigned ? 'Defaults to the assignment for this date. Changes apply to this class only.' : 'No single active assignment found for this date. Choose an instructor for this class only.')}</small>
      {errors.instructorId && <small role="alert" className="field-error">{errors.instructorId}</small>}
      {(errors.ambiguousTimeResolution || resolution) && <label>Repeated local time<select aria-label="Repeated local time" value={resolution} disabled={busy} onChange={(e) => setResolution(e.target.value)}><option value="">Choose an occurrence</option><option value="EARLIER">Earlier occurrence</option><option value="LATER">Later occurrence</option></select><small>{errors.ambiguousTimeResolution}</small></label>}
      <section className="schedule-preview" aria-label="Schedule summary" aria-live="polite"><strong>{group?.name ?? 'Choose a class group'}</strong><span>{longDate}</span><span>{scheduleTimeLabel(start)} – {scheduleTimeLabel(end)} · {timeZone}</span><span>{selectedInstructor ? `${selectedInstructor.firstName} ${selectedInstructor.lastName}` : 'Choose an instructor'} · this class only</span><p>One class session will be scheduled.</p></section>
      {error && <div className="form-error" role="alert">{error}</div>}
      {uncertainOutcome && <p role="alert">The response was lost, so this class may already be scheduled. Close this dialog and check the Calendar before trying again.</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy || uncertainOutcome}>{busy ? 'Scheduling…' : 'Schedule Class'}</button></div>
    </form>
  </section></div>;
}
