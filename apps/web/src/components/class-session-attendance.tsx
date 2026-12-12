'use client';

import Link from 'next/link';
import React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LoaderCircle } from 'lucide-react';
import { AttendanceRecord, AttendanceStatus, useAttendance } from '@/lib/use-attendance';
import { ManagementShell } from './management-shell';

const STATUSES: { value: Exclude<AttendanceStatus, null>; label: string; color: string }[] = [
  { value: 'PRESENT', label: 'Present', color: 'present' },
  { value: 'ABSENT', label: 'Absent', color: 'absent' },
  { value: 'LATE', label: 'Late', color: 'late' },
  { value: 'EXCUSED', label: 'Excused', color: 'excused' }
];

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

export function ClassSessionAttendance({ sessionId,instructorMode=false }: { sessionId: string;instructorMode?:boolean }) {
  const attendance = useAttendance(sessionId,instructorMode?'/instructor/classes':'/class-sessions');
  const { snapshot, edits, phase, failure, notice, hasPending, canSubmit, select, initialize, submit, retry, needsRefresh, discardRemovedChoices, reconcileCredit } = attendance;
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const confirmCancel = useRef<HTMLButtonElement>(null);
  const loading = phase === 'loading';
  const initializing = phase === 'initializing';
  const submitting = phase === 'submitting';
  const busy = !['idle', 'loading'].includes(phase);
  const riskOfLoss = hasPending || phase === 'saving' || phase === 'submitting' || initializing;
  const currentStatus = (record: AttendanceRecord): AttendanceStatus =>
    snapshot?.sheet?.status === 'SUBMITTED' ? record.status : edits[record.id] ? edits[record.id].status : record.status;
  const counts = useMemo(() => {
    const totals = { total: snapshot?.records.length ?? 0, PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, unmarked: 0 };
    for (const record of snapshot?.records ?? []) {
      const status = snapshot?.sheet?.status === 'SUBMITTED' ? record.status : edits[record.id] ? edits[record.id].status : record.status;
      if (status === null) totals.unmarked += 1;
      else totals[status] += 1;
    }
    return totals;
  }, [snapshot, edits]);

  useEffect(() => {
    if (confirmingSubmit) confirmCancel.current?.focus();
  }, [confirmingSubmit]);

  useEffect(() => {
    if (!riskOfLoss) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const allowLeaving = () => window.confirm('Attendance changes are still saving or have not been saved. Leave this page?');
    const confirmNavigation = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === '_blank' || anchor.href === window.location.href) return;
      if (!allowLeaving()) { event.preventDefault(); event.stopPropagation(); }
    };
    const currentUrl = window.location.href;
    const currentHistoryState: unknown = window.history.state;
    const confirmBack = (event: PopStateEvent) => {
      if (!allowLeaving()) {
        event.stopImmediatePropagation();
        window.history.pushState(currentHistoryState, '', currentUrl);
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('popstate', confirmBack, true);
    document.addEventListener('click', confirmNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('popstate', confirmBack, true);
      document.removeEventListener('click', confirmNavigation, true);
    };
  }, [riskOfLoss]);

  const session = snapshot?.session;
  const sheet = snapshot?.sheet;
  const submitted = sheet?.status === 'SUBMITTED';
  const cancelled = session?.status === 'CANCELLED';
  const canEdit = sheet?.status === 'DRAFT' && !cancelled;
  const controlsDisabled = !canEdit || snapshot?.rosterChanged || !!snapshot?.rosterConflicts?.length || needsRefresh || !['idle', 'saving'].includes(phase) || confirmingSubmit;
  const saveFeedback = phase === 'submitting' ? 'Submitting…' : phase === 'refreshing' ? 'Checking saved attendance…' : failure ? 'Unable to save — Retry' : hasPending || phase === 'saving' ? 'Saving…' : 'All changes saved';

  return <ManagementShell active="attendance" title="Attendance">
    <div className="attendance-page">
      <div className="management-back"><Link href={instructorMode?'/instructor':'/class-sessions'}>← Back to {instructorMode?'My Classes':'Class Sessions'}</Link></div>
      {snapshot && Object.keys(edits).some(id => !snapshot.records.some(r => r.id === id)) && <div className="panel attendance-state" role="alert"><p>Some unsaved choices belong to participants removed from the current roster. They have not been discarded or saved.</p><button type="button" className="secondary-button" disabled={busy} onClick={discardRemovedChoices}>Discard removed participant choices</button></div>}
      {!!snapshot?.rosterConflicts?.length && <div className="panel attendance-state" role="alert"><strong>Roster needs manual review.</strong><p>{snapshot.rosterConflicts[0].message}</p><p>Saved enrollment identities and marks have been preserved. Submission is blocked.</p></div>}
      {snapshot?.rosterChanged && !snapshot.rosterConflicts?.length && <div className="panel attendance-state" role="alert"><p>The roster changed. Synchronize to include eligible participants and exclude cancelled bookings. Saved marks remain preserved.</p><button type="button" className="secondary-button" disabled={busy} onClick={() => void initialize()}>Synchronize roster</button></div>}
      {snapshot?.participationCounts && <p>{snapshot.participationCounts.regular} regular · {snapshot.participationCounts.makeUp} additional make-up participants{snapshot.participationCounts.regularSeatMakeUp?` · ${snapshot.participationCounts.regularSeatMakeUp} regular places use make-up credits`:''}</p>}
      {loading && <div className="panel attendance-state" role="status"><LoaderCircle className="spin" size={18} /> Loading attendance…</div>}
      {failure && <div className="error-banner" role="alert"><div><strong>{failure.action === 'save' ? 'Unable to save attendance.' : 'Attendance could not be completed.'}</strong><span>{failure.message}</span>{failure.details.length > 0 && <ul>{failure.details.map((detail, index) => <li key={`${detail}-${index}`}>{detail}</li>)}</ul>}</div><button type="button" disabled={busy} onClick={() => void retry()}>{failure.action === 'save' ? 'Retry' : failure.action === 'initialize' ? 'Retry initialization' : failure.action === 'submit' ? 'Refresh attendance' : 'Try again'}</button></div>}
      {notice && <div className="attendance-notice" role="status"><Check size={16} />{notice}</div>}
      {!loading && snapshot && session && <>
        <section className="panel attendance-session-card" aria-labelledby="attendance-title">
          <div className="attendance-session-heading">
            <div><div className="eyebrow">PROVIDER ATTENDANCE · {session.timeZone}</div><h1 id="attendance-title">{session.classGroup.name}{session.attendanceSectionName&&` · ${session.attendanceSectionName}`}</h1><p>{localDateLabel(session.sessionDate)} · {localTimeLabel(session.startTime)}–{localTimeLabel(session.endTime)} · {session.timeZone}</p></div>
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
            <div className="attendance-roster-heading"><div><h2 id="attendance-roster-title">Student roster</h2><p>{sheet.status === 'DRAFT' ? 'Choose a status for each student. Changes save automatically.' : 'Submitted attendance is read-only.'}</p></div><span className={`attendance-sheet-state ${submitted ? 'is-submitted' : 'is-draft'}`}>{sheet.status === 'DRAFT' ? 'Draft' : 'Submitted'}</span></div>
            {hasPending && <div className="attendance-unsaved">{Object.keys(edits).length} unsaved choice{Object.keys(edits).length === 1 ? '' : 's'} · {submitted ? 'These choices were not saved to the submitted roster.' : 'Keep this page open until saving finishes.'}</div>}
            {snapshot.records.length === 0 ? <div className="attendance-empty"><strong>No eligible students in this session roster.</strong><span>The historical enrollment snapshot is empty. Students cannot be added manually here.</span></div> : <div className="attendance-roster-list">
              {snapshot.records.map((record) => {
                const status = currentStatus(record);
                const name = `${record.student.firstName} ${record.student.lastName}`;
                return <article className="attendance-roster-row" key={record.id}>
                  {instructorMode?<span className="attendance-student"><><span className="attendance-student-avatar">{record.student.firstName.slice(0, 1)}{record.student.lastName.slice(0, 1)}</span><span><strong>{name}</strong><small>{record.regularMakeUpBookingId?'Regular place · make-up booking':record.participantType === 'MAKE_UP_BOOKING' ? 'Make-up booking' : 'Enrollment record preserved'}</small></span></></span>:<Link className="attendance-student" href={`/students/${record.student.id}`}> <><span className="attendance-student-avatar">{record.student.firstName.slice(0, 1)}{record.student.lastName.slice(0, 1)}</span><span><strong>{name}</strong><small>{record.regularMakeUpBookingId?'Regular place · make-up booking':record.participantType === 'MAKE_UP_BOOKING' ? 'Make-up booking' : 'Enrollment record preserved'}</small></span></></Link>}
                  <span className={`attendance-status-badge ${statusClass(status)}`}>{statusLabel(status)}</span>
                  <div className="attendance-marking">
                    <div className="attendance-status-controls" role="radiogroup" aria-label={`Attendance for ${name}`}>
                      {STATUSES.map((item, index) => <button key={item.value} type="button" role="radio" aria-checked={status === item.value} tabIndex={status === item.value || (status === null && index === 0) ? 0 : -1} disabled={controlsDisabled} className={`attendance-status-option ${status === item.value ? statusClass(status) + ' is-selected' : ''}`} onClick={() => select(record.id, item.value)} onKeyDown={(event) => {
                        let next: number | undefined;
                        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % STATUSES.length;
                        if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + STATUSES.length - 1) % STATUSES.length;
                        if (event.key === 'Home') next = 0;
                        if (event.key === 'End') next = STATUSES.length - 1;
                        if (next !== undefined) {
                          event.preventDefault();
                          select(record.id, STATUSES[next].value);
                          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next].focus();
                        }
                      }}>{item.label}</button>)}
                    </div>
                    <div className="attendance-row-feedback">
                      <button type="button" className="attendance-unmark" aria-label={`Unmark ${name}`} disabled={controlsDisabled || status === null} onClick={() => select(record.id, null)}>Unmarked</button>
                      <small>{edits[record.id] ? submitted ? `Unsaved choice: ${statusLabel(edits[record.id].status)}` : failure ? 'Not saved' : 'Saving…' : 'Saved'}</small>
                    </div>
                  </div>
                  {(record.makeUpCredit?.message||record.makeUpCredit?.creditId||record.makeUpCredit?.canReconcile)&&<div className="attendance-credit-status" aria-live="polite">{record.makeUpCredit?.message&&<p>{record.makeUpCredit.message}</p>}{!instructorMode&&record.makeUpCredit?.creditId&&<Link href={`/make-up-credits/${record.makeUpCredit.creditId}`}>Make-up credit details{record.makeUpCredit.status?` · ${record.makeUpCredit.status.toLowerCase()}`:''}</Link>}{!instructorMode&&record.makeUpCredit?.canReconcile&&<button type="button" className="secondary-button" disabled={busy||hasPending} onClick={()=>void reconcileCredit(record.id)}>Reconcile saved absence</button>}</div>}
                </article>;
              })}
            </div>}
            {canEdit && <div className="attendance-actions">
              <div className="attendance-save-copy" role="status" aria-live="polite"><span>{saveFeedback}</span>{canSubmit && <strong>Ready to submit</strong>}</div>
              <button className="primary-button" type="button" disabled={!canSubmit || confirmingSubmit} onClick={() => setConfirmingSubmit(true)}>Submit Attendance</button>
            </div>}
          </section>
          {confirmingSubmit && canEdit && <div className="attendance-confirm-backdrop" role="presentation">
            <section className="panel attendance-confirm" role="alertdialog" aria-modal="true" onKeyDown={(event) => { if (event.key === 'Escape' && !submitting) setConfirmingSubmit(false); if (event.key === 'Tab') { const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'); const first = buttons[0]; const last = buttons[buttons.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } } }} aria-labelledby="attendance-confirm-title" aria-describedby="attendance-confirm-copy">
              <h2 id="attendance-confirm-title">Submit attendance?</h2><p id="attendance-confirm-copy">All students have been marked and all changes are saved. This will finalize the roster for {localDateLabel(session.sessionDate)}. Ordinary editing is unavailable after submission.</p>
              <div className="attendance-confirm-actions"><button className="secondary-button" type="button" disabled={submitting} ref={confirmCancel} onClick={() => setConfirmingSubmit(false)}>Keep editing</button><button className="primary-button" type="button" disabled={!canSubmit} onClick={() => { setConfirmingSubmit(false); void submit(); }}>{submitting ? 'Submitting…' : 'Confirm submission'}</button></div>
            </section>
          </div>}
        </>}
      </>}
    </div>
  </ManagementShell>;
}
