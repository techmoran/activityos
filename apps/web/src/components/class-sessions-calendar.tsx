'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, List, LoaderCircle, Plus, RefreshCw, X } from 'lucide-react';
import { ManagementShell } from './management-shell';
import { LookupSelect } from './lookup-select';
import { apiRequestPaginated } from '@/lib/management-api';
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
  startsAt: string; endsAt: string; scheduleVersionId: string; timezoneVersionId: string;
  timezoneProvenance: string; recurrenceProvenance: string; instructorAssignmentId: string;
  instructorAssignmentProvenance: string; ambiguousTimeResolution: 'EARLIER' | 'LATER' | null;
  classGroup: { id: string; name: string; status: string };
  instructor: { id: string; firstName: string; lastName: string; status: string };
};
type CalendarEntry = Session | ProjectedOccurrence;
type DiagnosticCode =
  | 'NO_EFFECTIVE_SCHEDULE_VERSION' | 'AMBIGUOUS_SCHEDULE_VERSION' | 'INVALID_RECURRENCE_CONFIGURATION'
  | 'NO_EFFECTIVE_TIMEZONE_VERSION' | 'INVALID_TIMEZONE_IDENTIFIER' | 'AMBIGUOUS_TIMEZONE_VERSION' | 'DST_GAP'
  | 'PAUSED' | 'NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT' | 'AMBIGUOUS_INSTRUCTOR_ASSIGNMENT'
  | 'CROSS_ORGANIZATION_INSTRUCTOR_ASSIGNMENT' | 'INACTIVE_ASSIGNED_INSTRUCTOR' | 'OVERLAPPING_OCCURRENCES'
  | 'INVALID_PAUSE_CONFIGURATION';
type ApiDiagnostic = {
  reasonCode: DiagnosticCode; message: string; classGroupId: string; scheduleId?: string;
  occurrenceDate?: string; rangeStart?: string; rangeEnd?: string; relatedOccurrenceKeys?: string[];
  conflictKind?: 'CLASS_GROUP' | 'INSTRUCTOR';
};
type PauseOccurrence = {
  scheduleId: string; classGroupId: string; classGroupName: string; localDate: string;
  localStartTime: string; localEndTime: string; pauseStartsOn: string; pauseEndsBefore: string | null;
  timezone: string | null;
};
type UnresolvedOccurrence = {
  scheduleId: string; classGroupId: string; classGroupName: string; localDate: string;
  localStartTime: string; localEndTime: string; reasonCodes: DiagnosticCode[];
  timezone?: string; startsAt?: string; endsAt?: string;
};
type CalendarResponse = {
  timeZone: string;
  entries: CalendarEntry[];
  skippedOccurrences: { scheduleId: string; classGroupId: string; classGroupName: string; sessionDate: string; startTime: string; endTime: string; reason: string }[];
  pauseSuppressedOccurrences: PauseOccurrence[];
  unresolvedOccurrences: UnresolvedOccurrence[];
  diagnostics: ApiDiagnostic[];
};
type CalendarDiagnosticItem = {
  key: string; reasonCode: DiagnosticCode; classGroupId: string; classGroupName: string;
  scheduleId?: string; date?: string; rangeEnd?: string; startTime?: string; endTime?: string;
  timeZone?: string; message: string; relatedOccurrenceKeys?: string[]; conflictKind?: 'CLASS_GROUP' | 'INSTRUCTOR';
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
type Dialog = 'create' | 'edit' | 'reschedule' | 'cancel' | 'generate' | 'details' | 'projection-details' | 'materialize' | null;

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

const DIAGNOSTIC_MESSAGES: Record<DiagnosticCode, string> = {
  NO_EFFECTIVE_SCHEDULE_VERSION: 'No recurring schedule version applies on this date.',
  AMBIGUOUS_SCHEDULE_VERSION: 'More than one recurring schedule version applies on this date.',
  INVALID_RECURRENCE_CONFIGURATION: 'The recurring schedule settings could not be used.',
  NO_EFFECTIVE_TIMEZONE_VERSION: 'The organization timezone could not be determined for this occurrence.',
  INVALID_TIMEZONE_IDENTIFIER: 'The organization has an invalid timezone setting.',
  AMBIGUOUS_TIMEZONE_VERSION: 'More than one organization timezone version matches this occurrence.',
  DST_GAP: 'This local start time does not exist during the daylight saving clock change.',
  PAUSED: 'This recurring class is paused for this date.',
  NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT: 'No instructor assignment applies on this date.',
  AMBIGUOUS_INSTRUCTOR_ASSIGNMENT: 'More than one instructor assignment applies on this date.',
  CROSS_ORGANIZATION_INSTRUCTOR_ASSIGNMENT: 'The instructor assignment could not be verified for this organization.',
  INACTIVE_ASSIGNED_INSTRUCTOR: 'The assigned instructor is inactive.',
  OVERLAPPING_OCCURRENCES: 'This occurrence overlaps another timetable occurrence and was not projected.',
  INVALID_PAUSE_CONFIGURATION: 'More than one schedule pause applies on this date.'
};

function makeDiagnosticKey(reasonCode: DiagnosticCode, classGroupId: string, scheduleId?: string, date?: string, rangeEnd?: string) {
  return [reasonCode, classGroupId, scheduleId ?? '', date ?? '', rangeEnd ?? ''].join(':');
}

function collectCalendarDiagnostics(
  response: CalendarResponse,
  groups: ClassGroup[]
): CalendarDiagnosticItem[] {
  const groupNames = new Map(groups.map((group) => [group.id, group.name]));
  const apiItems = new Map<string, ApiDiagnostic>();
  for (const item of response.diagnostics ?? []) {
    apiItems.set(makeDiagnosticKey(item.reasonCode, item.classGroupId, item.scheduleId, item.occurrenceDate, item.rangeEnd), item);
  }
  const items = new Map<string, CalendarDiagnosticItem>();
  const add = (item: Omit<CalendarDiagnosticItem, 'key' | 'message'> & { message?: string }) => {
    const key = makeDiagnosticKey(item.reasonCode, item.classGroupId, item.scheduleId, item.date, item.rangeEnd);
    const existing = items.get(key);
    if (existing) {
      items.set(key, {
        ...existing,
        relatedOccurrenceKeys: [...new Set([...(existing.relatedOccurrenceKeys ?? []), ...(item.relatedOccurrenceKeys ?? [])])],
        conflictKind: existing.conflictKind ?? item.conflictKind
      });
      return;
    }
    const apiItem = apiItems.get(key);
    items.set(key, {
      ...item,
      key,
      classGroupName: item.classGroupName || groupNames.get(item.classGroupId) || 'Class group',
      message: item.message || DIAGNOSTIC_MESSAGES[item.reasonCode] || apiItem?.message || humanReason(item.reasonCode),
      relatedOccurrenceKeys: item.relatedOccurrenceKeys ?? apiItem?.relatedOccurrenceKeys,
      conflictKind: item.conflictKind ?? apiItem?.conflictKind
    });
  };

  for (const pause of response.pauseSuppressedOccurrences ?? []) {
    add({ reasonCode: 'PAUSED', classGroupId: pause.classGroupId, classGroupName: pause.classGroupName,
      scheduleId: pause.scheduleId, date: pause.localDate, startTime: pause.localStartTime,
      endTime: pause.localEndTime, timeZone: pause.timezone ?? undefined });
  }
  for (const occurrence of response.unresolvedOccurrences ?? []) {
    for (const reasonCode of occurrence.reasonCodes) {
      add({ reasonCode, classGroupId: occurrence.classGroupId, classGroupName: occurrence.classGroupName,
        scheduleId: occurrence.scheduleId, date: occurrence.localDate, startTime: occurrence.localStartTime,
        endTime: occurrence.localEndTime, timeZone: occurrence.timezone });
    }
  }
  for (const skipped of response.skippedOccurrences ?? []) {
    if (skipped.reason !== 'NONEXISTENT_LOCAL_TIME') continue;
    add({ reasonCode: 'DST_GAP', classGroupId: skipped.classGroupId, classGroupName: skipped.classGroupName,
      scheduleId: skipped.scheduleId, date: skipped.sessionDate, startTime: skipped.startTime, endTime: skipped.endTime });
  }
  for (const diagnostic of response.diagnostics ?? []) {
    add({ reasonCode: diagnostic.reasonCode, classGroupId: diagnostic.classGroupId,
      classGroupName: groupNames.get(diagnostic.classGroupId) || 'Class group', scheduleId: diagnostic.scheduleId,
      date: diagnostic.occurrenceDate ?? diagnostic.rangeStart, rangeEnd: diagnostic.rangeEnd,
      message: DIAGNOSTIC_MESSAGES[diagnostic.reasonCode] || diagnostic.message,
      relatedOccurrenceKeys: diagnostic.relatedOccurrenceKeys, conflictKind: diagnostic.conflictKind });
  }
  return [...items.values()].sort((left, right) =>
    (left.date ?? '').localeCompare(right.date ?? '') || left.classGroupName.localeCompare(right.classGroupName) ||
    left.reasonCode.localeCompare(right.reasonCode)
  );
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
  const router = useRouter();
  const materializeLock = useRef(false);
  const materializeRequest = useRef<AbortController | null>(null);
  const [materializeNeedsRefresh, setMaterializeNeedsRefresh] = useState(false);
  useEffect(() => () => materializeRequest.current?.abort(), []);
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [timeZone, setTimeZone] = useState('America/Los_Angeles');
  const [weekStart, setWeekStart] = useState('');
  const [view, setView] = useState<View>('week');
  const [sessions, setSessions] = useState<CalendarEntry[]>([]);
  const [skippedOccurrences, setSkippedOccurrences] = useState<CalendarResponse['skippedOccurrences']>([]);
  const [pauseSuppressedOccurrences, setPauseSuppressedOccurrences] = useState<PauseOccurrence[]>([]);
  const [unresolvedOccurrences, setUnresolvedOccurrences] = useState<UnresolvedOccurrence[]>([]);
  const [apiDiagnostics, setApiDiagnostics] = useState<ApiDiagnostic[]>([]);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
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
  const createActionHandled = useRef(false);
  const sessionSaveLock = useRef(false);
  const sessionDialog = useRef<HTMLElement>(null);

  const dates = useMemo(() => weekStart ? weekDates(weekStart) : [], [weekStart]);
  const weekEnd = dates[6] ?? '';
  const diagnosticItems = useMemo(() => collectCalendarDiagnostics({
    timeZone, entries: sessions, skippedOccurrences, pauseSuppressedOccurrences, unresolvedOccurrences, diagnostics: apiDiagnostics
  }, groups), [timeZone, sessions, skippedOccurrences, pauseSuppressedOccurrences, unresolvedOccurrences, apiDiagnostics, groups]);
  const visibleInstructors = instructors.filter((instructor) => instructor.status === 'ACTIVE' || instructor.id === selected?.instructorId);
  const selectedGroup = groups.find((group) => group.id === generationGroupId);
  const generationSchedules = selectedGroup?.recurringSchedules ?? [];

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const organization = await apiRequest<{ id: string; name: string; timezone: string }>('/organization');
      const zone = organization.timezone;
      setTimeZone(zone);
      setWeekStart((current) => current || mondayOf(localDateInZone(zone)));
      const today = localDateInZone(zone);
      setGenerationFrom(today);
      setGenerationTo(shiftDate(today, 55));
      const params = new URLSearchParams(window.location.search);
      if (params.get('action') === 'create' && !createActionHandled.current) {
        createActionHandled.current = true;
        const firstResult = await apiRequestPaginated<ClassGroup>('/class-groups/lookup?page=1&pageSize=1&status=ACTIVE');
        const firstGroup = firstResult.data[0];
        if (firstGroup) setGroups([firstGroup]);
        setSelected(null);
        setForm({ ...EMPTY_FORM, sessionDate: today, classGroupId: firstGroup?.id ?? '', instructorId: firstGroup?.instructorId ?? '' });
        setError(''); setSuccess(''); setDialog('create');
      }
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
      setSkippedOccurrences(result.skippedOccurrences ?? []);
      setPauseSuppressedOccurrences(result.pauseSuppressedOccurrences ?? []);
      setUnresolvedOccurrences(result.unresolvedOccurrences ?? []);
      setApiDiagnostics(result.diagnostics ?? []);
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

  const openCreate = useCallback((initialDate?: string, initialStartTime?: string) => {
    if (busy || dialog) return;
    const sessionDate = initialDate ?? localDateInZone(timeZone);
    const startTime = initialStartTime ?? EMPTY_FORM.startTime;
    const endMinutes = minuteOfDay(startTime) + minuteOfDay(EMPTY_FORM.endTime) - minuteOfDay(EMPTY_FORM.startTime);
    // Slots only offer times for which the existing duration fits within the local date.
    const endTime = initialStartTime ? `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}` : EMPTY_FORM.endTime;
    setSelected(null); setSelectedProjection(null);
    setForm({ ...EMPTY_FORM, sessionDate, startTime, endTime });
    setError(''); setSuccess(''); setDialog('create');
  }, [timeZone, busy, dialog]);
  useEffect(() => {
    if (dialog === 'create') sessionDialog.current?.querySelector<HTMLInputElement>('input')?.focus();
    if (dialog === 'materialize') sessionDialog.current?.querySelector<HTMLButtonElement>('.modal-actions button')?.focus();
  }, [dialog]);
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
  async function materializeForAttendance() {
    if (!selectedProjection || busy || materializeLock.current || materializeNeedsRefresh) return;
    materializeLock.current = true;
    const abort = new AbortController(); materializeRequest.current = abort;
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ session: Omit<Session, 'entryType'>; created: boolean }>(`/class-groups/${selectedProjection.classGroupId}/schedules/${selectedProjection.scheduleId}/materialize`, {
        method: 'POST', signal: abort.signal, ...jsonBody({
          sourceOccurrenceDate: selectedProjection.sessionDate,
          expectedScheduleVersionId: selectedProjection.scheduleVersionId,
          expectedTimezoneVersionId: selectedProjection.timezoneVersionId,
          expectedInstructorAssignmentId: selectedProjection.instructorAssignmentId
        })
      });
      if (abort.signal.aborted) return;
      if (result.session.status === 'CANCELLED') {
        setSelected({ ...result.session, entryType: 'PERSISTED' }); setSelectedProjection(null); setDialog('details');
        setSuccess(result.session.rescheduledTo ? 'This occurrence was rescheduled. Open attendance for its linked replacement.' : 'This saved occurrence is cancelled. It was not recreated; new attendance cannot be initialized.');
      } else {
        setDialog(null);
        router.push(`/class-sessions/${result.session.id}/attendance`);
      }
    } catch (cause) {
      if (!abort.signal.aborted) {
        setError(errorText(cause));
        setMaterializeNeedsRefresh(cause instanceof ApiError && (cause.status === 409 || cause.status === 404));
      }
    } finally {
      materializeLock.current = false;
      if (!abort.signal.aborted) setBusy(false);
    }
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
    if (busy || sessionSaveLock.current) return;
    sessionSaveLock.current = true;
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
    finally { sessionSaveLock.current = false; setBusy(false); }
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
        <div className="session-top-actions"><button className="secondary-button" disabled={catalogLoading} onClick={() => { setGenerationResult(null); setError(''); setDialog('generate'); }}><RefreshCw size={15} /> Generate Sessions</button><button className="primary-button" onClick={() => openCreate()}><Plus size={16} /> One-time Session</button></div>
      </div>
      {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
      {success && <div className="session-success" role="status">{success}<button aria-label="Dismiss message" onClick={() => setSuccess('')}><X size={15} /></button></div>}
      <section className="panel sessions-toolbar">
        <div className="session-week-controls"><button className="secondary-button today-button" onClick={jumpToToday}>Today</button><button className="icon-button week-arrow" aria-label="Previous week" onClick={() => changeWeek(-1)}><ChevronLeft size={18} /></button><button className="icon-button week-arrow" aria-label="Next week" onClick={() => changeWeek(1)}><ChevronRight size={18} /></button><h2>{weekTitle}</h2></div>
        <div className="session-view-toggle" role="group" aria-label="Calendar display"><button className={view === 'week' ? 'selected' : ''} onClick={() => setView('week')}><CalendarDays size={14} /> Week</button><button className={view === 'list' ? 'selected' : ''} onClick={() => setView('list')}><List size={14} /> List</button></div>
        <div className="session-filters">
          <LookupSelect<ClassGroup> endpoint="/class-groups/lookup" label="Filter by class group" status="ALL" value={classGroupFilter} selectedOption={groups.find((group) => group.id === classGroupFilter)} onChange={(id, group) => { setClassGroupFilter(id); if (group) setGroups((current) => current.some((item) => item.id === group.id) ? current : [...current, group]); }} renderOption={(group) => group.name} placeholder="Search all groups" />
          <LookupSelect<Instructor> endpoint="/instructors/lookup" label="Instructor filter" status="ALL" value={instructorFilter} selectedOption={instructors.find((instructor) => instructor.id === instructorFilter)} onChange={(id, instructor) => { setInstructorFilter(id); if (instructor) setInstructors((current) => current.some((item) => item.id === instructor.id) ? current : [...current, instructor]); }} renderOption={(instructor) => `${instructor.firstName} ${instructor.lastName}`} placeholder="Search instructors" />
          <label><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="SCHEDULED">Scheduled</option><option value="CANCELLED">Cancelled</option><option value="COMPLETED">Completed</option></select></label>
        </div>
      </section>
      <div className="session-zone-note"><span className="zone-dot" /> Calendar week uses <strong>{timeZone}</strong>; entries show their effective timezone when it differs.</div>
      <section className={`calendar-diagnostics ${diagnosticItems.length ? 'has-issues' : 'clear'}`} aria-label="Scheduling diagnostics">
        <div className="calendar-diagnostics-heading">
          <strong>{diagnosticItems.length ? `${diagnosticItems.length} scheduling note${diagnosticItems.length === 1 ? '' : 's'} this week` : 'No scheduling issues this week'}</strong>
          {diagnosticItems.length > 0 && <button type="button" aria-expanded={showDiagnostics} onClick={() => setShowDiagnostics((shown) => !shown)}>
            {showDiagnostics ? 'Hide details' : 'View details'}
          </button>}
        </div>
        {showDiagnostics && diagnosticItems.length > 0 && <ul className="calendar-diagnostics-list">
          {diagnosticItems.map((item) => <li key={item.key} data-reason-code={item.reasonCode}>
            <span className="calendar-diagnostic-date">{item.date ? dateLabel(item.date, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Schedule'}{item.rangeEnd && item.rangeEnd !== item.date ? ` – ${dateLabel(item.rangeEnd, { month: 'short', day: 'numeric' })}` : ''}</span>
            <span className="calendar-diagnostic-content"><strong>{item.classGroupName}</strong><span>{item.message}</span>
              {(item.startTime || item.timeZone) && <small>{item.startTime && item.endTime ? `${timeLabel(item.startTime)}–${timeLabel(item.endTime)}` : ''}{item.timeZone ? `${item.startTime ? ' · ' : ''}${item.timeZone}` : ''}</small>}
              {item.conflictKind && <small>Conflict type: {item.conflictKind === 'INSTRUCTOR' ? 'instructor timetable' : 'class group timetable'}</small>}
            </span>
          </li>)}
        </ul>}
      </section>
      {loading ? <div className="panel session-loading"><LoaderCircle className="spin" size={19} /> Loading calendar…</div> : view === 'week' ? <WeekCalendar dates={dates} sessions={sessions} timeZone={timeZone} onOpen={openEntryDetails} onCreate={openCreate} /> : <SessionList sessions={sessions} timeZone={timeZone} onOpen={openEntryDetails} onEdit={(session) => { setSelected(session); setSelectedProjection(null); setDialog('edit'); setForm({ sessionDate: session.sessionDate, startTime: session.startTime, endTime: session.endTime, classGroupId: session.classGroupId, instructorId: session.instructorId, ambiguousTimeResolution: '' }); }} onCancel={(session) => { setSelected(session); setSelectedProjection(null); setCancelReason(''); setError(''); setDialog('cancel'); }} />}
      <footer className="sessions-footer">{sessions.length} timetable entr{sessions.length === 1 ? 'y' : 'ies'} in this week · Organization timezone: {timeZone}</footer>
    </section>

    {dialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) { setDialog(null); setError(''); } }}>
      <section ref={sessionDialog} className="student-modal session-modal" role="dialog" aria-modal="true" aria-labelledby="session-dialog-title">
        <div className="modal-heading"><div className="modal-icon"><CalendarDays size={18} /></div><button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={() => { setDialog(null); setError(''); }}><X size={18} /></button></div>
        {dialog === 'details' && selected && <>
          <div className="modal-intro"><h2 id="session-dialog-title">{selected.classGroup.name}</h2><p>{dateLabel(selected.sessionDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {timeLabel(selected.startTime)}–{timeLabel(selected.endTime)} · {selected.timeZone}</p></div>
          <div className="session-detail-grid"><span>Instructor</span><strong>{selected.instructor.firstName} {selected.instructor.lastName}</strong><span>Status</span><strong><StatusPill status={selected.status} /></strong><span>Session type</span><strong>{selected.recurringSchedule ? 'Recurring schedule' : 'One-time session'}</strong><span>Stored timezone</span><strong>{selected.timeZone}{selected.timeZone !== timeZone ? ` · Calendar timezone: ${timeZone}` : ''}</strong><span>Resolved UTC</span><strong>{new Date(selected.startsAt).toISOString()} – {new Date(selected.endsAt).toISOString()}</strong>{selected.cancellationReason && <><span>Cancellation reason</span><strong>{selected.cancellationReason}</strong></>}{selected.rescheduledFrom && <><span>Rescheduled from</span><strong>{dateLabel(selected.rescheduledFrom.sessionDate)}</strong></>}{selected.rescheduledTo && <><span>Replacement session</span><strong>{dateLabel(selected.rescheduledTo.sessionDate)}</strong></>}</div>
          <div className="modal-actions">{selected.rescheduledTo && <Link className="secondary-button session-attendance-link" href={`/class-sessions/${selected.rescheduledTo.id}/attendance`}>View replacement attendance</Link>}<Link className="secondary-button session-attendance-link" href={`/class-sessions/${selected.id}/attendance`}>Attendance</Link>{selected.status === 'SCHEDULED' && <><button className="secondary-button" onClick={() => openSessionForm('edit')}>Edit</button><button className="secondary-button" onClick={() => openSessionForm('reschedule')}>Reschedule</button><button className="secondary-button danger-button" onClick={() => { setCancelReason(''); setDialog('cancel'); }}>Cancel session</button></>}</div>
        </>}
        {dialog === 'projection-details' && selectedProjection && <>
          <div className="modal-intro"><h2 id="session-dialog-title">Recurring timetable entry</h2><p>{selectedProjection.classGroup.name} · {dateLabel(selectedProjection.sessionDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {timeLabel(selectedProjection.startTime)}–{timeLabel(selectedProjection.endTime)} local time</p></div>
          <div className="session-detail-grid"><span>Entry</span><strong>Projected from a recurring schedule</strong><span>Effective instructor</span><strong>{selectedProjection.instructor.firstName} {selectedProjection.instructor.lastName}</strong><span>Effective timezone</span><strong>{selectedProjection.timeZone}{selectedProjection.timeZone !== timeZone ? ` · Calendar dates use ${timeZone}` : ''}</strong><span>Resolved UTC</span><strong>{new Date(selectedProjection.startsAt).toISOString()} – {new Date(selectedProjection.endsAt).toISOString()}</strong>{selectedProjection.dstAmbiguous && <><span>Daylight saving</span><strong>This local time occurs twice. Resolution: {selectedProjection.ambiguousTimeResolution ?? 'backend default'}.</strong></>}</div>
          <div className="projection-route-note">This is not a saved ClassSession and cannot be edited or cancelled as a dated session.</div>
          <div className="modal-actions"><button className="primary-button" onClick={() => { setError(''); setMaterializeNeedsRefresh(false); setDialog('materialize'); }}>Take Attendance</button><Link className="secondary-button" href={`/class-groups/${selectedProjection.classGroupId}#recurring-schedules`}>Manage recurring schedule</Link><button className="secondary-button" onClick={() => setDialog(null)}>Close</button></div>
        </>}
        {dialog === 'materialize' && selectedProjection && <>
          <div className="modal-intro"><h2 id="session-dialog-title">Save this occurrence for attendance?</h2><p>{selectedProjection.classGroup.name} · {dateLabel(selectedProjection.sessionDate, { month: 'long', day: 'numeric', year: 'numeric' })} · {timeLabel(selectedProjection.startTime)}–{timeLabel(selectedProjection.endTime)} · {selectedProjection.timeZone}</p></div>
          <p className="projection-route-note">A dated class must be saved before you can record attendance. Confirm to save or open this occurrence. You will initialize its student roster on the Attendance page; no students are marked by this action.</p>
          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={() => { setError(''); setDialog('projection-details'); }}>Back</button>{materializeNeedsRefresh ? <button className="primary-button" disabled={busy} onClick={() => { setDialog(null); setSelectedProjection(null); void loadSessions(); }}>Refresh calendar</button> : <button className="primary-button" disabled={busy} onClick={() => void materializeForAttendance()}>{busy ? 'Opening attendance…' : 'Confirm and open attendance'}</button>}</div>
        </>}
        {(dialog === 'create' || dialog === 'edit' || dialog === 'reschedule') && <>
          <div className="modal-intro"><h2 id="session-dialog-title">{dialog === 'create' ? 'Create one-time session' : dialog === 'edit' ? 'Edit session' : 'Reschedule session'}</h2><p>Enter local date and time for {timeZone}. The API resolves timezone and daylight-saving rules.</p></div>
          <form className="management-form session-form" onSubmit={saveSession}>
            {dialog === 'create' && <LookupSelect<ClassGroup> endpoint="/class-groups/lookup" label="Class group" status="ACTIVE" value={form.classGroupId} selectedOption={groups.find((group) => group.id === form.classGroupId)} onChange={(id, group) => { if (group) setGroups((current) => current.some((item) => item.id === group.id) ? current : [...current, group]); setForm((current) => ({ ...current, classGroupId: id, instructorId: group?.instructorId ?? '' })); if (group && !instructors.some((item) => item.id === group.instructor.id)) setInstructors((current) => [...current, group.instructor]); }} renderOption={(group) => group.name} placeholder="Search active groups" />}
            <div className="form-grid"><label>Date<input required type="date" value={form.sessionDate} onChange={(event) => changeForm('sessionDate', event.target.value)} /></label><LookupSelect<Instructor> endpoint="/instructors/lookup" label="Instructor" status="ALL" value={form.instructorId} selectedOption={visibleInstructors.find((instructor) => instructor.id === form.instructorId)} onChange={(id, instructor) => { if (instructor) setInstructors((current) => current.some((item) => item.id === instructor.id) ? current : [...current, instructor]); changeForm('instructorId', id); }} renderOption={(instructor) => `${instructor.firstName} ${instructor.lastName}${instructor.status === 'INACTIVE' ? ' (inactive)' : ''}`} placeholder="Search instructors" /><label>Starts at<input required type="time" value={form.startTime} onChange={(event) => changeForm('startTime', event.target.value)} /></label><label>Ends at<input required type="time" value={form.endTime} onChange={(event) => changeForm('endTime', event.target.value)} /></label></div>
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
            <LookupSelect<ClassGroup> endpoint="/class-groups/lookup" label="Class group" status="ACTIVE" value={generationGroupId} selectedOption={selectedGroup} onChange={(id, group) => { if (group) setGroups((current) => current.some((item) => item.id === group.id) ? current : [...current, group]); setGenerationGroupId(id); setGenerationScheduleId(group?.recurringSchedules[0]?.id ?? ''); setGenerationResult(null); }} renderOption={(group) => group.name} placeholder="Search active groups" />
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

function WeekCalendar({ dates, sessions, timeZone, onOpen, onCreate }: { dates: string[]; sessions: CalendarEntry[]; timeZone: string; onOpen: (session: CalendarEntry) => void; onCreate: (date: string, startTime?: string) => void }) {
  const firstHour = Math.max(0, Math.min(7, ...sessions.map((session) => Math.floor(minuteOfDay(session.startTime) / 60))));
  const lastHour = Math.min(24, Math.max(22, ...sessions.map((session) => Math.ceil(minuteOfDay(session.endTime) / 60))));
  const hours = Array.from({ length: Math.max(1, lastHour - firstHour) }, (_, index) => firstHour + index);
  return <div className="panel week-calendar-scroll"><div className="week-calendar" style={{ '--calendar-height': `${hours.length * 64}px` } as React.CSSProperties}>
    <div className="calendar-corner">Local time</div>{dates.map((date) => <button type="button" className="calendar-day-header calendar-create-date" key={date} aria-label={`Create session on ${dateLabel(date, { month: 'long', day: 'numeric', year: 'numeric' })}`} title={`Create session on ${date} · ${timeZone}`} onClick={() => onCreate(date)}><small>{dateLabel(date, { weekday: 'short' }).toUpperCase()}</small><strong>{dateLabel(date, { day: 'numeric' })}</strong><span>+ Add</span></button>)}
    <div className="calendar-time-axis">{hours.map((hour) => <span key={hour}>{timeLabel(`${String(hour).padStart(2, '0')}:00`)}</span>)}</div>
    {dates.map((date) => {
      const daySessions = sessions.filter((session) => session.sessionDate === date);
      const laidOut = layoutOverlaps(daySessions);
      return <div className="calendar-day-column" key={date}>
        {hours.map((hour) => {
          const start = hour * 60;
          const end = start + minuteOfDay(EMPTY_FORM.endTime) - minuteOfDay(EMPTY_FORM.startTime);
          const occupied = daySessions.some((session) => minuteOfDay(session.startTime) < end && minuteOfDay(session.endTime) > start);
          if (occupied || end >= 24 * 60) return <div className="calendar-hour-line" aria-hidden="true" key={hour} />;
          const startTime = `${String(hour).padStart(2, '0')}:00`;
          return <button type="button" className="calendar-hour-line calendar-create-slot" key={hour} aria-label={`Create session on ${dateLabel(date, { month: 'long', day: 'numeric', year: 'numeric' })} at ${timeLabel(startTime)} (${timeZone})`} onClick={() => onCreate(date, startTime)}><span>+ Add</span></button>;
        })}
        {laidOut.map(({ session, lane, laneCount, start, end }) => {
          const top = ((start - firstHour * 60) / 60) * 64;
          const height = Math.max(48, ((end - start) / 60) * 64);
          return <button key={session.id} className={`calendar-session-card status-${session.status.toLowerCase()}`} style={{ top: `${top}px`, height: `${height}px`, left: `calc(${lane * 100 / laneCount}% + 2px)`, width: `calc(${100 / laneCount}% - 4px)` }} onClick={(event) => { event.stopPropagation(); onOpen(session); }} title={`${session.classGroup.name}, ${timeLabel(session.startTime)}–${timeLabel(session.endTime)}`}>
            <strong>{session.classGroup.name}</strong><span>{timeLabel(session.startTime)}–{timeLabel(session.endTime)}</span><small>{session.instructor.firstName} {session.instructor.lastName}</small>{session.timeZone !== timeZone && <small className="calendar-effective-zone">{session.timeZone} local time</small>}<i>{session.entryType === 'PROJECTED' ? session.dstAmbiguous ? 'Recurring projection · DST ambiguous' : 'Recurring projection' : `Saved session · ${session.status === 'SCHEDULED' ? 'Scheduled' : session.status === 'CANCELLED' ? 'Cancelled' : 'Completed'}`}</i>
          </button>;
        })}
        {!daySessions.length && <div className="calendar-empty-day">No sessions</div>}
      </div>;
    })}
  </div></div>;
}

function SessionList({ sessions, timeZone, onOpen, onEdit, onCancel }: { sessions: CalendarEntry[]; timeZone: string; onOpen: (session: CalendarEntry) => void; onEdit: (session: Session) => void; onCancel: (session: Session) => void }) {
  if (!sessions.length) return <div className="panel session-empty"><CalendarDays size={24} /><strong>No sessions this week</strong><span>Try another week or adjust your filters.</span></div>;
  return <div className="panel session-list-panel"><div className="session-list-header"><span>Date & time</span><span>Class group</span><span>Instructor</span><span>Status</span><span>Actions</span></div>{sessions.map((session) => <article className="session-list-row" key={session.id}>
    <button className="session-date-link" onClick={() => onOpen(session)}><strong>{dateLabel(session.sessionDate, { weekday: 'short', month: 'short', day: 'numeric' })}</strong><small>{timeLabel(session.startTime)}–{timeLabel(session.endTime)}</small>{session.timeZone !== timeZone && <small className="calendar-effective-zone">{session.timeZone} local time</small>}</button>
    <button className="session-list-group" onClick={() => onOpen(session)}>{session.classGroup.name}<small className="calendar-entry-kind">{session.entryType === 'PROJECTED' ? 'Recurring projection' : 'Saved session'}</small></button><span>{session.instructor.firstName} {session.instructor.lastName}</span><StatusPill status={session.status} />
    <div className="session-row-actions">{session.entryType === 'PROJECTED' ? <button onClick={() => onOpen(session)}>Schedule details</button> : <><button onClick={() => onEdit(session)}>Edit</button>{session.status === 'SCHEDULED' && <button className="danger-text" onClick={() => onCancel(session)}>Cancel</button>}</>}</div>
  </article>)}</div>;
}
