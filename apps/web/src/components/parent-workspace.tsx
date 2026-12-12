'use client';

import {ParentBillingView, type ParentBilling} from './billing-invoice';

import { UserButton, useAuth } from '@clerk/nextjs';
import { Activity, ArrowLeft, CalendarDays, ChevronDown, CreditCard, FileText, LayoutDashboard, Mail, Settings2, UserRound } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { accountApiRequest, jsonBody } from '@/lib/management-api';

export type ParentStudent = { id: string; firstName: string; lastName: string; organization: { id: string; name: string } };
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const tabs = [
  ['Dashboard', LayoutDashboard], ['Attendance', CalendarDays], ['Payments', CreditCard], ['Account', UserRound],
  ['Policies', FileText], ['Settings', Settings2], ['Contact', Mail]
] as const;
type Tab = typeof tabs[number][0];
const personName = (person: { firstName: string; lastName: string }) => person.firstName + ' ' + person.lastName;
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.';
const statusText = (status: string) => status.toLowerCase().replaceAll('_', ' ');
const date = (value: string, zone?: string) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', ...(zone ? { timeStyle: 'short', timeZone: zone } : {})
}).format(new Date(value));

function useParentData<T>(request: Request, path: string, tick = 0) {
  const [result, setResult] = useState<{ path: string; data: T }>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    request<T>(path, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setResult({ path, data: result });
    }).catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [request, path, tick]);
  return { data: result?.path === path ? result.data : undefined, error };
}

export function ParentWorkspace() {
  const { isLoaded, userId, getToken } = useAuth();
  if (!isLoaded || !userId) return <main className="identity-screen"><p role="status">Checking your session…</p></main>;
  return <SignedInParent key={userId} userId={userId} getToken={getToken} />;
}

function ParentPayments({request}: {request: Request}) {
  const {data, error} = useParentData<ParentBilling | null>(request, '/billing');
  if (error) return <Panel title="Billing"><p role="alert">{error}</p></Panel>;
  if (data === undefined) return <Panel title="Billing"><p role="status">Loading billing…</p></Panel>;
  return <ParentBillingView data={data}/>;
}

function SignedInParent({ userId, getToken }: { userId: string; getToken: () => Promise<string | null> }) {
  const [students, setStudents] = useState<ParentStudent[]>();
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState<Tab>('Dashboard');
  const [error, setError] = useState('');
  const storageKey = 'activityos.parent-student.' + userId;
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void accountApiRequest<ParentStudent[]>(getToken, '/family', { signal: controller.signal }).then(rows => {
        if (controller.signal.aborted) return;
        const saved = window.localStorage?.getItem(storageKey);
        setSelected(existing => rows.some(student => student.id === existing) ? existing :
          (rows.some(student => student.id === saved) ? saved! : rows[0]?.id ?? ''));
        setStudents(rows);
        setError('');
      }).catch(err => { if (!controller.signal.aborted) { setStudents(undefined); setError(errorText(err)); } });
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [getToken, storageKey]);

  const student = students?.find(item => item.id === selected);
  const request = useCallback(<T,>(path: string, init?: RequestInit) =>
    accountApiRequest<T>(getToken, '/family/students/' + selected + path, init), [getToken, selected]);

  return <main className="parent-workspace">
    <header className="parent-topbar">
      <div className="parent-brand"><Activity size={20} aria-hidden="true" /><strong>ActivityOS</strong><span>My Family</span></div>
      <div className="parent-header-actions">
        {student && <label className="parent-student-selector">
          <span className="parent-student-avatar" aria-hidden="true">{student.firstName[0]}{student.lastName[0]}</span>
          <span className="parent-student-copy" aria-hidden="true">
            <strong>{personName(student)}</strong><small>{student.organization.name}</small>
          </span>
          <ChevronDown size={15} aria-hidden="true" />
          <select aria-label="Student" value={student.id} onChange={e => {
            const id = e.target.value;
            window.localStorage?.setItem(storageKey, id);
            setSelected(id);
          }}>
            {students!.map(item => <option value={item.id} key={item.id}>{personName(item)} · {item.organization.name}</option>)}
          </select>
        </label>}
        <UserButton />
      </div>
    </header>
    {!student ? <section className="panel absence-panel parent-empty">
      <h1>My Family</h1>
      {error ? <p role="alert">{error}</p> : students ? <p>No students are linked. Open the invitation from your organization to request access.</p> :
        <p role="status">Loading linked students…</p>}
    </section> : <div className="parent-layout">
      <aside className="panel parent-sidebar">
        <nav className="parent-nav" aria-label="Parent portal navigation">
          {tabs.map(([name, Icon]) => <button key={name} className={tab === name ? 'active' : ''}
            aria-current={tab === name ? 'page' : undefined} onClick={() => setTab(name)}>
            <Icon size={16} aria-hidden="true" /> {name}
          </button>)}
        </nav>
      </aside>
      <section className="parent-content" key={student.id + ':' + tab}>
        <div className="welcome-row"><div><h1>{tab}</h1><p>{personName(student)} · {student.organization.name}</p></div></div>
        {tab === 'Dashboard' && <ParentDashboard request={request} />}
        {tab === 'Attendance' && <ParentAttendance request={request} onDashboard={() => setTab('Dashboard')} />}
        {tab === 'Payments' && <ParentPayments request={request} />}
        {tab === 'Account' && <ParentAccount request={request} students={students!} />}
        {tab === 'Policies' && <ParentPolicies request={request} />}
        {tab === 'Settings' && <ParentSettings request={request} />}
        {tab === 'Contact' && <ParentContact request={request} />}
      </section>
    </div>}
    <footer className="parent-workspace-footer">
      <button type="button" onClick={() => window.location.assign('/')}>
        <ArrowLeft size={14} aria-hidden="true" /> Back to workspaces
      </button>
    </footer>
  </main>;
}

type Session = { key: string; classGroupName: string; instructorName: string; section: string | null; location: string | null;
  startsAt: string; endsAt: string; timeZone: string; attending: boolean | null; absenceReported: boolean };
type Dashboard = { sessions: Session[] };
type Attendance = {
  range: { fromDate: string; toDate: string };
  summary: { presentCount: number; lateCount: number; absentCount: number; excusedCount: number };
  entries: { recordId: string; classGroupName: string; instructorName: string; startsAt: string; timeZone: string; attendanceStatus: string | null }[];
  pagination: Pagination;
};
type Pagination = { page: number; totalPages: number };
type Notice = { id: string; classGroupName: string; startsAt: string; timeZone: string; eligibility: string; state: string;
  creditId: string | null; expiresAt: string | null; availableQuantity: number; creditsEnabled: boolean; notice: string | null };
type MakeUps = { availableQuantity: number; notices: Notice[]; bookings: Booking[]; bookingPagination: Pagination; hasMoreNotices: boolean };
type Booking = {
  id: string; status: string; replacementAttendance?: string | null; credit: { id: string; expiresAt: string }; classGroup: { name: string };
  source: { absenceId: string; classGroupName: string; startsAt: string; timeZone: string };
  currentSession: { startsAt: string; timeZone: string; location?: string | null; instructor: { firstName: string; lastName: string } };
  cancellation: { studentCancellationAllowed: boolean; studentRefundEligible: boolean; studentCutoffAt: string };
};
type Eligible = {
  session: { id: string; classGroup: { name: string }; instructor: { firstName: string; lastName: string };
    startsAt: string; timeZone: string; location: string | null };
  capacity: { remaining: number };
  attendanceSectionName?: string | null;
  regularSeat?: boolean;
};

function Panel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="panel absence-panel parent-panel">
    {action ? <div className="parent-panel-heading"><h2>{title}</h2>{action}</div> : <h2>{title}</h2>}
    {children}
  </section>;
}
function Feedback({ error, loading }: { error: string; loading?: boolean }) {
  return error ? <p className="form-error" role="alert">{error}</p> : loading ? <p role="status">Loading…</p> : null;
}
function PaginationButtons({ page, more, onChange }: { page: number; more: boolean; onChange: (page: number) => void }) {
  if (page === 1 && !more) return null;
  return <div className="family-actions"><button className="secondary-button" disabled={page === 1} onClick={() => onChange(page - 1)}>Previous</button>
    <button className="secondary-button" disabled={!more} onClick={() => onChange(page + 1)}>Next</button></div>;
}
function eligibilityText(eligibility: string, creditsEnabled: boolean, available: number, state?: string) {
  if (state === 'WITHDRAWN' || state === 'REJECTED') return 'This absence is ' + statusText(state) + '.';
  if (available > 0) return 'A make-up is available.';
  if (!creditsEnabled) return 'Make-up credits are disabled under the applicable policy.';
  if (eligibility === 'INELIGIBLE') return 'This absence does not qualify for a make-up.';
  if (eligibility === 'PENDING_REVIEW') return 'The organization needs to review this absence before eligibility can be confirmed.';
  if (eligibility === 'ELIGIBLE_PENDING_ATTENDANCE') return 'Notice recorded. Make-up eligibility is subject to the applicable policy and attendance verification.';
  return 'Eligible under the absence policy. No make-up is currently available to book.';
}

function ParentDashboard({ request }: { request: Request }) {
  const [tick, setTick] = useState(0);
  const schedule = useParentData<Dashboard>(request, '/dashboard', tick);
  const reload = () => setTick(value => value + 1);
  return <Panel title="Upcoming classes">
    <Feedback error={schedule.error} loading={!schedule.data} />
    {schedule.data?.sessions.length === 0 && <p>No classes are scheduled in the next 30 days.</p>}
    <ul className="family-links">{schedule.data?.sessions.map(item => <ClassCard key={item.key} item={item} request={request} onChanged={reload} />)}</ul>
  </Panel>;
}

function ClassCard({ item, request, onChanged }: { item: Session; request: Request; onChanged: () => void }) {
  const [form, setForm] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const commands = useRef(new Map<string, string>());
  const savedResponse = item.absenceReported ? 'Absent' : item.attending === true ? 'Attending' :
    item.attending === false ? 'Not attending' : 'No response';
  const responseTone = item.absenceReported ? 'absent' : item.attending === true ? 'attending' : 'neutral';

  async function act(reason?: string) {
    if (busy) return;
    setBusy(true); setError(''); setStatus('');
    try {
      if (reason) {
        let idempotencyKey = commands.current.get(reason);
        if (!idempotencyKey) { idempotencyKey = crypto.randomUUID(); commands.current.set(reason, idempotencyKey); }
        const notice = await request<{ eligibility: string; creditsEnabled: boolean; availableQuantity: number; notice?: string; minimumNoticeHours?: number }>(
          '/absences', { method: 'POST', ...jsonBody({ occurrenceKey: item.key, reason, idempotencyKey }) });
        setStatus('Absence reported. ' + eligibilityText(notice.eligibility, notice.creditsEnabled, notice.availableQuantity) +
          (notice.notice === 'LATE' ? ` The policy requires ${notice.minimumNoticeHours} hours’ notice.` : ''));
        setForm(false);
      } else {
        await request('/participation', { method: 'PUT', ...jsonBody({ occurrenceKey: item.key, attending: true }) });
        setStatus('Attending response saved.');
      }
      onChanged();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return <li className="family-card parent-entry">
    <div className="parent-class-row">
      <div className="parent-class-details">
        <strong>{item.classGroupName}{item.section ? ' · ' + item.section : ''}</strong>
        <p>{date(item.startsAt, item.timeZone)} – {new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: item.timeZone }).format(new Date(item.endsAt))}</p>
        <p>{item.instructorName}{item.location ? ' · ' + item.location : ' · Location not listed'}</p>
      </div>
      <span className="status-pill parent-class-status" data-response={responseTone} aria-live="polite">
        {savedResponse}
      </span>
      <div className="parent-class-actions">
        <button className="secondary-button parent-response-attending" aria-pressed={item.attending === true && !item.absenceReported && !form}
          disabled={busy || item.absenceReported} onClick={() => { setForm(false); void act(); }}>Attending</button>
        <button className="secondary-button parent-response-absent" aria-expanded={form}
          data-reported={item.absenceReported} disabled={busy || item.absenceReported}
          onClick={() => setForm(value => !value)}>Absent</button>
      </div>
    </div>
    {form && <form className="management-form family-editor" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const value = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
      if (value) void act(value);
      else setError('Enter a reason for the absence.');
    }}><label>Reason for absence<textarea name="reason" required maxLength={1000} /></label>
      <div className="family-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => { setForm(false); setError(''); }}>Cancel</button>
        <button className="primary-button" disabled={busy}>Submit absence</button>
      </div>
    </form>}
    {status && <p role="status">{status}</p>}<Feedback error={error} />
  </li>;
}

function ParentAttendance({ request, onDashboard }: { request: Request; onDashboard: () => void }) {
  const [filter, setFilter] = useState({ fromDate: '', toDate: '' });
  const [page, setPage] = useState(1);
  const [makeupPage, setMakeupPage] = useState(1);
  const [tick, setTick] = useState(0);
  const [selectedCredit, setSelectedCredit] = useState('');
  const [showActions, setShowActions] = useState(true);
  const historyParams = new URLSearchParams({ page: String(page) });
  if (filter.fromDate) historyParams.set('fromDate', filter.fromDate);
  if (filter.toDate) historyParams.set('toDate', filter.toDate);
  const history = useParentData<Attendance>(request, '/attendance?' + historyParams);
  const makeups = useParentData<MakeUps>(request, '/makeups?page=' + makeupPage, tick);
  const schedule = useParentData<Dashboard>(request, '/dashboard');
  const unanswered = schedule.data?.sessions.filter(item => item.attending === null && !item.absenceReported).length;
  const available = makeups.data?.availableQuantity ?? 0;
  const reload = () => setTick(value => value + 1);
  const bookingsByAbsence = new Map<string, Booking[]>();
  for (const booking of makeups.data?.bookings ?? []) {
    const bookings = bookingsByAbsence.get(booking.source.absenceId) ?? [];
    bookings.push(booking);
    bookingsByAbsence.set(booking.source.absenceId, bookings);
  }
  const linked = new Set(makeups.data?.notices.map(item => item.id));
  return <>
    <Panel title="Action center" action={<button type="button" className="secondary-button" aria-expanded={showActions}
      aria-controls="parent-action-center" onClick={() => setShowActions(value => !value)}>
      {showActions ? 'Close' : 'Show'}
    </button>}>
      <div id="parent-action-center" hidden={!showActions}>
        <Feedback error={schedule.error || makeups.error} loading={!schedule.data || !makeups.data} />
        {unanswered !== undefined && <p>{unanswered ? `${unanswered} upcoming ${unanswered === 1 ? 'class needs' : 'classes need'} a response.` : 'No class responses outstanding.'}</p>}
        {unanswered !== undefined && unanswered > 0 && <button type="button" className="secondary-button" onClick={onDashboard}>Open Dashboard</button>}
        {makeups.data && <p>{available ? `${available} ${available === 1 ? 'make-up' : 'make-ups'} available.` : 'No make-ups are currently available.'}</p>}
      </div>
    </Panel>
    <Panel title="Official attendance">
      <p>Defaults to the last 30 days. Change the dates to review another period.</p>
      <form className="management-form parent-filter" onSubmit={event => {
        event.preventDefault(); const values = new FormData(event.currentTarget);
        setPage(1); setFilter({ fromDate: String(values.get('fromDate') ?? ''), toDate: String(values.get('toDate') ?? '') });
      }}>
        <label>From<input type="date" name="fromDate" defaultValue={history.data?.range.fromDate} /></label>
        <label>Through<input type="date" name="toDate" defaultValue={history.data?.range.toDate} /></label>
        <button className="secondary-button">Apply dates</button>
      </form>
      <Feedback error={history.error} loading={!history.data} />
      {history.data && <div className="parent-stat-strip">{Object.entries({
        Present: history.data.summary.presentCount, Late: history.data.summary.lateCount,
        Absent: history.data.summary.absentCount, Excused: history.data.summary.excusedCount
      }).map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>}
      {history.data?.entries.length === 0 && <p>No officially submitted attendance for this date range.</p>}
      <ul className="family-links">{history.data?.entries.map(item => <li key={item.recordId} className="family-card parent-entry">
        <div className="parent-attendance-heading">
          <p>{date(item.startsAt, item.timeZone)} · {item.instructorName}</p>
          <strong>{item.classGroupName}</strong>
        </div>
        <span className="status-pill">{item.attendanceStatus ? statusText(item.attendanceStatus) : 'Unmarked'}</span>
      </li>)}</ul>
      <PaginationButtons page={page} more={!!history.data && page < history.data.pagination.totalPages} onChange={setPage} />
    </Panel>
    <Panel title="Absences and make-ups">
      <Feedback error={makeups.error} loading={!makeups.data} />
      {makeups.data?.notices.length === 0 && makeups.data.bookings.length === 0 && <p>No absences or make-up bookings yet.</p>}
      <ul className="family-links">{makeups.data?.notices.map(notice => <li className="family-card parent-entry" key={notice.id}>
        <div className="parent-class-row parent-makeup-row">
          <div className="parent-class-details">
            <strong>Original class · {notice.classGroupName}</strong><p>{date(notice.startsAt, notice.timeZone)}</p>
            <p>{eligibilityText(notice.eligibility, notice.creditsEnabled, notice.availableQuantity, notice.state)}</p>
            {notice.expiresAt && <p>Credit expiry · {date(notice.expiresAt, notice.timeZone)}</p>}
          </div>
          {notice.creditId && notice.availableQuantity > 0 && <button className="secondary-button parent-makeup-action"
            aria-expanded={selectedCredit === notice.creditId} onClick={() =>
              setSelectedCredit(selectedCredit === notice.creditId ? '' : notice.creditId ?? '')}>Find replacement class</button>}
        </div>
        {bookingsByAbsence.get(notice.id)?.map(booking => <BookingActions key={booking.id} booking={booking} request={request} onChanged={reload} />)}
        {selectedCredit && notice.creditId === selectedCredit && <ReplacementPicker key={selectedCredit} credit={selectedCredit} request={request} onBooked={() => {
          setSelectedCredit(''); reload();
        }} />}
      </li>)}
      {makeups.data?.bookings.filter(booking => !linked.has(booking.source.absenceId)).map(booking => <li key={booking.id}><BookingActions booking={booking} request={request} onChanged={reload} /></li>)}</ul>
      <PaginationButtons page={makeupPage} more={!!makeups.data && (makeups.data.hasMoreNotices || makeupPage < makeups.data.bookingPagination.totalPages)}
        onChange={value => { setSelectedCredit(''); setMakeupPage(value); }} />
    </Panel>
  </>;
}

function BookingSummary({ booking }: { booking: Booking }) {
  return <li className="family-card parent-entry">
    <strong>Replacement · {booking.classGroup.name}</strong>
    <p>{date(booking.currentSession.startsAt, booking.currentSession.timeZone)} · {personName(booking.currentSession.instructor)}
      {booking.currentSession.location ? ' · ' + booking.currentSession.location : ''}</p>
    <p>Original · {booking.source.classGroupName} · {date(booking.source.startsAt, booking.source.timeZone)}</p>
    <span className="status-pill">{statusText(booking.status)}</span>
    {booking.replacementAttendance && <p>Official replacement attendance · {statusText(booking.replacementAttendance)}</p>}
  </li>;
}

function BookingActions({ booking, request, onChanged }: { booking: Booking; request: Request; onChanged: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [reason, setReason] = useState('');
  const command = useRef<{ reason: string; id: string } | undefined>(undefined);
  async function cancel() {
    setBusy(true); setError('');
    const value = reason.trim();
    if (!command.current || command.current.reason !== value) command.current = { reason: value, id: crypto.randomUUID() };
    try {
      await request('/makeups/bookings/' + booking.id + '/cancel', {
        method: 'POST', ...jsonBody({ cancellationReason: value, idempotencyKey: command.current.id })
      });
      setConfirmation(false); onChanged();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return <div className="parent-booking">
    <ul className="family-links"><BookingSummary booking={booking} /></ul>
    {booking.cancellation.studentCancellationAllowed && <button className="secondary-button" onClick={() => setConfirmation(value => !value)}>Cancel booking</button>}
    {confirmation && <form className="management-form family-editor" onSubmit={event => { event.preventDefault(); if (reason.trim()) void cancel(); }}>
      <p>{booking.cancellation.studentRefundEligible ? 'This booking is currently within the credit restoration window.' :
        'The restoration window has passed. The credit may be forfeited.'}</p>
      <label>Cancellation reason<input value={reason} onChange={e => setReason(e.target.value)} required maxLength={1000} /></label>
      <button className="primary-button" disabled={busy}>Confirm cancellation</button>
    </form>}
    <Feedback error={error} />
  </div>;
}

function ReplacementPicker({ credit, request, onBooked }: { credit: string; request: Request; onBooked: () => void }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const commands = useRef(new Map<string, string>());
  const options = useParentData<{ sessions: Eligible[]; pagination: Pagination }>(request, '/makeups/' + credit + '/eligible?page=' + page);
  async function book() {
    setBusy(true); setError('');
    let key = commands.current.get(selected);
    if (!key) { key = crypto.randomUUID(); commands.current.set(selected, key); }
    try {
      await request('/makeups/bookings', { method: 'POST', ...jsonBody({ creditId: credit, destinationSessionId: selected, idempotencyKey: key }) });
      onBooked();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return <div className="family-editor">
    <Feedback error={options.error || error} loading={!options.data} />
    {options.data?.sessions.length === 0 && <p>No compatible sessions currently have space.</p>}
    <ul className="family-links">{options.data?.sessions.map(item => <li
      className="family-card parent-entry parent-replacement-option" data-selected={selected === item.session.id} key={item.session.id}>
      <div className="parent-class-row parent-makeup-row">
        <div className="parent-class-details">
          <strong>{item.session.classGroup.name}{item.attendanceSectionName ? ' · ' + item.attendanceSectionName : ''}</strong>
          <p>{date(item.session.startsAt, item.session.timeZone)} · {personName(item.session.instructor)}</p>
          <p>{item.session.location ?? 'Location not listed'} · {item.regularSeat ? 'Already has a regular seat' : `${item.capacity.remaining} seats available`}</p>
        </div>
        <button className="secondary-button parent-makeup-action" aria-pressed={selected === item.session.id}
          onClick={() => setSelected(item.session.id)}>{selected === item.session.id ? 'Selected' : 'Select class'}</button>
      </div>
    </li>)}</ul>
    {selected && <button className="primary-button" disabled={busy} onClick={() => void book()}>Confirm replacement booking</button>}
    <PaginationButtons page={page} more={!!options.data && page < options.data.pagination.totalPages} onChange={value => { setPage(value); setSelected(''); }} />
  </div>;
}

type Contact = { firstName: string; lastName: string; phone: string | null; verifiedEmail: string };
function ParentAccount({ request, students }: { request: Request; students: ParentStudent[] }) {
  const account = useParentData<Contact>(request, '/account');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <>
    <Panel title="Parent contact details">
      <Feedback error={account.error || error} loading={!account.data} />
      {account.data && <form className="management-form" onSubmit={async event => {
        event.preventDefault(); const values = new FormData(event.currentTarget); setBusy(true); setError(''); setMessage('');
        try {
          await request('/account', { method: 'PATCH', ...jsonBody({
            firstName: values.get('firstName'), lastName: values.get('lastName'), phone: values.get('phone') || null
          }) });
          setMessage('Contact details saved for this organization.');
        } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
      }}>
        <label>First name<input name="firstName" required maxLength={100} defaultValue={account.data.firstName} /></label>
        <label>Last name<input name="lastName" required maxLength={100} defaultValue={account.data.lastName} /></label>
        <label>Phone<input name="phone" type="tel" maxLength={30} defaultValue={account.data.phone ?? ''} /></label>
        <label>Verified email<input type="email" readOnly value={account.data.verifiedEmail} /></label>
        <p>Use the profile menu to manage your verified email in Clerk.</p>
        <button className="primary-button" disabled={busy}>Save contact details</button>
      </form>}
      {message && <p role="status">{message}</p>}
    </Panel>
    <Panel title="Linked students">
      <ul className="family-links">{students.map(student => <li key={student.id} className="family-card">{personName(student)} · {student.organization.name}</li>)}</ul>
      <p>Contact the organization to request a change to access.</p>
    </Panel>
  </>;
}

type PolicyResult = {
  policies: { classGroup: string; policy: { version: number; minimumNoticeHours: number; eligibleAbsenceStatuses: string[];
    creditsEnabled: boolean; creditQuantity: number; creditLifetimeDays: number } | null;
    rules: { enabled: boolean; advanceAllowed: boolean; sameInstructor: boolean; levelMode: string; cancellationNoticeHours: number; expiryDays: number } | null }[];
  eligibilityCriteria: string[];
  parentPolicy: { url: string; version: string } | null;
  acknowledgments: { acceptedAt: string; termsVersion?: string; privacyVersion?: string; organizationPolicyVersion?: string }[];
};
const compatibilityLabels: Record<string, string> = {
  SAME_CLASS_GROUP: 'Same class group',
  SAME_INSTRUCTOR: 'Same instructor',
  SAME_LEVEL: 'Same level'
};
function ParentPolicies({ request }: { request: Request }) {
  const { data, error } = useParentData<PolicyResult>(request, '/policies');
  return <>
    <Panel title="Attendance and make-up policies">
      <Feedback error={error} loading={!data} />
      {data?.policies.length === 0 && <p>No current class enrollments have applicable policies.</p>}
      <ul className="family-links">{data?.policies.map(({ classGroup, policy, rules }, index) => <li key={classGroup + index} className="family-card parent-entry">
        <strong>{classGroup}</strong>
        {policy ? <>
          <p>Policy revision {policy.version} · Minimum notice {policy.minimumNoticeHours} hours</p>
          <p>Eligible official marks · {policy.eligibleAbsenceStatuses.map(statusText).join(', ') || 'None listed'}</p>
          <p>{policy.creditsEnabled ? `${policy.creditQuantity} credit per qualifying absence · Attendance-based validity ${policy.creditLifetimeDays} days` : 'Make-up credits disabled'}</p>
          {rules?.enabled && <p>Notice-based validity · {rules.expiryDays} days from the end of the missed class.
            {rules.advanceAllowed ? ' Replacement before or after the original class is allowed.' : ' Replacements must be after the original class.'}
            {rules.sameInstructor ? ' Same instructor required.' : ''}{rules.levelMode === 'SAME' ? ' Same level required.' : ''}
            {' '}Cancel at least {rules.cancellationNoticeHours} hours ahead to qualify for credit restoration.</p>}
        </> : <p>No policy is published for this class.</p>}
      </li>)}</ul>
      {data && <p>Compatibility · {data.eligibilityCriteria.map(item => compatibilityLabels[item] ?? statusText(item)).join(', ') || 'See eligible sessions'}. The booking picker also checks class capacity and applicable group rules.</p>}
      {data?.parentPolicy && <p><a href={data.parentPolicy.url} target="_blank" rel="noreferrer">Organization parent policy</a> · {data.parentPolicy.version}</p>}
    </Panel>
    <Panel title="Policy acknowledgments">
      {data?.acknowledgments.length === 0 && <p>No acknowledgments are recorded for this organization.</p>}
      <ul className="family-links">{data?.acknowledgments.map((item, index) => <li key={item.acceptedAt + index} className="family-card">
        <strong>Accepted {date(item.acceptedAt)}</strong>
        <p>Terms · {item.termsVersion ?? 'Unavailable'} · Privacy · {item.privacyVersion ?? 'Unavailable'}</p>
        {item.organizationPolicyVersion && <p>Organization policy · {item.organizationPolicyVersion}</p>}
      </li>)}</ul>
    </Panel>
  </>;
}

type Preferences = { emailReminders: boolean; bookingNotifications: boolean; scheduleChanges?:boolean };
function ParentSettings({ request }: { request: Request }) {
  const { data, error } = useParentData<Preferences>(request, '/preferences');
  const [message, setMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  return <>
    <Panel title="Email preferences">
      <Feedback error={error || saveError} loading={!data} />
      {data && <form className="management-form" onSubmit={async event => {
        event.preventDefault(); const values = new FormData(event.currentTarget); setBusy(true); setSaveError(''); setMessage('');
        try {
          await request('/preferences', { method: 'PUT', ...jsonBody({
            emailReminders: values.has('emailReminders'), bookingNotifications: values.has('bookingNotifications'), scheduleChanges: values.has('scheduleChanges')
          }) });
          setMessage('Email preferences saved.');
        } catch (err) { setSaveError(errorText(err)); } finally { setBusy(false); }
      }}>
        <label className="scheduling-checkbox"><input type="checkbox" name="emailReminders" defaultChecked={data.emailReminders} /> Class reminders</label>
        <label className="scheduling-checkbox"><input type="checkbox" name="bookingNotifications" defaultChecked={data.bookingNotifications} /> Booking notifications</label>
        <label className="scheduling-checkbox"><input type="checkbox" name="scheduleChanges" defaultChecked={data.scheduleChanges??false} /> Class reschedules and cancellations</label>
        <p>Class reminders, class changes and booking updates are emailed only when you opt in and your organization enables them. Reminders use the timing chosen by your school.</p>
        <button className="primary-button" disabled={busy}>Save preferences</button>
      </form>}
      {message && <p role="status">{message}</p>}
    </Panel>
    <Panel title="Account security"><p>Use the profile menu to manage sign-in, verified emails, and active sessions in Clerk.</p><UserButton /></Panel>
  </>;
}

type ContactOptions = { name: string; email: string | null; phone: string | null;
  instructors: (Omit<Contact, 'verifiedEmail'> & { id: string; email: string | null })[] };
function ContactLinks({ email, phone }: { email: string | null; phone: string | null }) {
  return <div className="family-actions">
    {email && <a href={'mailto:' + email}>{email}</a>}
    {phone && <a href={'tel:' + phone}>{phone}</a>}
    {!email && !phone && <span>No contact details published.</span>}
  </div>;
}
function ParentContact({ request }: { request: Request }) {
  const { data, error } = useParentData<ContactOptions>(request, '/contact');
  return <>
    <Panel title="Organization contact">
      <Feedback error={error} loading={!data} />
      {data && <div className="family-card parent-entry"><strong>{data.name}</strong><ContactLinks email={data.email} phone={data.phone} /></div>}
    </Panel>
    <Panel title="Instructors">
      {data?.instructors.length === 0 && <p>No instructor contacts are available for current classes.</p>}
      <ul className="family-links">{data?.instructors.map(instructor => <li className="family-card parent-entry" key={instructor.id}>
        <strong>{personName(instructor)}</strong><ContactLinks email={instructor.email} phone={instructor.phone} />
      </li>)}</ul>
    </Panel>
  </>;
}
