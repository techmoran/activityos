// @vitest-environment jsdom
import { selectEntity } from '../test-utils/select-entity';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttendanceMatrixPage } from './attendance-matrix';
import { matrixPeriodRange, parseMatrixQuery } from '@/lib/attendance-matrix-query';
import type { AttendanceMatrix } from '@/lib/attendance-matrix-api';
vi.mock('next/link', () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a> }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
function matrix(): AttendanceMatrix {
  const states = ['PRESENT','ABSENT','LATE','EXCUSED','UNMARKED','NOT_ENROLLED','NEEDS_REVIEW'] as const;
  return { organization: { id: 'org', name: 'Synthetic', timezone: 'UTC' }, classGroup: { id: 'group', name: 'Dance', status: 'ACTIVE' }, reportingTimezone: 'UTC', asOf: '2024-01-31T00:00:00Z',
    range: { fromDate: '2024-01-01', toDate: '2024-01-31' }, metricPolicy: 'ENDED_SUBMITTED_NONCANCELLED_V1',
    columns: states.map((_, i) => ({ id: `session-${i}`, sessionDate: '2024-01-15', reportingDate: '2024-01-15', startTime: `${10+i}:00`, endTime: `${11+i}:00`, timeZone: 'UTC', startsAt: `2024-01-15T${10+i}:00:00Z`, endsAt: `2024-01-15T${11+i}:00:00Z`, status: 'SCHEDULED', timing: 'ENDED', official: true, officialValid: true, sheet: { id: `sheet-${i}`, status: 'SUBMITTED', revision: 0, submittedAt: '2024-01-16' } })),
    rows: [{ student: { id: 'student', firstName: 'Synthetic', lastName: 'Student', status: 'INACTIVE' },
      cells: states.map((state,i) => ({ sessionId: `session-${i}`, state, needsReview: state === 'NEEDS_REVIEW', eligibleEnrollmentIds: [], participation: 'REGULAR_ENROLLMENT', record: null, makeUp: [] })),
      attendance: { numerator: 2, denominator: 3, percentage: 100*2/3, valid: true } }],
    pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 }, diagnostics: [], summary: { sessions: 7, submittedSessions: 7, officialSessions: 7, students: 1 } };
}
function mockApi(getData: (url: URL) => AttendanceMatrix = () => matrix()) {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/organization')) return new Response(JSON.stringify({ data: { timezone: 'UTC' } }));
    if (url.pathname.endsWith('/lookup')) return new Response(JSON.stringify({ data: [{ id: 'group', name: 'Dance' }], pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } }));
    if (!url.pathname.endsWith('/attendance/reports/matrix')) throw Error(`Unexpected request ${url}`);
    return new Response(JSON.stringify({ data: getData(url) }));
  }); vi.stubGlobal('fetch',fetcher); return fetcher;
}
beforeEach(() => window.history.replaceState({}, '', '/attendance?classGroupId=group&period=custom&fromDate=2024-01-01&toDate=2024-01-31'));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('Class attendance matrix', () => {
  it('requires Class Group selection and only exposes group and period controls by default', async () => {
    window.history.replaceState({}, '', '/attendance'); const fetcher = mockApi(); render(<AttendanceMatrixPage />);
    expect(screen.getByText('Select a Class Group to view attendance.')).toBeTruthy();
    await userEvent.click(screen.getByRole('combobox',{name:'Class Group'}));
    await screen.findByRole('option', { name: 'Dance' });
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('/reports/matrix'))).toBe(false);
    const user = userEvent.setup(); await selectEntity(user, screen.getByRole('combobox', { name: 'Class Group' }), 'group');
    await screen.findByRole('table'); expect(window.location.search).toContain('classGroupId=group');
  });
  it('renders students, all states, multiple same-day columns and a defined percentage', async () => {
    const fetcher = mockApi(); render(<AttendanceMatrixPage />); const table = await screen.findByRole('table');
    expect(within(table).getByRole('rowheader', { name: /Synthetic Student/ })).toBeTruthy();
    for (const state of ['Present','Absent','Late','Excused','Unmarked','Not Enrolled','Needs review']) expect(within(table).getByText(state)).toBeTruthy();
    expect(within(table).getByText('66.7%')).toBeTruthy(); expect(within(table).getByText('2/3')).toBeTruthy();
    expect(within(table).getAllByRole('columnheader')).toHaveLength(9);
    expect(screen.getByRole('region', { name: 'Student attendance matrix' }).tabIndex).toBe(0);
    expect(fetcher.mock.calls.every(([url]) => !String(url).includes('/class-groups?'))).toBe(true);
    expect(screen.getByRole('link', { name: 'Attendance queue' }).getAttribute('href')).toBe('/attendance/operations');
    expect(screen.getByRole('link', { name: 'Reports' }).getAttribute('href')).toBe('/reporting/attendance');
  });
  it('keeps make-up evidence separate and shows N/A, drafts and future submissions', async () => {
    mockApi(() => { const d = matrix(); d.rows[0].attendance = { numerator: 0, denominator: 0, percentage: null, valid: true };
      d.rows[0].cells[0].makeUp = [{ id: 'makeup', bookingId: 'booking', status: 'LATE', active: true }];
      d.summary.officialSessions = 0; d.columns[0].official = false; d.columns[0].timing = 'UPCOMING'; d.columns[1].sheet!.status = 'DRAFT'; return d; });
    render(<AttendanceMatrixPage />); await screen.findByRole('table'); expect(screen.getByText('N/A')).toBeTruthy();
    expect(screen.getByText('Make-up: Late · Excluded from regular rate')).toBeTruthy();
    expect(screen.getByText(/Future submissions are excluded until/)).toBeTruthy(); expect(screen.getByText('Draft', { exact: true })).toBeTruthy();
  });
  it.each(['sessions','roster','submitted'] as const)('explains empty %s distinctly', async mode => {
    mockApi(() => { const d = matrix(); if (mode === 'sessions') { d.columns = []; d.rows = []; }
      if (mode === 'roster') d.rows = [];
      if (mode === 'submitted') { d.summary.submittedSessions = 0; d.summary.officialSessions = 0; } return d; });
    render(<AttendanceMatrixPage />);
    expect(await screen.findByText(mode === 'sessions' ? 'No saved sessions for this class in this period.' : mode === 'roster' ? 'No students were eligible at these session times and no saved participation exists.' : /Sessions exist, but no attendance has been submitted/)).toBeTruthy();
  });
  it('shows historical diagnostics without removing saved marks', async () => {
    mockApi(() => { const d = matrix(); d.diagnostics = [{ code: 'HISTORICAL_ROSTER_REVIEW', message: 'Saved identity mismatch' }]; d.rows[0].cells[0].needsReview = true; return d; });
    render(<AttendanceMatrixPage />); expect(await screen.findByRole('alert')).toHaveProperty('textContent',expect.stringContaining('Saved identity mismatch'));
    expect(within(screen.getByRole('table')).getByText('Present')).toBeTruthy();
  });
  it('changes period and paginates students, resetting pages and preserving unrelated URL state', async () => {
    window.history.replaceState({}, '', window.location.href+'&keep=yes');
    const fetcher = mockApi(url => { const d = matrix(); d.pagination = { page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')), totalRecords: 60, totalPages: 3 }; return d; });
    const user = userEvent.setup(); render(<AttendanceMatrixPage />); await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).includes('page=2'))).toBe(true)); await screen.findByRole('table');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'previousMonth');
    await waitFor(() => expect(window.location.search).toContain('period=previousMonth'));
    expect(window.location.search).toContain('page=1'); expect(window.location.search).toContain('keep=yes');
  });
  it('supports keyboard selection and a focusable scrolling region without marking actions', async () => {
    mockApi(); const user = userEvent.setup(); render(<AttendanceMatrixPage />); await screen.findByRole('table');
    const period = screen.getByRole('combobox', { name: 'Period' }); period.focus(); expect(document.activeElement).toBe(period);
    await user.selectOptions(period, 'month'); await screen.findByRole('table');
    const region = screen.getByRole('region', { name: 'Student attendance matrix' }); region.focus(); expect(document.activeElement).toBe(region);
    expect(screen.queryByRole('button', { name: /Submit attendance|Take Attendance/ })).toBeNull();
  });
  it('shows request failures and retries without presenting stale data', async () => {
    let fail = true; mockApi(() => { if (fail) throw Error('Matrix offline'); return matrix(); });
    const user = userEvent.setup(); render(<AttendanceMatrixPage />); expect(await screen.findByRole('alert')).toHaveProperty('textContent',expect.stringContaining('Matrix offline'));
    expect(screen.queryByRole('table')).toBeNull(); fail = false; await user.click(screen.getByRole('button',{name:'Retry'})); await screen.findByRole('table');
  });
  it('ignores an old response after a group change even when fetch ignores abort', async () => {
    let resolveOld!: (r: Response) => void; const fetcher = mockApi();
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/organization')) return new Response(JSON.stringify({data:{timezone:'UTC'}}));
      if (url.includes('/lookup')) return new Response(JSON.stringify({data:[{id:'group',name:'Dance'},{id:'other',name:'Other'}],pagination:{page:1,pageSize:25,totalRecords:2,totalPages:1}}));
      if (url.includes('classGroupId=group')) return new Promise<Response>(resolve => { resolveOld = resolve; });
      const d = matrix(); d.rows[0].student.lastName = 'New result'; return new Response(JSON.stringify({data:d}));
    });
    render(<AttendanceMatrixPage />); await userEvent.click(screen.getByRole('combobox',{name:'Class Group'}));await screen.findByRole('option',{name:'Other'}); await waitFor(() => expect(resolveOld).toBeTypeOf('function'));
    await userEvent.click(screen.getByRole('option',{name:'Other'}));
    await screen.findByText('Synthetic New result');
    await act(async () => resolveOld(new Response(JSON.stringify({data:matrix()}))));
    expect(screen.queryByText('Synthetic Student')).toBeNull(); expect(screen.getByText('Synthetic New result')).toBeTruthy();
  });
  it('handles popstate, leap months, valid URL state and custom range bounds', async () => {
    expect(matrixPeriodRange('previousMonth','2024-03-15')).toEqual({fromDate:'2024-02-01',toDate:'2024-02-29'});
    expect(matrixPeriodRange('previousMonth','2024-01-15')).toEqual({fromDate:'2023-12-01',toDate:'2023-12-31'});
    expect(matrixPeriodRange('last30','2024-03-01').fromDate).toBe('2024-02-01');
    expect(parseMatrixQuery('?page=-1&pageSize=100')).toMatchObject({page:1,pageSize:25,period:'last30'});
    mockApi(); render(<AttendanceMatrixPage />); await screen.findByRole('table');
    act(() => { window.history.replaceState({},'','/attendance'); window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(screen.getByText('Select a Class Group to view attendance.')).toBeTruthy(); expect(screen.queryByRole('table')).toBeNull();
  });
});
