// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClassSessionsCalendar } from './class-sessions-calendar';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const timeZone = 'America/Los_Angeles';
const localToday = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const group = {
  id: 'group-1', name: 'Bharatanatyam Beginners', description: null, capacity: 20, status: 'ACTIVE' as const,
  instructorId: 'mirror-instructor',
  instructor: { id: 'mirror-instructor', firstName: 'Mirror', lastName: 'Instructor', email: null, phone: null, status: 'ACTIVE' as const, classGroups: [] },
  organization: { timezone: timeZone }, recurringSchedules: [], archivedSchedules: [],
  activeEnrollmentCount: 0, remainingCapacity: 20, isFull: false
};
const instructors = [
  { id: 'effective-instructor', firstName: 'Asha', lastName: 'Rao', email: null, phone: null, status: 'ACTIVE' as const, classGroups: [] },
  { id: 'persisted-instructor', firstName: 'Meera', lastName: 'Shah', email: null, phone: null, status: 'ACTIVE' as const, classGroups: [] }
];

const projected = {
  id: 'projection:schedule-1:date', entryType: 'PROJECTED' as const, scheduleId: 'schedule-1',
  scheduleVersionId: 'schedule-version-1', timezoneVersionId: 'timezone-version-1', timezoneProvenance: 'PROVIDER_CONFIRMED',
  recurrenceProvenance: 'PROVIDER_CREATED', instructorAssignmentId: 'assignment-1', instructorAssignmentProvenance: 'PROVIDER_CREATED',
  classGroupId: group.id, instructorId: 'effective-instructor', sessionDate: localToday, startTime: '17:00', endTime: '18:00',
  timeZone: 'America/New_York', startsAt: '2026-11-03T22:00:00.000Z', endsAt: '2026-11-03T23:00:00.000Z',
  status: 'PROJECTED' as const, dstAmbiguous: false, ambiguousTimeResolution: null,
  classGroup: { id: group.id, name: group.name, status: 'ACTIVE' },
  instructor: { id: 'effective-instructor', firstName: 'Asha', lastName: 'Rao', status: 'ACTIVE' }
};
const persisted = {
  id: 'session-1', entryType: 'PERSISTED' as const, classGroupId: group.id, instructorId: 'persisted-instructor',
  sessionDate: localToday, startTime: '09:00', endTime: '10:00', timeZone, startsAt: '2026-11-03T17:00:00.000Z',
  endsAt: '2026-11-03T18:00:00.000Z', status: 'SCHEDULED' as const, cancellationReason: null,
  classGroup: { id: group.id, name: group.name, status: 'ACTIVE' },
  instructor: { id: 'persisted-instructor', firstName: 'Meera', lastName: 'Shah', status: 'ACTIVE' },
  recurringSchedule: null, rescheduledFrom: null, rescheduledTo: null, history: []
};

const diagnosticFixture = {
  timeZone,
  entries: [projected, persisted],
  skippedOccurrences: [{ scheduleId: 'schedule-dst', classGroupId: group.id, classGroupName: group.name, sessionDate: localToday, startTime: '02:30', endTime: '03:30', reason: 'NONEXISTENT_LOCAL_TIME' }],
  pauseSuppressedOccurrences: [{ scheduleId: 'schedule-pause', classGroupId: group.id, classGroupName: group.name, localDate: localToday, localStartTime: '11:00', localEndTime: '12:00', pauseStartsOn: localToday, pauseEndsBefore: null, timezone: timeZone }],
  unresolvedOccurrences: [
    { scheduleId: 'schedule-assignment', classGroupId: group.id, classGroupName: group.name, localDate: localToday, localStartTime: '13:00', localEndTime: '14:00', reasonCodes: ['NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT', 'NO_EFFECTIVE_TIMEZONE_VERSION'] },
    { scheduleId: 'schedule-overlap', classGroupId: group.id, classGroupName: group.name, localDate: localToday, localStartTime: '15:00', localEndTime: '16:00', reasonCodes: ['OVERLAPPING_OCCURRENCES', 'INVALID_RECURRENCE_CONFIGURATION'] },
    { scheduleId: 'schedule-ambiguous', classGroupId: group.id, classGroupName: group.name, localDate: localToday, localStartTime: '16:00', localEndTime: '17:00', reasonCodes: ['AMBIGUOUS_INSTRUCTOR_ASSIGNMENT', 'AMBIGUOUS_TIMEZONE_VERSION'] }
  ],
  diagnostics: [
    { reasonCode: 'PAUSED', message: 'pause', classGroupId: group.id, scheduleId: 'schedule-pause', occurrenceDate: localToday },
    { reasonCode: 'OVERLAPPING_OCCURRENCES', message: 'overlap', classGroupId: group.id, scheduleId: 'schedule-overlap', occurrenceDate: localToday, relatedOccurrenceKeys: ['other-occurrence'], conflictKind: 'CLASS_GROUP' }
  ]
};

function ok(data: unknown) { return { ok: true, json: async () => ({ data }) }; }
function mockCalendar(options: { calendar?: typeof diagnosticFixture | { timeZone: string; entries: never[]; skippedOccurrences: never[]; pauseSuppressedOccurrences: never[]; unresolvedOccurrences: never[]; diagnostics: never[] }; calendarError?: boolean } = {}) {
  const requests: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('/class-groups/lookup')) return { ok: true, json: async () => ({ data: [group], pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } }) };
    if (url.includes('/instructors/lookup')) return { ok: true, json: async () => ({ data: instructors, pagination: { page: 1, pageSize: 25, totalRecords: instructors.length, totalPages: 1 } }) };
    if (url.endsWith('/class-groups?status=ALL')) return ok([group]);
    if (url.endsWith('/instructors?status=ALL')) return ok(instructors);
    if (url.endsWith('/organization')) return ok({ id: 'org-1', name: 'Demo Dance Academy', timezone: timeZone });
    if (url.includes('/class-sessions/calendar?')) {
      if (options.calendarError) return { ok: false, json: async () => ({ error: { message: 'Calendar service unavailable.' } }) };
      return ok(options.calendar ?? diagnosticFixture);
    }
    if (url.endsWith('/class-sessions/session-1')) return ok(persisted);
    return ok({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return { requests, fetchMock };
}

describe('Provider Class Sessions calendar diagnostics', () => {
  it('shows persisted sessions and resolver projections with effective instructor and timezone details, without projection actions', async () => {
    mockCalendar();
    const user = userEvent.setup();
    render(<ClassSessionsCalendar />);

    const projectionCard = await screen.findByRole('button', { name: /Bharatanatyam Beginners.*5:00 PM–6:00 PM.*Asha Rao/ });
    expect(projectionCard.textContent).toContain('Recurring projection');
    expect(projectionCard.textContent).toContain('America/New_York local time');
    await waitFor(() => expect(document.querySelector('.session-zone-note')?.textContent).toContain('Calendar week uses America/Los_Angeles'));
    await user.click(projectionCard);
    const projectionDialog = screen.getByRole('dialog');
    expect(within(projectionDialog).getByText('Effective instructor')).toBeTruthy();
    expect(within(projectionDialog).getByText('Asha Rao')).toBeTruthy();
    expect(within(projectionDialog).getByText(/America\/New_York · Calendar dates use America\/Los_Angeles/)).toBeTruthy();
    expect(within(projectionDialog).getByText(/2026-11-03T22:00:00.000Z/)).toBeTruthy();
    expect(within(projectionDialog).queryByRole('link', { name: 'Attendance' })).toBeNull();
    expect(within(projectionDialog).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(projectionDialog).queryByRole('button', { name: /Cancel session/ })).toBeNull();
  });

  it('links persisted session details to attendance using the saved session ID', async () => {
    const { requests } = mockCalendar();
    const user = userEvent.setup();
    render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: /Bharatanatyam Beginners.*9:00 AM–10:00 AM.*Meera Shah/ }));
    const dialog = await screen.findByRole('dialog');
    const attendanceLink = within(dialog).getByRole('link', { name: 'Attendance' });
    expect(attendanceLink.getAttribute('href')).toBe('/class-sessions/session-1/attendance');
    expect(requests).toContain('http://localhost:4000/api/v1/class-sessions/session-1');
  });

  it('summarizes pause, assignment, timezone, DST, overlap and recurrence diagnostics by date and group', async () => {
    mockCalendar();
    const user = userEvent.setup();
    render(<ClassSessionsCalendar />);

    const summary = await screen.findByText(/scheduling notes this week/);
    expect(summary).toBeTruthy();
    expect(screen.queryByText(/No instructor assignment applies/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'View details' }));
    const panel = screen.getByRole('region', { name: 'Scheduling diagnostics' });
    expect(within(panel).getByText('This recurring class is paused for this date.')).toBeTruthy();
    expect(within(panel).getByText('No instructor assignment applies on this date.')).toBeTruthy();
    expect(within(panel).getByText('The organization timezone could not be determined for this occurrence.')).toBeTruthy();
    expect(within(panel).getByText(/does not exist during the daylight saving clock change/)).toBeTruthy();
    expect(within(panel).getByText(/overlaps another timetable occurrence/)).toBeTruthy();
    expect(within(panel).getByText('The recurring schedule settings could not be used.')).toBeTruthy();
    expect(within(panel).getByText('More than one instructor assignment applies on this date.')).toBeTruthy();
    expect(within(panel).getByText('More than one organization timezone version matches this occurrence.')).toBeTruthy();
    expect(within(panel).getAllByText(group.name).length).toBeGreaterThan(0);
    expect(panel.querySelector('[data-reason-code="OVERLAPPING_OCCURRENCES"]')).not.toBeNull();
  });

  it('preserves list filters and offers edit/cancel actions only for persisted rows', async () => {
    const { requests } = mockCalendar();
    const user = userEvent.setup();
    render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: 'List' }));
    const projectedRow = screen.getByText('Recurring projection').closest('.session-list-row');
    const persistedRow = screen.getByText('Saved session').closest('.session-list-row');
    expect(projectedRow).not.toBeNull();
    expect(persistedRow).not.toBeNull();
    expect(within(projectedRow as HTMLElement).getByRole('button', { name: 'Schedule details' })).toBeTruthy();
    expect(within(projectedRow as HTMLElement).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(persistedRow as HTMLElement).getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(within(persistedRow as HTMLElement).getByRole('button', { name: 'Cancel' })).toBeTruthy();

    await screen.findByRole('option', { name: group.name });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by class group' }), group.id);
    await screen.findByRole('option', { name: 'Asha Rao' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Instructor filter' }), 'effective-instructor');
    await user.selectOptions(screen.getByLabelText('Status'), 'SCHEDULED');
    await waitFor(() => expect(requests.some((url) => url.includes(`classGroupId=${group.id}`) && url.includes('instructorId=effective-instructor') && url.includes('status=SCHEDULED'))).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Week' }));
    expect(screen.getByRole('button', { name: /Previous week/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Next week/ })).toBeTruthy();
  });

  it('shows helpful empty and API error states', async () => {
    mockCalendar({ calendar: { timeZone, entries: [], skippedOccurrences: [], pauseSuppressedOccurrences: [], unresolvedOccurrences: [], diagnostics: [] } });
    const emptyRender = render(<ClassSessionsCalendar />);
    await screen.findByText(/No scheduling issues this week/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'List' }));
    expect(await screen.findByText('No sessions this week')).toBeTruthy();
    emptyRender.unmount();

    mockCalendar({ calendarError: true });
    render(<ClassSessionsCalendar />);
    expect((await screen.findByRole('alert')).textContent).toContain('Calendar service unavailable.');
  });
});
