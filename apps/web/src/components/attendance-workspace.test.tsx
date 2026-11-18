// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttendanceWorkspace } from './attendance-workspace';
import { attendanceDateRange, parseWorkspaceQuery } from '@/lib/attendance-workspace-query';
import type { AttendanceWorkspaceResponse, WorkspaceEntry } from '@/lib/attendance-workspace-api';
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a> }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
const persisted: WorkspaceEntry = { id: 'session:saved', entryType: 'PERSISTED', sessionId: 'saved', classGroup: { id: 'group', name: 'Dance' }, instructor: { id: 'teacher', name: 'Effective Teacher' }, sessionDate: '2030-01-07', startTime: '10:00', endTime: '11:00', timeZone: 'America/Los_Angeles', startsAt: '2030-01-07T18:00:00Z', endsAt: '2030-01-07T19:00:00Z', scheduleStatus: 'SCHEDULED', attendanceState: 'NOT_STARTED', timing: 'UPCOMING', needsAttention: false, markedCount: null, totalCount: null, bucket: 'UPCOMING', action: 'TAKE_ATTENDANCE', materialization: null, replacementSessionId: null, rescheduledFromSessionId: null };
const projection: WorkspaceEntry = { ...persisted, id: 'occurrence:schedule:2030-01-07', sessionId: null, entryType: 'PROJECTED', attendanceState: null, action: 'MATERIALIZE', bucket: 'PROJECTED', materialization: { classGroupId: 'group', scheduleId: 'schedule', sessionDate: '2030-01-07', scheduleVersionId: 'version', timezoneVersionId: 'zone', instructorAssignmentId: 'assignment' } };
function result(entries = [persisted]): AttendanceWorkspaceResponse { return { organization: { id: 'org', name: 'Synthetic Academy', timezone: 'America/Los_Angeles' }, timeZone: 'America/Los_Angeles', range: { fromDate: '2030-01-07', toDate: '2030-01-07' }, asOf: '2030-01-07T17:00:00Z', entries, summary: { scope: 'COMPLETE_FILTERED_DATASET', total: entries.length, needsAttentionCount: 2, draftCount: 3, submittedCount: 4, buckets: {} }, pagination: { page: 1, pageSize: 25, totalRecords: entries.length, totalPages: 1 }, diagnostics: [] }; }
function mockApi(data = result(), materializeStatus = 201) {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/materialize')) return new Response(JSON.stringify(materializeStatus === 201 ? { data: { session: { id: 'materialized', status: 'SCHEDULED' }, created: true } } : { error: { message: 'This date is paused. Refresh before trying again.' } }), { status: materializeStatus });
    if (url.includes('/lookup')) return new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } }));
    return new Response(JSON.stringify({ data }));
  }); vi.stubGlobal('fetch', fetcher); return fetcher;
}
beforeEach(() => { window.history.replaceState({}, '', '/attendance'); Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', ''); } }); Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.removeAttribute('open'); } }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); push.mockClear(); });
describe('Attendance workspace', () => {
  it('loads Today from the API, displays real counts, effective teacher/timezone and routes attendance/session actions without writes', async () => {
    const fetcher = mockApi(); render(<AttendanceWorkspace />);
    await screen.findByText('Effective Teacher'); expect(screen.getByRole('button', { name: '2 Needs attention' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Take Attendance' }).getAttribute('href')).toBe('/class-sessions/saved/attendance');
    expect(screen.getByRole('link', { name: 'View Session' }).getAttribute('href')).toBe('/class-sessions?sessionId=saved');
    expect(screen.getByText('Roster not initialized')).toBeTruthy();
    expect(fetcher.mock.calls[0][0]).not.toContain('fromDate=');
  });
  it('initializes URL filters, preserves unrelated parameters, resets pages and supports presets/custom dates', async () => {
    window.history.replaceState({}, '', '/attendance?page=2&pageSize=10&classGroupId=group&attendanceState=DRAFT&keep=yes'); const fetcher = mockApi(); render(<AttendanceWorkspace />);
    await screen.findByText('Effective Teacher'); await waitFor(() => expect(window.location.search).toContain('page=1'));
    expect(fetcher.mock.calls.find(([url])=>String(url).includes('/attendance/workspace?'))?.[0]).toContain('attendanceState=DRAFT');
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'PROJECTED'); expect(window.location.search).toContain('keep=yes'); expect(window.location.search).toContain('page=1');
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2030-01-01' } }); expect(window.location.search).toContain('fromDate=2030-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Last seven days' })); expect(new URLSearchParams(window.location.search).get('toDate')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Rows per page'), '50'); expect(window.location.search).toContain('pageSize=50');
  });
  it('shows cancelled existing attendance, overdue drafts, reschedule links and initialized empty rosters', async () => {
    mockApi(result([{ ...persisted, attendanceState: 'DRAFT', needsAttention: true, totalCount: 0, markedCount: 0, action: 'CONTINUE', timing: 'ENDED' }, { ...persisted, id: 'cancelled', sessionId: 'cancelled', scheduleStatus: 'CANCELLED', attendanceState: 'SUBMITTED', action: 'VIEW_ATTENDANCE', replacementSessionId: 'replacement' }])); render(<AttendanceWorkspace />);
    await screen.findByRole('link', { name: 'Continue' }); expect(screen.getByText('0 of 0 marked')).toBeTruthy(); expect(screen.getByRole('link', { name: 'View Attendance' })).toBeTruthy(); expect(screen.getByRole('link', { name: 'View replacement' }).getAttribute('href')).toContain('sessionId=replacement');
  });
  it('requires explicit projected confirmation and reuses the Stage 6A request', async () => {
    const fetcher = mockApi(result([projection])); render(<AttendanceWorkspace />); await screen.findByText(/Projected · Not saved/);
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('materialize'))).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Take Attendance' })); await screen.findByRole('heading', { name: 'Save this occurrence for attendance?' });
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and open attendance' })); await waitFor(() => expect(push).toHaveBeenCalledWith('/class-sessions/materialized/attendance'));
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes('materialize'))).toHaveLength(1);
  });
  it('requires refresh and renewed confirmation after stale materialization', async () => {
    const fetcher = mockApi(result([projection]), 409); render(<AttendanceWorkspace />); await screen.findByText(/Projected · Not saved/);
    await userEvent.click(screen.getByRole('button', { name: 'Take Attendance' })); await userEvent.click(screen.getByRole('button', { name: 'Confirm and open attendance' })); await screen.findByText('This date is paused. Refresh before trying again.');
    expect(screen.queryByRole('button', { name: 'Confirm and open attendance' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh workspace' })); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); expect(fetcher.mock.calls.filter(([url]) => String(url).includes('materialize'))).toHaveLength(1);
  });
  it('renders loading/error/retry/empty states and focus refresh', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(new Response(JSON.stringify({ data: result([]) }))); vi.stubGlobal('fetch', fetcher);
    render(<AttendanceWorkspace />); expect(screen.getByText('Loading attendance workspace…')).toBeTruthy(); await screen.findByText('Offline'); await userEvent.click(screen.getByRole('button', { name: 'Retry' })); await screen.findByText('No classes match these dates and filters.');
    const before = fetcher.mock.calls.length; await act(async () => window.dispatchEvent(new Event('focus'))); await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(before));
  });
  it('aborts superseded requests and ignores late results', async () => {
    let release: ((response: Response) => void) | undefined;
    let first = true;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/lookup')) return Promise.resolve(new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } })));
      if (first) { first = false; return new Promise<Response>((resolve) => { release = resolve; }); }
      return Promise.resolve(new Response(JSON.stringify({ data: result([]) })));
    })); render(<AttendanceWorkspace />); await waitFor(() => expect(release).toBeTruthy());
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'PROJECTED'); await screen.findByText('No classes match these dates and filters.');
    await act(async () => release!(new Response(JSON.stringify({ data: result() })))); expect(screen.queryByText('Effective Teacher')).toBeNull();
  });
  it('uses numbered server pages and resets pagination when page size changes', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/lookup')) return new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } }));
      const params = new URL(url).searchParams, page = Number(params.get('page')), size = Number(params.get('pageSize'));
      const response = result(); response.pagination = { page, pageSize: size, totalRecords: 52, totalPages: Math.ceil(52 / size) };
      return new Response(JSON.stringify({ data: response }));
    }); vi.stubGlobal('fetch', fetcher); render(<AttendanceWorkspace />); await screen.findByText('Effective Teacher');
    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(screen.getByText('Showing 26–50 of 52')).toBeTruthy());
    expect(window.location.search).toContain('page=2');
    await userEvent.selectOptions(screen.getByLabelText('Rows per page'), '10');
    await waitFor(() => expect(screen.getByText('Showing 1–10 of 52')).toBeTruthy()); expect(window.location.search).toContain('page=1');
  });
  it('calculates date presets as calendar days, with Monday-start week; preserves valid URL state', () => {
    expect(attendanceDateRange('week', '2030-01-09')).toEqual({ fromDate: '2030-01-07', toDate: '2030-01-13' });
    expect(attendanceDateRange('last7', '2030-03-11')).toEqual({ fromDate: '2030-03-05', toDate: '2030-03-11' });
    expect(parseWorkspaceQuery('?page=3&pageSize=10&attendanceState=SUBMITTED')).toMatchObject({ page: 3, pageSize: 10, attendanceState: 'SUBMITTED' });
    expect(parseWorkspaceQuery('?page=-1&pageSize=200')).toMatchObject({ page: 1, pageSize: 25 });
  });
});
