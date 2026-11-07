// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClassSessionAttendance } from './class-session-attendance';

vi.mock('next/link', () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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
      revision: 0, submittedAt: options.sheetStatus === 'SUBMITTED' ? '2030-01-07T20:00:00.000Z' : null,
      submittedByActorId: null
    },
    records: roster,
    summary: { total: roster.length, marked: roster.filter((record) => record.status !== null).length, unmarked: roster.filter((record) => record.status === null).length }
  };
}
function ok(data: unknown) { return { ok: true, json: async () => ({ data }) }; }
function fail(message: string, fields?: Record<string, string>) { return { ok: false, json: async () => ({ error: { message, fields } }) }; }
function mockApi(initial = createSnapshot(), options: { initialize?: ReturnType<typeof createSnapshot>; patch?: (body: { updates: { recordId: string; status: Status }[] }) => unknown; submit?: ReturnType<typeof createSnapshot> | null; patchDelay?: Promise<unknown> } = {}) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); requests.push({ url, init });
    if (url.endsWith('/attendance') && (!init?.method || init.method === 'GET')) return ok(initial);
    if (url.endsWith('/attendance/initialize')) return ok(options.initialize ?? createSnapshot({ records: ['PRESENT'] }));
    if (url.endsWith('/attendance/submit')) return options.submit ? ok(options.submit) : fail('Attendance has unmarked students.');
    if (url.endsWith('/attendance') && init?.method === 'PATCH') {
      if (options.patchDelay) return options.patchDelay;
      return typeof options.patch === 'function' ? options.patch(JSON.parse(String(init.body))) : fail('PATCH was not configured');
    }
    return fail('Unexpected request');
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, requests };
}

describe('Provider session attendance screen', () => {
  it('shows an uninitialized state without initializing during GET', async () => {
    const { requests } = mockApi(createSnapshot({ initialized: false, records: [] }));
    render(<ClassSessionAttendance sessionId="session-1" />);
    expect(await screen.findByText('Attendance has not been initialized')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take Attendance' })).toBeTruthy();
    expect(requests).toHaveLength(1);
    expect(requests[0].init?.method).toBeUndefined();
  });

  it('requires explicit initialization and then displays the returned historical roster', async () => {
    const { requests } = mockApi(createSnapshot({ initialized: false }), { initialize: createSnapshot({ records: ['PRESENT', null] }) });
    const user = userEvent.setup();
    render(<ClassSessionAttendance sessionId="session-1" />);
    await user.click(await screen.findByRole('button', { name: 'Take Attendance' }));
    expect(await screen.findByRole('heading', { name: 'Student roster' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Maya Patel/ }).getAttribute('href')).toBe('/students/student-1');
    expect(requests.map((request) => request.init?.method)).toEqual([undefined, 'POST']);
    expect(requests[1].init?.body).toBe('{}');
    expect(screen.getByText('Attendance roster initialized from enrollment history for this session.')).toBeTruthy();
  });

  it('shows session details, all statuses, unmarked labels, and summary counts derived from records', async () => {
    mockApi(createSnapshot({ records: ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', null] }));
    render(<ClassSessionAttendance sessionId="session-1" />);
    const roster = await screen.findByRole('region', { name: 'Attendance summary' });
    expect(screen.getByRole('heading', { name: 'Beginner Dance' })).toBeTruthy();
    expect(screen.getByText(/Asha Rao/)).toBeTruthy();
    expect(screen.getByText('Total roster').parentElement?.textContent).toContain('5');
    expect(document.querySelector('.attendance-summary-present strong')?.textContent).toBe('1');
    expect(document.querySelector('.attendance-summary-absent strong')?.textContent).toBe('1');
    expect(document.querySelector('.attendance-summary-late strong')?.textContent).toBe('1');
    expect(document.querySelector('.attendance-summary-excused strong')?.textContent).toBe('1');
    expect(document.querySelector('.attendance-summary-unmarked strong')?.textContent).toBe('1');
    expect(within(roster).getByText('5')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: 'Attendance for Isha Patel' }) as HTMLSelectElement).value).toBe('');
    expect(document.querySelector('.attendance-status-unmarked')?.textContent).toBe('Unmarked');
  });

  it('saves only changed roster entries and leaves unchanged entries out of the payload', async () => {
    const initial = createSnapshot({ records: [null, 'PRESENT', null] });
    const saved = createSnapshot({ records: ['ABSENT', 'PRESENT', null] });
    const { requests } = mockApi(initial, { patch: (body) => { expect(body).toEqual({ updates: [{ recordId: 'record-1', status: 'ABSENT' }] }); return ok(saved); } });
    const user = userEvent.setup();
    render(<ClassSessionAttendance sessionId="session-1" />);
    const save = await screen.findByRole('button', { name: /Save Draft/ });
    expect(save).toHaveProperty('disabled', true);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Attendance for Maya Patel' }), 'ABSENT');
    expect(await screen.findByText(/1 unsaved change/)).toBeTruthy();
    await user.click(save);
    expect(await screen.findByText('Draft attendance saved.')).toBeTruthy();
    const patch = requests.find((request) => request.init?.method === 'PATCH');
    expect(patch).toBeTruthy();
    expect(JSON.parse(String(patch?.init?.body))).toEqual({ updates: [{ recordId: 'record-1', status: 'ABSENT' }] });
    expect(screen.getByRole('button', { name: /Save Draft/ })).toHaveProperty('disabled', true);
  });

  it('keeps local edits after a failed save and displays validation details', async () => {
    const { requests } = mockApi(createSnapshot({ records: [null] }), { patch: () => fail('Please correct attendance.', { updates: 'A record is no longer in this roster.' }) });
    const user = userEvent.setup();
    render(<ClassSessionAttendance sessionId="session-1" />);
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Attendance for Maya Patel' }), 'LATE');
    await user.click(screen.getByRole('button', { name: /Save Draft/ }));
    expect(await screen.findByText('Please correct attendance.')).toBeTruthy();
    expect(screen.getByText('A record is no longer in this roster.')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: 'Attendance for Maya Patel' }) as HTMLSelectElement).value).toBe('LATE');
    expect(screen.getByText(/1 unsaved change/)).toBeTruthy();
    expect(requests.filter((request) => request.init?.method === 'PATCH')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Retry save' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Retry save' }));
    expect(requests.filter((request) => request.init?.method === 'PATCH')).toHaveLength(2);
    expect((screen.getByRole('combobox', { name: 'Attendance for Maya Patel' }) as HTMLSelectElement).value).toBe('LATE');
  });

  it('disables submission while unmarked, requires confirmation, then shows submitted read-only state', async () => {
    const submitted = createSnapshot({ sheetStatus: 'SUBMITTED', records: ['PRESENT'] });
    const { requests } = mockApi(createSnapshot({ records: [null] }), {
      patch: () => ok(createSnapshot({ records: ['PRESENT'] })), submit: submitted
    });
    const user = userEvent.setup();
    render(<ClassSessionAttendance sessionId="session-1" />);
    const submit = await screen.findByRole('button', { name: 'Submit Attendance' });
    expect(submit).toHaveProperty('disabled', true);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Attendance for Maya Patel' }), 'PRESENT');
    expect(submit).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: /Save Draft/ }));
    expect(await screen.findByText('Draft attendance saved.')).toBeTruthy();
    await user.click(submit);
    expect(await screen.findByRole('alertdialog', { name: 'Submit attendance?' })).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Confirm submission' }));
    expect(await screen.findByText('Attendance submitted. The roster is now read-only.')).toBeTruthy();
    expect(screen.getByText('Submitted')).toBeTruthy();
    expect(screen.getByText(/Submitted Jan/)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Attendance for Maya Patel' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /Save Draft/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit Attendance' })).toBeNull();
    expect(requests.filter((request) => request.url.endsWith('/attendance/submit'))).toHaveLength(1);
  });

  it('blocks initialization for cancelled sessions and permits viewing an existing sheet as read-only', async () => {
    mockApi(createSnapshot({ status: 'CANCELLED', records: [null] }));
    render(<ClassSessionAttendance sessionId="session-1" />);
    expect(await screen.findByText(/session is cancelled/i)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Attendance for Maya Patel' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: 'Take Attendance' })).toBeNull();
  });

  it('does not offer initialization for a cancelled session without an existing sheet', async () => {
    mockApi(createSnapshot({ initialized: false, status: 'CANCELLED', records: [] }));
    render(<ClassSessionAttendance sessionId="session-1" />);
    expect(await screen.findByText('Cancelled sessions cannot start attendance.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Take Attendance' })).toBeNull();
  });

  it('shows an empty roster and never fabricates student rows', async () => {
    mockApi(createSnapshot({ records: [] }));
    render(<ClassSessionAttendance sessionId="session-1" />);
    expect(await screen.findByText('No eligible students in this session roster.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Student/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Submit Attendance' })).toHaveProperty('disabled', false);
  });

  it('prevents overlapping saves and warns before leaving with unsaved changes', async () => {
    let resolvePatch!: (response: unknown) => void;
    const delayed = new Promise((resolve) => { resolvePatch = resolve; });
    const { requests } = mockApi(createSnapshot({ records: [null] }), { patchDelay: delayed });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    render(<ClassSessionAttendance sessionId="session-1" />);
    const select = await screen.findByRole('combobox', { name: 'Attendance for Maya Patel' });
    await user.selectOptions(select, 'EXCUSED');
    const save = screen.getByRole('button', { name: /Save Draft/ });
    await user.click(save);
    await user.click(save);
    expect(requests.filter((request) => request.init?.method === 'PATCH')).toHaveLength(1);
    await user.click(screen.getByRole('link', { name: /Back to Class Sessions/ }));
    expect(confirm).toHaveBeenCalled();
    resolvePatch(ok(createSnapshot({ records: ['EXCUSED'] })));
    await waitFor(() => expect(screen.queryByText(/unsaved change/)).toBeNull());
  });

  it('renders HTTP 409 conflicts clearly and supports retrying an unavailable session', async () => {
    const { fetchMock } = mockApi(createSnapshot());
    fetchMock.mockImplementationOnce(async () => fail('This attendance sheet has changed.'));
    render(<ClassSessionAttendance sessionId="missing-session" />);
    expect(await screen.findByText('This attendance sheet has changed.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
