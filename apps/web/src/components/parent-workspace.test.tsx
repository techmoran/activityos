// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ParentWorkspace } from './parent-workspace';

const fixtures = vi.hoisted(() => ({
  request: vi.fn(),
  getToken: vi.fn(async () => 'fixture-session')
}));
vi.mock('@clerk/nextjs', () => ({ UserButton: () => null, useAuth: () => ({ isLoaded: true, userId: 'fixture-parent', getToken: fixtures.getToken }) }));
vi.mock('@/lib/management-api', () => ({ accountApiRequest: fixtures.request, jsonBody: (value: unknown) => ({ body: JSON.stringify(value) }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); fixtures.request.mockReset(); });

it('remembers an authorized child, scopes requests after switching, and requires a separate authorization for billing', async () => {
  const values = new Map([['activityos.parent-student.fixture-parent', 'child-b']]);
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) });
  fixtures.request.mockImplementation(async (_token, path: string) => {
    if (path === '/family') return [
      { id: 'child-a', firstName: 'First', lastName: 'Student', organization: { id: 'org-a', name: 'First Studio' } },
      { id: 'child-b', firstName: 'Second', lastName: 'Student', organization: { id: 'org-b', name: 'Second Studio' } }
    ];
    if (path.endsWith('/dashboard')) return { sessions: [] };
    if (path.endsWith('/billing')) return null;
    if (path.endsWith('/attendance')) return { summary: { presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0 } };
    if (path.includes('/makeups')) return { availableQuantity: 0, notices: [], bookings: [] };
    throw new Error('Unexpected fixture request');
  });
  render(<ParentWorkspace />);
  const selector = await screen.findByRole('combobox', { name: 'Student' }) as HTMLSelectElement;
  expect(selector.value).toBe('child-b');
  expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
  await waitFor(() => expect(fixtures.request.mock.calls.some(([, path]) => path === '/family/students/child-b/dashboard')).toBe(true));
  fireEvent.change(selector, { target: { value: 'child-a' } });
  await waitFor(() => expect(fixtures.request.mock.calls.some(([, path]) => path === '/family/students/child-a/dashboard')).toBe(true));
  expect(values.get('activityos.parent-student.fixture-parent')).toBe('child-a');
  fireEvent.click(screen.getByRole('button', { name: 'Payments' }));
  expect(await screen.findByText(/Billing access has not been granted/)).toBeTruthy();
  expect(fixtures.request.mock.calls.some(([, path]) => path === '/family/students/child-a/billing')).toBe(true);
});

it('puts both responses in the class row and asks for a reason before submitting an absence', async () => {
  let reported = false;
  const occurrenceKey = 'fixture-class';
  fixtures.request.mockImplementation(async (_token, path: string) => {
    if (path === '/family') return [{ id: 'child', firstName: 'First', lastName: 'Student', organization: { id: 'org', name: 'Studio' } }];
    if (path.endsWith('/dashboard')) return { sessions: [{
      key: occurrenceKey, classGroupName: 'Ballet', instructorName: 'Fixture Teacher', section: null, location: 'Studio A',
      startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-01T19:00:00Z', timeZone: 'UTC', attending: null, absenceReported: reported
    }] };
    if (path.includes('/attendance?')) return {
      range: { fromDate: '2026-11-01', toDate: '2026-11-30' },
      summary: { presentCount: 1, lateCount: 0, absentCount: 0, excusedCount: 0 },
      entries: [{ recordId: 'official', classGroupName: 'Jazz', instructorName: 'Fixture Teacher',
        startsAt: '2026-11-25T18:00:00Z', timeZone: 'UTC', attendanceStatus: 'PRESENT' }],
      pagination: { page: 1, totalPages: 1 }
    };
    if (path.includes('/eligible?')) return { pagination: { page: 1, totalPages: 1 }, sessions: [{
      session: { id: 'replacement', classGroup: { name: 'Replacement Tap' }, instructor: { firstName: 'Fixture', lastName: 'Teacher' },
        startsAt: '2026-12-03T18:00:00Z', timeZone: 'UTC', location: 'Studio A' },
      capacity: { remaining: 2 }
    }] };
    if (path.includes('/makeups')) return { availableQuantity: 1, bookings: [], hasMoreNotices: false, bookingPagination: { page: 1, totalPages: 1 }, notices: [{
      id: 'earlier-absence', classGroupName: 'Tap', startsAt: '2026-11-26T18:00:00Z', timeZone: 'UTC',
      eligibility: 'ELIGIBLE', state: 'ACTIVE', creditId: 'credit', availableQuantity: 1, creditsEnabled: true
    }] };
    if (path.endsWith('/absences')) {
      reported = true;
      return { eligibility: 'ELIGIBLE_PENDING_ATTENDANCE', creditsEnabled: true, availableQuantity: 0 };
    }
    throw new Error('Unexpected fixture request');
  });
  render(<ParentWorkspace />);
  const absent = await screen.findByRole('button', { name: 'Absent' });
  expect(screen.getByText('No response').getAttribute('data-response')).toBe('neutral');
  expect(absent.parentElement).toBe(screen.getByRole('button', { name: 'Attending' }).parentElement);
  expect(screen.queryByRole('button', { name: 'Report absence' })).toBeNull();
  fireEvent.click(absent);
  expect(screen.getByText('No response')).toBeTruthy();
  const reason = screen.getByRole('textbox', { name: 'Reason for absence' });
  expect(fixtures.request.mock.calls.some(([, path]) => path.endsWith('/absences'))).toBe(false);
  fireEvent.change(reason, { target: { value: 'Family appointment' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit absence' }));
  await screen.findByText(/Absence reported\. Notice recorded/);
  await waitFor(() => expect(screen.getAllByText('Absent').some(node => node.getAttribute('data-response') === 'absent')).toBe(true));
  const request = fixtures.request.mock.calls.find(([, path]) => path.endsWith('/absences'));
  expect(JSON.parse(request?.[2].body)).toMatchObject({ occurrenceKey, reason: 'Family appointment' });
  expect(screen.queryByRole('heading', { name: 'Action center' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Official attendance' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Absences and make-ups' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Attendance' }));
  expect(screen.getByRole('heading', { name: 'Action center' })).toBeTruthy();
  await screen.findByText('Jazz');
  expect(screen.queryByRole('button', { name: 'Attending' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Absent' })).toBeNull();
  const close = screen.getByRole('button', { name: 'Close' });
  fireEvent.click(close);
  expect(screen.getByRole('button', { name: 'Show' }).getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect(screen.getByRole('button', { name: 'Close' }).getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Find replacement class' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Select class' }));
  const selected = screen.getByRole('button', { name: 'Selected' });
  expect(selected.getAttribute('aria-pressed')).toBe('true');
  expect(selected.closest('li')?.getAttribute('data-selected')).toBe('true');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-15' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply dates' }));
  await waitFor(() => expect(fixtures.request.mock.calls.some(([, path]) => path.includes('fromDate=2026-11-15'))).toBe(true));
});
