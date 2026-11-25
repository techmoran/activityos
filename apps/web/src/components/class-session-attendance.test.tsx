// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceSnapshot } from '@/lib/use-attendance';
import { ClassSessionAttendance } from './class-session-attendance';

vi.mock('next/link', () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState({}, '', '/'); });

type Status = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | null;
function createSnapshot(options: { initialized?: boolean; status?: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED'; sheetStatus?: 'DRAFT' | 'SUBMITTED'; records?: Status[] } = {}) {
  const records = options.records ?? [];
  const roster = records.map((status, index) => ({
    id: `record-${index + 1}`, studentId: `student-${index + 1}`,
    student: { id: `student-${index + 1}`, firstName: ['Maya', 'Anjali', 'Rishi', 'Noor', 'Isha'][index] ?? `Student${index}`, lastName: 'Patel' },
    enrollmentId: `enrollment-${index + 1}`, status, arrivalAt: null
  }));
  return {
    initialized: options.initialized ?? true,
    session: {
      id: 'session-1', classGroupId: 'group-1', classGroup: { id: 'group-1', name: 'Beginner Dance' },
      instructorId: 'instructor-1', instructor: { id: 'instructor-1', firstName: 'Asha', lastName: 'Rao' },
      sessionDate: '2030-01-07', startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles',
      startsAt: '2030-01-08T01:00:00.000Z', endsAt: '2030-01-08T02:00:00.000Z',
      status: options.status ?? 'SCHEDULED', origin: 'GENERATED' as const, recurringScheduleId: 'schedule-1'
    },
    sheet: options.initialized === false ? null : {
      id: 'sheet-1', status: options.sheetStatus ?? 'DRAFT', rosterSnapshottedAt: '2030-01-01T00:00:00.000Z',
      revision: options.sheetStatus === 'SUBMITTED' ? 2 : 0, submittedAt: options.sheetStatus === 'SUBMITTED' ? '2030-01-07T20:00:00.000Z' : null,
      submittedByActorId: null
    },
    records: roster,
    summary: { total: roster.length, marked: roster.filter((record) => record.status !== null).length, unmarked: roster.filter((record) => record.status === null).length }
  };
}
type Snapshot = AttendanceSnapshot;
type Updates = { updates: { recordId: string; status: Status }[] };
function ok(data: unknown) { const copy = JSON.parse(JSON.stringify(data)); return { ok: true, status: 200, json: async () => ({ data: copy }) }; }
function fail(message: string, status = 400, fields?: Record<string, string>) { return { ok: false, status, json: async () => ({ error: { message, fields } }) }; }
type Response = ReturnType<typeof ok> | ReturnType<typeof fail>;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function mockApi(initial: Snapshot = createSnapshot(), options: {
  initialize?: Snapshot;
  patch?: (body: Updates, call: number) => Response | Promise<Response>;
  submit?: () => Response | Promise<Response>;
  reconcile?: () => Response | Promise<Response>;
} = {}) {
  let saved = initial;
  const requests: { url: string; init?: RequestInit }[] = [];
  let patches = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); requests.push({ url, init });
    if (url.endsWith('/attendance') && (!init?.method || init.method === 'GET')) return ok(saved);
    if (url.endsWith('/attendance/initialize')) { saved = options.initialize ?? createSnapshot({ records: [null] }); return ok(saved); }
    if(url.endsWith('/attendance/reconcile-credits'))return options.reconcile?options.reconcile():fail('Reconciliation disabled',403);
    if (url.endsWith('/attendance/submit')) {
      if (options.submit) return options.submit();
      saved = { ...saved, sheet: { ...saved.sheet!, status: 'SUBMITTED', submittedAt: '2030-01-07T20:00:00.000Z' } };
      return ok(saved);
    }
    if (url.endsWith('/attendance') && init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Updates;
      patches += 1;
      if (options.patch) return options.patch(body, patches);
      saved = { ...saved, sheet: { ...saved.sheet!, revision: saved.sheet!.revision + 1 }, records: saved.records.map((r) => {
        const update = body.updates.find((u) => u.recordId === r.id); return update ? { ...r, status: update.status } : r;
      }) };
      return ok(saved);
    }
    return fail('Unexpected request');
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, requests, setSaved: (value: Snapshot) => { saved = value; }, patches: () => requests.filter((r) => r.init?.method === 'PATCH') };
}
const groupFor = (name = 'Maya Patel') => screen.getByRole('radiogroup', { name: `Attendance for ${name}` });
const mark = (status: string, name = 'Maya Patel') => fireEvent.click(within(groupFor(name)).getByRole('radio', { name: status }));
const submitButton = () => screen.getByRole('button', { name: 'Submit Attendance' });
async function ready() { await screen.findByRole('heading', { name: 'Student roster' }); }
async function saved() { await waitFor(() => expect(screen.getByText('All changes saved')).toBeTruthy()); }

describe('Provider attendance autosave', () => {
  it('loads without writes and requires explicit roster initialization', async () => {
    const api = mockApi(createSnapshot({ initialized: false }), { initialize: createSnapshot({ records: [null] }) });
    render(<ClassSessionAttendance sessionId="session-1" />);
    expect(await screen.findByText('Attendance has not been initialized')).toBeTruthy();
    expect(api.requests).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Take Attendance' }));
    await ready();
    expect(within(groupFor()).getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(api.requests.map((r) => r.init?.method)).toEqual([undefined, 'POST']);
    expect(api.requests[1].init?.body).toBe('{}');
    expect(screen.queryByRole('button', { name: 'Save Draft' })).toBeNull();
  });

  it('shows session context, student links and summary counts without inferring marks', async () => {
    mockApi(createSnapshot({ records: ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', null] }));
    render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    expect(screen.getByRole('heading', { name: 'Beginner Dance' })).toBeTruthy();
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Maya Patel/ }).getAttribute('href')).toBe('/students/student-1');
    expect(document.querySelector('.attendance-summary-total strong')?.textContent).toBe('5');
    for (const status of ['present', 'absent', 'late', 'excused', 'unmarked']) expect(document.querySelector(`.attendance-summary-${status} strong`)?.textContent).toBe('1');
  });

  it.each(['Present', 'Absent', 'Late', 'Excused'])('autosaves %s with exclusive selection and immediate summary feedback', async (status) => {
    const api = mockApi(createSnapshot({ records: [null] }));
    render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    mark(status);
    expect(within(groupFor()).getByRole('radio', { name: status }).getAttribute('aria-checked')).toBe('true');
    expect(within(groupFor()).getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    expect(document.querySelector(`.attendance-summary-${status.toLowerCase()} strong`)?.textContent).toBe('1');
    expect(submitButton()).toHaveProperty('disabled', true);
    await saved();
    expect(JSON.parse(String(api.patches()[0].init?.body))).toEqual({ updates: [{ recordId: 'record-1', status: status.toUpperCase() }] });
    expect(submitButton()).toHaveProperty('disabled', false);
  });

  it('uses an explicit Unmarked action; repeated selected taps do not clear a mark', async () => {
    const api = mockApi(createSnapshot({ records: ['PRESENT'] }));
    render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    mark('Present'); expect(api.patches()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Unmark Maya Patel' }));
    expect(within(groupFor()).getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    await saved();
    expect(JSON.parse(String(api.patches()[0].init?.body))).toEqual({ updates: [{ recordId: 'record-1', status: null }] });
    expect(submitButton()).toHaveProperty('disabled', true);
  });

  it('supports radio-group arrow keys, Home and End with a roving tab stop', async () => {
    mockApi(createSnapshot({ records: [null] }));
    const user = userEvent.setup(); render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    within(groupFor()).getByRole('radio', { name: 'Present' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(within(groupFor()).getByRole('radio', { name: 'Absent' }));
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{End}'); expect(document.activeElement?.textContent).toBe('Excused');
    await user.keyboard('{Home}'); expect(document.activeElement?.textContent).toBe('Present');
    expect(within(groupFor()).getAllByRole('radio').filter((r) => r.tabIndex === 0)).toHaveLength(1);
    await saved();
  });

  it('coalesces rapid changes across students into one bounded PATCH with unique record IDs', async () => {
    const api = mockApi(createSnapshot({ records: [null, null] }));
    render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    mark('Present'); mark('Absent'); mark('Late'); mark('Excused', 'Anjali Patel');
    await saved(); expect(api.patches()).toHaveLength(1);
    expect(JSON.parse(String(api.patches()[0].init?.body))).toEqual({ updates: [{ recordId: 'record-1', status: 'LATE' }, { recordId: 'record-2', status: 'EXCUSED' }] });
  });

  it('serializes writes and preserves newer edits when an older PATCH response arrives', async () => {
    const first = deferred<Response>();
    const api = mockApi(createSnapshot({ records: [null] }), { patch: (body, call) => call === 1 ? first.promise : ok(createSnapshot({ records: [body.updates[0].status] })) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Present');
    await waitFor(() => expect(api.patches()).toHaveLength(1));
    mark('Absent'); mark('Late');
    expect(api.patches()).toHaveLength(1); expect(submitButton()).toHaveProperty('disabled', true);
    await act(async () => first.resolve(ok(createSnapshot({ records: ['PRESENT'] }))));
    expect(within(groupFor()).getByRole('radio', { name: 'Late' }).getAttribute('aria-checked')).toBe('true');
    await saved(); expect(api.patches()).toHaveLength(2);
    expect(JSON.parse(String(api.patches()[1].init?.body)).updates).toEqual([{ recordId: 'record-1', status: 'LATE' }]);
  });

  it('persists a return to the old saved value while a previous mark is in flight', async () => {
    const first = deferred<Response>();
    const api = mockApi(createSnapshot({ records: [null] }), { patch: (body, call) => call === 1 ? first.promise : ok(createSnapshot({ records: [body.updates[0].status] })) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Present');
    await waitFor(() => expect(api.patches()).toHaveLength(1)); fireEvent.click(screen.getByRole('button', { name: 'Unmark Maya Patel' }));
    await act(async () => first.resolve(ok(createSnapshot({ records: ['PRESENT'] })))); await saved();
    expect(JSON.parse(String(api.patches()[1].init?.body)).updates[0].status).toBeNull();
  });

  it.each([400, 404])('retains selections and field errors after HTTP %s, then safely retries', async (status) => {
    const api = mockApi(createSnapshot({ records: [null] }), { patch: (_, call) => call === 1 ? fail('Save failed.', status, { updates: 'Review this roster record.' }) : ok(createSnapshot({ records: ['LATE'] })) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Late');
    expect(await screen.findByText('Review this roster record.')).toBeTruthy();
    expect(within(groupFor()).getByRole('radio', { name: 'Late' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('All changes saved')).toBeNull(); expect(submitButton()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await saved();
    expect(api.patches()).toHaveLength(2);
    expect(api.requests.filter((r) => !r.init?.method)).toHaveLength(2);
  });

  it('handles a network failure without dropping selections', async () => {
    mockApi(createSnapshot({ records: [null] }), { patch: () => Promise.reject(new Error('Connection unavailable')) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Excused');
    expect(await screen.findByText('Connection unavailable')).toBeTruthy();
    expect(within(groupFor()).getByRole('radio', { name: 'Excused' }).getAttribute('aria-checked')).toBe('true');
    expect(submitButton()).toHaveProperty('disabled', true);
  });

  it('preserves an explicit unmark after a network failure whose write may have committed', async () => {
    const api = mockApi(createSnapshot({ records: [null] }), { patch: (_, call) => {
      if (call === 1) { api.setSaved(createSnapshot({ records: ['PRESENT'] })); return Promise.reject(new Error('Response lost')); }
      return ok(createSnapshot({ records: [null] }));
    } });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Present');
    expect(await screen.findByText('Response lost')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unmark Maya Patel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await saved();
    expect(JSON.parse(String(api.patches()[1].init?.body)).updates).toEqual([{ recordId: 'record-1', status: null }]);
    expect(within(groupFor()).getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
  });

  it('refreshes a 409 conflict without overwriting unsaved choices', async () => {
    const api = mockApi(createSnapshot({ records: [null] }), { patch: (_, call) => call === 1 ? fail('Sheet changed.', 409) : ok(createSnapshot({ records: ['LATE'] })) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Late');
    api.setSaved(createSnapshot({ records: ['ABSENT'] }));
    expect(await screen.findByText('Sheet changed.')).toBeTruthy();
    await waitFor(() => expect(api.requests.filter((r) => !r.init?.method)).toHaveLength(2));
    expect(within(groupFor()).getByRole('radio', { name: 'Late' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await saved();
  });

  it('rejects a response older than the latest confirmed sheet revision', async () => {
    const initial = createSnapshot({ records: [null] }); initial.sheet!.revision = 2;
    mockApi(initial, { patch: () => ok(createSnapshot({ records: ['PRESENT'] })) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Present');
    expect(await screen.findByText('The server returned an older attendance revision. Refresh attendance before continuing.')).toBeTruthy();
    expect(within(groupFor()).getByRole('radio', { name: 'Present' }).getAttribute('aria-checked')).toBe('true');
    expect(submitButton()).toHaveProperty('disabled', true);
  });

  it('locks a sheet submitted elsewhere and preserves the unsaved choice separately from its saved mark', async () => {
    const api = mockApi(createSnapshot({ records: [null] }), { patch: () => fail('Sheet submitted.', 409) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Late');
    api.setSaved(createSnapshot({ records: ['ABSENT'], sheetStatus: 'SUBMITTED' }));
    expect(await screen.findByText(/This roster was submitted elsewhere/)).toBeTruthy();
    expect(screen.getByText('Unsaved choice: Late')).toBeTruthy();
    expect(within(groupFor()).getByRole('radio', { name: 'Absent' })).toHaveProperty('disabled', true);
    expect(within(groupFor()).getByRole('radio', { name: 'Absent' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Submit Attendance' })).toBeNull();
  });

  it('clears debounce timers on unmount without sending a queued write', async () => {
    vi.useFakeTimers(); const api = mockApi(createSnapshot({ records: [null] }));
    const view = render(<ClassSessionAttendance sessionId="session-1" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    mark('Present'); view.unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(api.patches()).toHaveLength(0); expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts an in-flight request and ignores its late result after unmount', async () => {
    const first = deferred<Response>(); const api = mockApi(createSnapshot({ records: [null] }), { patch: () => first.promise });
    const view = render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Present');
    await waitFor(() => expect(api.patches()).toHaveLength(1)); mark('Late'); view.unmount();
    expect(api.patches()[0].init?.signal?.aborted).toBe(true);
    await act(async () => first.resolve(ok(createSnapshot({ records: ['PRESENT'] }))));
    expect(api.patches()).toHaveLength(1);
  });

  it('warns for in-app navigation and reload while pending, then removes guards after saving', async () => {
    const first = deferred<Response>(); mockApi(createSnapshot({ records: [null] }), { patch: () => first.promise });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Present');
    const link = screen.getByRole('link', { name: /Back to Class Sessions/ });
    fireEvent.click(link); expect(confirm).toHaveBeenCalledTimes(1);
    const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(screen.getByText('Saving…', { selector: '.attendance-save-copy span' })).toBeTruthy());
    await act(async () => first.resolve(ok(createSnapshot({ records: ['PRESENT'] }))));
    await saved(); confirm.mockClear(); link.addEventListener('click', (e) => e.preventDefault()); fireEvent.click(link); expect(confirm).not.toHaveBeenCalled();
    const savedEvent = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(savedEvent); expect(savedEvent.defaultPrevented).toBe(false);
  });

  it('guards browser Back navigation while edits are pending', async () => {
    window.history.replaceState({}, '', '/class-sessions/session-1/attendance');
    mockApi(createSnapshot({ records: [null] })); const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); mark('Late');
    window.history.pushState({}, '', '/class-sessions'); window.dispatchEvent(new PopStateEvent('popstate'));
    expect(confirm).toHaveBeenCalled(); expect(window.location.pathname).toBe('/class-sessions/session-1/attendance');
  });

  it('requires confirmed persisted marks before submission and prevents duplicate requests', async () => {
    const submit = deferred<Response>(); const api = mockApi(createSnapshot({ records: [null] }), { submit: () => submit.promise });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); expect(submitButton()).toHaveProperty('disabled', true);
    mark('Present'); expect(submitButton()).toHaveProperty('disabled', true); await saved();
    expect(screen.getByText('Ready to submit')).toBeTruthy(); fireEvent.click(submitButton());
    expect(screen.getByRole('alertdialog', { name: 'Submit attendance?' })).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Confirm submission' }); fireEvent.click(confirm); fireEvent.click(confirm);
    expect(api.requests.filter((r) => r.url.endsWith('/submit'))).toHaveLength(1);
    expect(api.requests.find((r) => r.url.endsWith('/submit'))?.init?.body).toBe('{}');
    await act(async () => submit.resolve(ok(createSnapshot({ records: ['PRESENT'], sheetStatus: 'SUBMITTED' }))));
    expect(await screen.findByText('Attendance submitted. The roster is now read-only.')).toBeTruthy();
    expect(within(groupFor()).getByRole('radio', { name: 'Present' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: 'Submit Attendance' })).toBeNull();
  });

  it('refreshes after failed submission, requires error recovery and never falsely claims success', async () => {
    const api = mockApi(createSnapshot({ records: ['PRESENT'] }), { submit: () => fail('Submission unavailable.', 500) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready(); fireEvent.click(submitButton()); fireEvent.click(screen.getByRole('button', { name: 'Confirm submission' }));
    expect(await screen.findByText('Submission unavailable.')).toBeTruthy();
    await waitFor(() => expect(api.requests.filter((r) => !r.init?.method)).toHaveLength(2));
    expect(screen.queryByText('Attendance submitted. The roster is now read-only.')).toBeNull(); expect(submitButton()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh attendance' }));
    await waitFor(() => expect(submitButton()).toHaveProperty('disabled', false));
  });

  it('handles submit 409 by displaying the authoritative submitted state', async () => {
    const api = mockApi(createSnapshot({ records: ['PRESENT'] }), { submit: () => fail('Already submitted.', 409) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    api.setSaved(createSnapshot({ records: ['PRESENT'], sheetStatus: 'SUBMITTED' }));
    fireEvent.click(submitButton()); fireEvent.click(screen.getByRole('button', { name: 'Confirm submission' }));
    expect(await screen.findByText('Attendance is submitted. The latest saved roster is shown.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit Attendance' })).toBeNull();
  });

  it('keeps submission disabled when recovery GET fails', async () => {
    const api = mockApi(createSnapshot({ records: ['PRESENT'] }), { submit: () => fail('Submit unavailable.', 500) });
    render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    api.fetchMock.mockImplementation(async (input, init) => init?.method === 'POST' ? fail('Submit unavailable.', 500) : fail('Session not found.', 404));
    fireEvent.click(submitButton()); fireEvent.click(screen.getByRole('button', { name: 'Confirm submission' }));
    expect(await screen.findByText(/latest saved roster could not be confirmed/)).toBeTruthy(); expect(submitButton()).toHaveProperty('disabled', true);
  });

  it.each([false, true])('keeps cancelled sessions read-only (initialized=%s)', async (initialized) => {
    mockApi(createSnapshot({ initialized, status: 'CANCELLED', records: initialized ? ['PRESENT'] : [] }));
    render(<ClassSessionAttendance sessionId="session-1" />);
    expect(await screen.findByText(initialized ? /session is cancelled/i : 'Cancelled sessions cannot start attendance.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Take Attendance' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Submit Attendance' })).toBeNull();
    if (initialized) expect(within(groupFor()).getByRole('radio', { name: 'Present' })).toHaveProperty('disabled', true);
  });

  it('supports an empty historical roster without fabricated rows', async () => {
    mockApi(createSnapshot()); render(<ClassSessionAttendance sessionId="session-1" />); await ready();
    expect(screen.getByText('No eligible students in this session roster.')).toBeTruthy(); expect(screen.queryByRole('radiogroup')).toBeNull(); expect(submitButton()).toHaveProperty('disabled', false);
  });

  it('displays tenant-scoped not-found errors without fabricating or initializing a sheet', async () => {
    const api = mockApi(); api.fetchMock.mockImplementationOnce(async () => fail('Class session not found', 404));
    render(<ClassSessionAttendance sessionId="foreign-session" />);
    expect(await screen.findByText('Class session not found')).toBeTruthy(); expect(screen.queryByRole('radiogroup')).toBeNull(); expect(api.requests).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});


describe('Booking-linked attendance workspace', () => {
  it('labels make-up participants and sends server roster/revision tokens while autosaving', async () => {
    const base=createSnapshot({records:[null]});
    const snapshot: Snapshot={...base,rosterVersion:'a'.repeat(64),participationCounts:{regular:0,makeUp:1},records:base.records.map(r=>({...r,enrollmentId:null,bookingId:'booking-1',participantType:'MAKE_UP_BOOKING',participantKey:'MAKE_UP_BOOKING:booking-1'}))};
    const api=mockApi(snapshot);render(<ClassSessionAttendance sessionId="session-1" />);await ready();
    expect(screen.getByText('Make-up booking')).toBeTruthy();expect(screen.getByText('0 regular · 1 additional make-up participants')).toBeTruthy();
    mark('Present');await saved();
    expect(JSON.parse(String(api.patches()[0].init?.body))).toEqual({updates:[{recordId:'record-1',status:'PRESENT'}],rosterVersion:'a'.repeat(64),expectedRevision:0});
  });
  it('shows historical identity conflicts without permitting marking or submission',async()=>{
    const snapshot:Snapshot={...createSnapshot({records:['PRESENT']}),rosterChanged:true,rosterConflicts:[{reasonCode:'HISTORICAL_ENROLLMENT_CONFLICT',studentId:'student-1',message:'Saved enrollment needs manual review.'}]};
    const api=mockApi(snapshot);render(<ClassSessionAttendance sessionId="session-1" />);await ready();
    expect(screen.getByText('Saved enrollment needs manual review.')).toBeTruthy();expect(submitButton()).toHaveProperty('disabled',true);
    expect(within(groupFor()).getByRole('radio',{name:'Absent'})).toHaveProperty('disabled',true);expect(api.patches()).toHaveLength(0);
  });
  it('requires explicit roster synchronization and retains saved regular marks',async()=>{
    const snapshot:Snapshot={...createSnapshot({records:['PRESENT']}),rosterChanged:true,rosterVersion:'a'.repeat(64)};
    const next:Snapshot={...snapshot,rosterChanged:false,rosterVersion:'b'.repeat(64)};
    const api=mockApi(snapshot,{initialize:next});render(<ClassSessionAttendance sessionId="session-1" />);await ready();
    expect(submitButton()).toHaveProperty('disabled',true);fireEvent.click(screen.getByRole('button',{name:'Synchronize roster'}));
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Synchronize roster'})).toBeNull());
    expect(within(groupFor()).getByRole('radio',{name:'Present'}).getAttribute('aria-checked')).toBe('true');
    expect(api.requests.filter(r=>r.url.endsWith('/initialize'))).toHaveLength(1);expect(api.patches()).toHaveLength(0);
  });
});


describe('Roster changes while attendance is saving', () => {
 it('preserves an unsaved removed participant choice until explicitly discarded',async()=>{
  const initial:Snapshot={...createSnapshot({records:[null]}),rosterVersion:'a'.repeat(64)};
  const removed:Snapshot={...initial,records:[],summary:{total:0,marked:0,unmarked:0},rosterChanged:false,rosterVersion:'b'.repeat(64)};
  const api=mockApi(initial,{patch:()=>{api.setSaved(removed);return fail('The roster changed.',409);}});
  render(<ClassSessionAttendance sessionId="session-1" />);await ready();mark('Present');
  const discard=await screen.findByRole('button',{name:'Discard removed participant choices'});
  expect(screen.getByText(/Some unsaved choices belong to participants removed/)).toBeTruthy();expect(submitButton()).toHaveProperty('disabled',true);
  fireEvent.click(discard);await waitFor(()=>expect(screen.queryByRole('button',{name:'Discard removed participant choices'})).toBeNull());
  expect(screen.getByText('Unsaved choices for removed participants discarded. Saved attendance history is unchanged.')).toBeTruthy();expect(api.patches()).toHaveLength(1);
 });
});


describe('Mixed booking and regular roster presentation',()=>{
 it('shows both source labels while retaining all four status controls',async()=>{
  const base=createSnapshot({records:[null,null]});const snapshot:Snapshot={...base,rosterVersion:'a'.repeat(64),participationCounts:{regular:1,makeUp:1},records:base.records.map((r,i)=>i?{...r,enrollmentId:null,bookingId:'booking-1',participantType:'MAKE_UP_BOOKING'}:{...r,participantType:'REGULAR_ENROLLMENT'})};mockApi(snapshot);render(<ClassSessionAttendance sessionId="session-1"/>);await ready();expect(screen.getByText('Enrollment record preserved')).toBeTruthy();expect(screen.getByText('Make-up booking',{exact:true})).toBeTruthy();expect(screen.getAllByRole('radio')).toHaveLength(8);expect(submitButton()).toHaveProperty('disabled',true);
 });
});

describe('Inline attendance make-up effects',()=>{
 it('shows the persisted issuance confirmation and credit link after autosave without a notice form',async()=>{const initial=createSnapshot({records:[null]});const saved:Snapshot={...createSnapshot({records:['ABSENT']}),records:createSnapshot({records:['ABSENT']}).records.map(r=>({...r,makeUpCredit:{message:'Absent recorded. One make-up credit issued.',creditId:'credit-1',status:'PENDING'}}))};mockApi(initial,{patch:()=>ok(saved)});render(<ClassSessionAttendance sessionId="session-1"/>);await screen.findByRole('radiogroup');await userEvent.click(screen.getByRole('radio',{name:'Absent'}));await screen.findByText('Absent recorded. One make-up credit issued.');expect(screen.getByRole('link',{name:/Make-up credit details/}).getAttribute('href')).toBe('/make-up-credits/credit-1');expect(screen.queryByText('Record absence')).toBeNull();});
 it('reconciles an existing Absent record inline with revision and roster IDs without changing attendance',async()=>{const snap:Snapshot={...createSnapshot({records:['ABSENT']}),rosterVersion:'a'.repeat(64),records:createSnapshot({records:['ABSENT']}).records.map(r=>({...r,makeUpCredit:{canReconcile:true,message:'Saved absence has not been evaluated.'}}))};const saved:Snapshot={...snap,records:snap.records.map(r=>({...r,makeUpCredit:{message:'Absent recorded. One make-up credit issued.',creditId:'credit-1',canReconcile:false}}))};const api=mockApi(snap,{reconcile:()=>ok(saved)});render(<ClassSessionAttendance sessionId="session-1"/>);await userEvent.click(await screen.findByRole('button',{name:'Reconcile saved absence'}));await screen.findByText('Absent recorded. One make-up credit issued.');expect(api.patches()).toHaveLength(0);const request=api.requests.find(r=>r.url.endsWith('/reconcile-credits'));expect(JSON.parse(String(request?.init?.body))).toMatchObject({updates:[{recordId:'record-1',status:'ABSENT'}],expectedRevision:0,rosterVersion:'a'.repeat(64)});expect(screen.getByRole('radio',{name:'Absent'}).getAttribute('aria-checked')).toBe('true');});
 it('shows a blocked reconciliation inline while preserving the existing attendance context',async()=>{const snap:Snapshot={...createSnapshot({records:['ABSENT']}),records:createSnapshot({records:['ABSENT']}).records.map(r=>({...r,makeUpCredit:{canReconcile:true,message:'Saved absence has not been evaluated.'}}))};mockApi(snap,{reconcile:()=>fail('Reconciliation requires explicitly enabled administration.',403)});render(<ClassSessionAttendance sessionId="session-1"/>);await userEvent.click(await screen.findByRole('button',{name:'Reconcile saved absence'}));await screen.findByText('Reconciliation requires explicitly enabled administration.');expect(screen.getByRole('radio',{name:'Absent'}).getAttribute('aria-checked')).toBe('true');expect(screen.getByRole('button',{name:'Reconcile saved absence'})).toBeTruthy();});
});
