// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DashboardPage from './page';

vi.mock('@/components/student-modal', () => ({
  StudentModal: ({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) => <div role="dialog" aria-label="Add student"><button onClick={onSaved}>Save student</button><button onClick={onClose}>Close</button></div>
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const summary = {
  organization: { name: 'Demo Dance Academy', timezone: 'America/Los_Angeles' },
  counts: { students: 25, classGroups: 3, instructors: 4 },
  weeklySchedule: { startDate: '2026-11-02', endDate: '2026-11-08', timeZone: 'America/Los_Angeles', count: 11 },
  todayActivity: { localDate: '2026-11-06', timeZone: 'America/Los_Angeles', entries: [{
    id: 'occurrence-1', entryType: 'PROJECTED', sessionId: null, occurrenceId: 'occurrence-1', classGroupId: 'group-1',
    classGroupName: 'Ballet Level 1', sessionDate: '2026-11-06', startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles',
    instructorId: 'instructor-1', instructorName: 'Ava Patel', expectedStudentCount: 8, status: 'PROJECTED'
  }] }
};

const reporting = {fromDate:'2026-10-08',toDate:'2026-11-06',timezone:'America/Los_Angeles',attendance:{rate:0.75,numerator:3,denominator:4},
  pendingAttendance:2,expiringMakeUps:3,openInvitations:1,financial:{groups:[],draftCount:1,overdueCount:2},upcoming:[{id:'upcoming',sessionId:'saved',groupId:'group',group:'Jazz',date:'2026-11-07',sessionDate:'2026-11-07',
    start:'17:00',startsAt:'2026-11-08T01:00:00Z',timezone:'America/Los_Angeles',tutor:'Ava Patel',location:'Studio A'}],upcomingTo:'2026-11-13'};
function mockSummary(data: unknown = summary, ok = true) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/reporting/dashboard')) return {ok: true, json: async () => ({data: reporting})};
    return { ok, json: async () => ok ? { data } : { error: { message: 'Dashboard unavailable' } } };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Provider Overview dashboard', () => {
  it('links Settings to its route and preserves every other sidebar destination', async () => {
    mockSummary();
    render(<DashboardPage />);
    await screen.findAllByText('25');

    const sidebar = within(screen.getByRole('complementary'));
    const settings = sidebar.getByRole('link', { name: 'Settings' });
    expect(settings.getAttribute('href')).toBe('/settings');
    expect(settings.getAttribute('href')).not.toContain('#');
    expect(settings.className).toBe('nav-link ');
    expect(settings.querySelector('svg')).not.toBeNull();
    expect(sidebar.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/', '/students', '/families', '/class-groups', '/instructors', '/class-sessions',
      '/attendance', '/make-ups', '/reporting', '/payments', '/settings', 'mailto:support@activityos.ai'
    ]);
    expect(sidebar.getByRole('link', { name: 'Overview' }).className).toContain('active');
    expect(settings.className).not.toContain('active');
  });

  it('keeps Settings keyboard-focusable and activates its link with Enter', async () => {
    mockSummary();
    const user = userEvent.setup();
    render(<DashboardPage />);
    await screen.findAllByText('25');
    const settings = screen.getByRole('link', { name: 'Settings' });
    // Observe native keyboard activation without navigating jsdom or contacting a server.
    const activate = vi.fn((event: MouseEvent) => event.preventDefault());
    settings.addEventListener('click', activate);
    settings.focus();
    expect(document.activeElement).toBe(settings);
    expect(settings.tabIndex).toBe(0);
    await user.keyboard('{Enter}');
    expect(activate).toHaveBeenCalledTimes(1);
    expect(settings.getAttribute('href')).toBe('/settings');
  });

  it('renders real KPIs with navigation and today activity without a student directory', async () => {
    mockSummary();
    render(<DashboardPage />);

    expect(await screen.findAllByText('25')).toHaveLength(2);
    expect(screen.getByText('11')).toBeTruthy();
    expect(await screen.findByText('75%')).toBeTruthy();
    expect(screen.getByRole('link',{name:/Overdue invoices/}).getAttribute('href')).toBe('/payments?tab=invoices&status=OVERDUE');
    expect(screen.getByRole('link', { name: /Total students/ }).getAttribute('href')).toBe('/students?status=ACTIVE');
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === '/instructors?status=ACTIVE' && link.className.includes('dashboard-kpi-card'))).toBe(true);
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === '/class-groups?status=ACTIVE' && link.className.includes('dashboard-kpi-card'))).toBe(true);
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === '/class-sessions' && link.className.includes('dashboard-kpi-card'))).toBe(true);
    expect(await screen.findByText('Ballet Level 1')).toBeTruthy();
    expect(screen.getByText('Ava Patel · 8 expected students')).toBeTruthy();
    expect(screen.getByText('Recurring projection')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /search students/i })).toBeNull();
    expect(screen.queryByText('Student directory')).toBeNull();
  });

  it('shows upcoming class location, tutor and seasonal time zone without trend panels', async () => {
    mockSummary();
    render(<DashboardPage />);
    const table = await screen.findByRole('table', {name: 'Upcoming classes'});
    const row = within(table).getByRole('row', {name: /Jazz/});
    expect(within(row).getByText('Studio A')).toBeTruthy();
    expect(within(row).getByText('Ava Patel')).toBeTruthy();
    expect(within(row).getByText('PST')).toBeTruthy();
    expect(screen.queryByRole('heading', {name: 'Attendance trends'})).toBeNull();
    expect(screen.queryByRole('heading', {name: 'Enrollment trends'})).toBeNull();
  });

  it('shows an empty state when no classes are scheduled today', async () => {
    mockSummary({ ...summary, todayActivity: { ...summary.todayActivity, entries: [] } });
    render(<DashboardPage />);
    expect(await screen.findByText('There are no classes scheduled today.')).toBeTruthy();
  });

  it('keeps KPI values visible if activity data is unavailable', async () => {
    mockSummary({ ...summary, todayActivity: undefined });
    render(<DashboardPage />);
    expect(await screen.findAllByText('25')).toHaveLength(2);
    await waitFor(() => expect(screen.getAllByText('Today’s activity is temporarily unavailable.').length).toBeGreaterThan(0));
  });

  it('uses the shared StudentModal and links instructor and class actions to existing create workflows', async () => {
    mockSummary();
    const user = userEvent.setup();
    render(<DashboardPage />);
    await screen.findAllByText('25');
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    expect(screen.getByRole('dialog', { name: 'Add student' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Add instructor/ }).getAttribute('href')).toBe('/instructors?action=create');
    expect(screen.getByRole('link', { name: /Schedule a class/ }).getAttribute('href')).toBe('/class-sessions?action=create');
  });

  it('reports dashboard errors and supports retry', async () => {
    const fetchMock = mockSummary(undefined, false);
    const user = userEvent.setup();
    render(<DashboardPage />);
    expect((await screen.findAllByText('Dashboard unavailable')).length).toBeGreaterThanOrEqual(2);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: summary }) });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ballet Level 1')).toBeTruthy();
  });
});
