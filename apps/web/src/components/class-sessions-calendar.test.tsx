// @vitest-environment jsdom
import { selectEntity } from '../test-utils/select-entity';
import { mockScheduleClassGeometry } from './schedule-class-test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClassSessionsCalendar } from './class-sessions-calendar';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigate }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

beforeEach(mockScheduleClassGeometry);

afterEach(() => {
  cleanup();
  navigate.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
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
function mockCalendar(options: { calendar?: typeof diagnosticFixture | { timeZone: string; entries: never[]; skippedOccurrences: never[]; pauseSuppressedOccurrences: never[]; unresolvedOccurrences: never[]; diagnostics: never[] }; calendarError?: boolean; createError?: boolean; creationGate?: Promise<void>; materialize?: () => unknown | Promise<unknown> } = {}) {
  const requests: string[] = [];
  const calls: { url: string; init?: RequestInit }[] = [];
  let created: typeof persisted | undefined;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(url); calls.push({ url, init });
    if (url.endsWith('/materialize') && init?.method === 'POST') return options.materialize ? options.materialize() : ok({ session: persisted, created: false });
    if (url.endsWith('/class-sessions') && init?.method === 'POST') {
      if (options.creationGate) await options.creationGate;
      if (options.createError) return { ok: false, status: 400, json: async () => ({ error: { message: 'This instructor already has a session at that time.' } }) };
      const body = JSON.parse(String(init.body));
      created = { ...persisted, id: 'created-session', sessionDate: body.sessionDate, startTime: body.startTime, endTime: body.endTime, instructorId: body.instructorId };
      return ok(created);
    }
    if (url.endsWith('/instructor-assignments')) return ok({ assignments: [{ effectiveFrom: '2020-01-01', effectiveTo: null, instructor: group.instructor }] });
    if (url.includes('/class-groups/lookup')) return { ok: true, json: async () => ({ data: [group], pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } }) };
    if (url.includes('/instructors/lookup')) return { ok: true, json: async () => ({ data: instructors, pagination: { page: 1, pageSize: 25, totalRecords: instructors.length, totalPages: 1 } }) };
    if (url.endsWith('/class-groups?status=ALL')) return ok([group]);
    if (url.endsWith('/instructors?status=ALL')) return ok(instructors);
    if (url.endsWith('/organization')) return ok({ id: 'org-1', name: 'Demo Dance Academy', timezone: timeZone });
    if (url.includes('/class-sessions/calendar?')) {
      if (options.calendarError) return { ok: false, json: async () => ({ error: { message: 'Calendar service unavailable.' } }) };
      const result = options.calendar ?? diagnosticFixture;
      return ok({ ...result, entries: created ? [...result.entries, created] : result.entries });
    }
    if (url.endsWith('/class-sessions/session-1')) return ok(persisted);
    return ok({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return { requests, fetchMock, calls };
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

    await user.click(screen.getByRole('combobox',{name:'Filter by class group'}));
    await screen.findByRole('option', { name: group.name });
    await selectEntity(user, screen.getByRole('combobox', { name: 'Filter by class group' }), group.id);
    await user.click(screen.getByRole('combobox',{name:'Instructor filter'}));
    await screen.findByRole('option', { name: 'Asha Rao' });
    await selectEntity(user, screen.getByRole('combobox', { name: 'Instructor filter' }), 'effective-instructor');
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

const emptyCalendar = () => ({ timeZone, entries: [], skippedOccurrences: [], pauseSuppressedOccurrences: [], unresolvedOccurrences: [], diagnostics: [] });
const fixedClock = (instant = '2026-11-02T03:30:00.000Z') => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(instant)); };
async function chooseGroup(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByRole('combobox', { name: 'Class Group' }));
  await user.click(await within(await screen.findByRole('listbox', { name: 'Class Group suggestions' })).findByRole('option', { name: group.name }));
  await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Instructor' })).toHaveProperty('value', 'Mirror Instructor'));
}

describe('Calendar click-to-create', () => {
  it('opens the existing modal from an empty date, preserves defaults, lets the date change and cancels without writes', async () => {
    fixedClock(); const api = mockCalendar({ calendar: emptyCalendar() }); const user = userEvent.setup();
    render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: 'Create session on November 1, 2026' }));
    expect(screen.getByRole('heading', { name: 'Schedule Class' })).toBeTruthy();
    expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-01');
    expect(screen.getByLabelText('Start Time hour')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('End Time hour')).toHaveProperty('value', '6');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-02' } });
    expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-02');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull(); expect(api.calls.every((c) => !c.init?.method)).toBe(true);
  });

  it('prefills an empty hour in organization-local time with the existing one-hour duration', async () => {
    fixedClock(); mockCalendar({ calendar: emptyCalendar() }); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: 'Create session on November 1, 2026 at 8:00 AM (America/Los_Angeles)' }));
    expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-01');
    expect(screen.getByLabelText('Start Time hour')).toHaveProperty('value', '8');
    expect(screen.getByLabelText('End Time hour')).toHaveProperty('value', '9');
  });

  it('saves through the existing endpoint exactly once and refreshes persisted calendar entries', async () => {
    fixedClock(); let release!: () => void; const gate = new Promise<void>((resolve) => { release = resolve; });
    const api = mockCalendar({ calendar: emptyCalendar(), creationGate: gate }); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: 'Create session on November 1, 2026 at 8:00 AM (America/Los_Angeles)' }));
    await chooseGroup(user);
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-31' } });
    const readsBefore = api.requests.filter((url) => url.includes('/calendar?')).length;
    const form = within(screen.getByRole('dialog')).getByRole('button', { name: 'Schedule Class' }).closest('form')!;
    fireEvent.submit(form); fireEvent.submit(form);
    const creates = () => api.calls.filter((c) => c.url.endsWith('/class-sessions') && c.init?.method === 'POST');
    expect(creates()).toHaveLength(1);
    expect(JSON.parse(String(creates()[0].init?.body))).toEqual({ acceptMakeUpBookings:false,sessionDate: '2026-10-31', startTime: '08:00', endTime: '09:00', instructorId: group.instructorId, classGroupId: group.id });
    await act(async () => release());
    expect(await screen.findByText('Class scheduled successfully.')).toBeTruthy();
    expect(api.requests.filter((url) => url.includes('/calendar?')).length).toBeGreaterThan(readsBefore);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByRole('button', { name: /Bharatanatyam Beginners.*8:00 AM–9:00 AM/ })).toBeTruthy();
  });

  it('keeps API validation errors and selected date/time visible', async () => {
    fixedClock(); mockCalendar({ calendar: emptyCalendar(), createError: true }); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: 'Create session on November 1, 2026 at 8:00 AM (America/Los_Angeles)' }));
    await chooseGroup(user); await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Schedule Class' }));
    expect((await screen.findAllByText('This instructor already has a session at that time.')).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-01'); expect(screen.getByLabelText('Start Time hour')).toHaveProperty('value', '8');
    expect(screen.queryByText('Class scheduled successfully.')).toBeNull();
  });

  it('preserves toolbar creation and derives today from the organization timezone', async () => {
    fixedClock(); mockCalendar({ calendar: emptyCalendar() }); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    await screen.findByRole('button', { name: 'Create session on November 1, 2026' });
    await user.click(screen.getByRole('button', { name: 'Schedule Class' }));
    expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-01');
    expect(screen.getByLabelText('Start Time hour')).toHaveProperty('value', '5');
  });

  it.each([
    ['2026-03-08T13:00:00Z', 'March 8, 2026', '2026-03-08'],
    ['2026-11-02T03:30:00Z', 'November 1, 2026', '2026-11-01'],
    ['2026-12-01T03:00:00Z', 'November 30, 2026', '2026-11-30'],
    ['2027-01-01T20:00:00Z', 'January 1, 2027', '2027-01-01']
  ])('preserves local dates across DST and month/year boundaries (%s)', async (instant, label, expected) => {
    fixedClock(instant); mockCalendar({ calendar: emptyCalendar() }); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    await user.click(await screen.findByRole('button', { name: `Create session on ${label}` }));
    expect(screen.getByLabelText('Date')).toHaveProperty('value', expected);
  });

  it('supports Enter/Space activation and focuses the existing creation form', async () => {
    fixedClock(); mockCalendar({ calendar: emptyCalendar() }); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    const date = await screen.findByRole('button', { name: 'Create session on November 1, 2026' }); date.focus();
    await user.keyboard('{Enter}'); expect(screen.getByRole('heading', { name: 'Schedule Class' })).toBeTruthy();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    const slot = screen.getByRole('button', { name: 'Create session on November 1, 2026 at 8:00 AM (America/Los_Angeles)' }); slot.focus();
    await user.keyboard(' '); expect(screen.getByLabelText('Start Time hour')).toHaveProperty('value', '8');
  });

  it('keeps persisted event content clicks in details and never opens creation or writes', async () => {
    const api = mockCalendar(); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    const card = await screen.findByRole('button', { name: /Bharatanatyam Beginners.*9:00 AM–10:00 AM.*Meera Shah/ });
    await user.click(within(card).getByText(group.name));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Attendance' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Schedule Class' })).toBeNull(); expect(api.calls.every((c) => !c.init?.method)).toBe(true);
  });

  it('keeps projected event content clicks read-only and does not materialize them', async () => {
    const api = mockCalendar(); const user = userEvent.setup(); render(<ClassSessionsCalendar />);
    const card = await screen.findByRole('button', { name: /Bharatanatyam Beginners.*5:00 PM–6:00 PM.*Asha Rao/ });
    await user.click(within(card).getByText(group.name));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Recurring timetable entry' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Schedule Class' })).toBeNull(); expect(api.calls.every((c) => !c.init?.method)).toBe(true);
  });

  it('offers no slot target where an event occupies the hour', async () => {
    mockCalendar(); render(<ClassSessionsCalendar />);
    await screen.findByRole('button', { name: /Bharatanatyam Beginners.*9:00 AM–10:00 AM.*Meera Shah/ });
    const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${localToday}T12:00:00Z`));
    expect(screen.queryByRole('button', { name: `Create session on ${label} at 9:00 AM (${timeZone})` })).toBeNull();
  });
});

describe('Calendar same-day slot boundaries', () => {
  it('does not offer a slot that would move the default end time into the next day', async () => {
    mockCalendar({ calendar: { ...diagnosticFixture, entries: [{ ...persisted, startTime: '22:30', endTime: '23:30' }] } });
    render(<ClassSessionsCalendar />);
    await screen.findByRole('button', { name: /Bharatanatyam Beginners.*10:30 PM–11:30 PM/ });
    expect(screen.queryAllByRole('button', { name: /Create session on .* at 11:00 PM/ })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /Create session on .* at 10:00 PM/ })).toHaveLength(6);
  });
});

async function attendanceConfirmation() {
  const user = userEvent.setup(); render(<ClassSessionsCalendar />);
  await user.click(await screen.findByRole('button', { name: /Bharatanatyam Beginners.*5:00 PM–6:00 PM.*Asha Rao/ }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take Attendance' }));
  return user;
}

describe('Projected recurring attendance materialization', () => {
  it.each([true, false])('requires confirmation, passes only identity expectations, and navigates for created=%s', async (created) => {
    const api = mockCalendar({ materialize: () => ok({ session: persisted, created }) });
    const user = await attendanceConfirmation();
    expect(screen.getByRole('heading', { name: 'Save this occurrence for attendance?' })).toBeTruthy();
    expect(api.calls.filter((c) => c.init?.method === 'POST')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Confirm and open attendance' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/class-sessions/session-1/attendance'));
    const calls = api.calls.filter((c) => c.init?.method === 'POST'); expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:4000/api/v1/class-groups/group-1/schedules/schedule-1/materialize');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ sourceOccurrenceDate: localToday, expectedScheduleVersionId: projected.scheduleVersionId, expectedTimezoneVersionId: projected.timezoneVersionId, expectedInstructorAssignmentId: projected.instructorAssignmentId });
    expect(api.calls.some((c) => c.url.endsWith('/attendance/initialize'))).toBe(false);
  });

  it('blocks repeated confirmation while materialization is pending', async () => {
    let resolve!: (value: unknown) => void; const pending = new Promise((done) => { resolve = done; });
    const api = mockCalendar({ materialize: () => pending }); await attendanceConfirmation();
    const button = screen.getByRole('button', { name: 'Confirm and open attendance' }); fireEvent.click(button); fireEvent.click(button);
    expect(api.calls.filter((c) => c.url.endsWith('/materialize'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Opening attendance…' })).toHaveProperty('disabled', true);
    await act(async () => resolve(ok({ session: persisted, created: true })));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('allows a safe same-identity retry after a lost response', async () => {
    let attempts = 0; const api = mockCalendar({ materialize: () => ++attempts === 1 ? Promise.reject(new Error('Connection lost; retry safely.')) : ok({ session: persisted, created: false }) });
    const user = await attendanceConfirmation(); await user.click(screen.getByRole('button', { name: 'Confirm and open attendance' }));
    expect((await screen.findAllByText('Connection lost; retry safely.')).length).toBeGreaterThan(0); expect(navigate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm and open attendance' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    const calls = api.calls.filter((c) => c.url.endsWith('/materialize')); expect(calls).toHaveLength(2); expect(calls[0].init?.body).toBe(calls[1].init?.body);
  });

  it('requires a calendar refresh and new confirmation after a stale/paused conflict', async () => {
    const api = mockCalendar({ materialize: () => ({ ok: false, status: 409, json: async () => ({ error: { message: 'This recurring date is paused. Refresh the calendar.', reasonCode: 'PAUSED' } }) }) });
    const user = await attendanceConfirmation(); await user.click(screen.getByRole('button', { name: 'Confirm and open attendance' }));
    expect((await screen.findAllByText('This recurring date is paused. Refresh the calendar.')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Confirm and open attendance' })).toBeNull(); expect(navigate).not.toHaveBeenCalled();
    const reads = api.requests.filter((url) => url.includes('/calendar?')).length;
    await user.click(screen.getByRole('button', { name: 'Refresh calendar' }));
    await waitFor(() => expect(api.requests.filter((url) => url.includes('/calendar?')).length).toBeGreaterThan(reads));
    expect(api.calls.filter((c) => c.url.endsWith('/materialize'))).toHaveLength(1);
  });

  it.each([false, true])('opens cancelled source details without recreating or navigating (replacement=%s)', async (replacement) => {
    mockCalendar({ materialize: () => ok({ session: { ...persisted, status: 'CANCELLED', rescheduledTo: replacement ? { id: 'replacement-session', sessionDate: localToday } : null }, created: false }) });
    const user = await attendanceConfirmation(); await user.click(screen.getByRole('button', { name: 'Confirm and open attendance' }));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Attendance' })).toBeTruthy());
    expect(navigate).not.toHaveBeenCalled();
    if (replacement) expect(screen.getByRole('link', { name: 'View replacement attendance' }).getAttribute('href')).toBe('/class-sessions/replacement-session/attendance');
    else expect(screen.getByText(/It was not recreated/)).toBeTruthy();
  });

  it('aborts an abandoned request and ignores its late result', async () => {
    let resolve!: (value: unknown) => void; const pending = new Promise((done) => { resolve = done; });
    const api = mockCalendar({ materialize: () => pending }); await attendanceConfirmation();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and open attendance' })); cleanup();
    expect(api.calls.find((c) => c.url.endsWith('/materialize'))?.init?.signal?.aborted).toBe(true);
    await act(async () => resolve(ok({ session: persisted, created: true }))); expect(navigate).not.toHaveBeenCalled();
  });
});

describe('Calendar session deep links', () => {
  it('opens the existing persisted-details dialog and the matching week without a write', async () => {
    const id = 'd5e72883-3a4a-486b-95eb-43da95a66fb0';
    window.history.replaceState({}, '', `/class-sessions?sessionId=${id}`);
    const api = mockCalendar(); const original = api.fetchMock.getMockImplementation()!;
    api.fetchMock.mockImplementation(async (input, init) => String(input).endsWith(`/class-sessions/${id}`) ? ok({ ...persisted, id, sessionDate: '2030-01-07' }) : original(input, init));
    try {
      render(<ClassSessionsCalendar />);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('link', { name: 'Attendance' }).getAttribute('href')).toBe(`/class-sessions/${id}/attendance`);
      await waitFor(() => expect(api.requests.some((url) => url.includes('fromDate=2030-01-07'))).toBe(true));
      expect(api.calls.some((call) => call.init?.method && call.init.method !== 'GET')).toBe(false);
    } finally { cleanup(); window.history.replaceState({}, '', '/class-sessions'); }
  });
});

describe('Calendar absence entry points',()=>{
 it('passes the exact resolver references for a projection without materialization',async()=>{
  const api=mockCalendar();render(<ClassSessionsCalendar/>);
  await waitFor(()=>expect(document.querySelector('.calendar-session-card.status-projected')).toBeTruthy());
  fireEvent.click(document.querySelector('.calendar-session-card.status-projected')!);
  const href=screen.getByRole('link',{name:'Record absence'}).getAttribute('href')!;
  const params=new URL(href,'http://localhost').searchParams;
  expect(params.get('scheduleId')).toBe(projected.scheduleId);expect(params.get('expectedScheduleVersionId')).toBe(projected.scheduleVersionId);expect(params.get('expectedTimezoneVersionId')).toBe(projected.timezoneVersionId);expect(params.get('expectedInstructorAssignmentId')).toBe(projected.instructorAssignmentId);
  expect(api.calls.some(call=>call.init?.method==='POST')).toBe(false);
 });
 it('links persisted session details to the absence form',async()=>{
  mockCalendar();render(<ClassSessionsCalendar/>);
  await waitFor(()=>expect(document.querySelector('.calendar-session-card.status-scheduled')).toBeTruthy());fireEvent.click(document.querySelector('.calendar-session-card.status-scheduled')!);
  expect(new URL((await screen.findByRole('link',{name:'Record absence'})).getAttribute('href')!,'http://localhost').searchParams.get('sessionId')).toBe(persisted.id);
 });
});

it('contains bulk generation without changing one-time creation or calendar projections', async () => {
  const { calls } = mockCalendar();
  render(<ClassSessionsCalendar />);
  await screen.findByText('About bulk session generation');
  expect(screen.queryByRole('button', { name: /generate sessions/i })).toBeNull();
  await userEvent.click(screen.getByText('About bulk session generation'));
  expect(screen.getByText(/Bulk session generation is temporarily unavailable/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Schedule Class' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(calls.some(call => call.url.endsWith('/generate'))).toBe(false);
});

it.each(['Edit','Reschedule'] as const)('preserves %s instructor payloads and blocks edited free text',async mode=>{
 const {calls}=mockCalendar(),user=userEvent.setup();render(<ClassSessionsCalendar/>);
 await user.click(await screen.findByRole('button',{name:/Bharatanatyam Beginners.*9:00 AM–10:00 AM.*Meera Shah/}));
 await user.click(within(screen.getByRole('dialog')).getByRole('button',{name:mode}));
 const dialog=screen.getByRole('dialog'),field=within(dialog).getByRole('combobox',{name:'Instructor'});
 expect(field).toHaveProperty('value','Meera Shah');
 await user.type(field,'unselected');expect((field as HTMLInputElement).checkValidity()).toBe(false);
 await user.click(within(dialog).getByRole('button',{name:mode==='Edit'?'Save session':'Create replacement'}));
 expect(calls.filter(c=>['POST','PATCH'].includes(c.init?.method??''))).toHaveLength(0);
 await user.clear(field);await selectEntity(user,field,'effective-instructor');
 await user.click(within(dialog).getByRole('button',{name:mode==='Edit'?'Save session':'Create replacement'}));
 const method=mode==='Edit'?'PATCH':'POST';await waitFor(()=>expect(calls.some(c=>c.init?.method===method)).toBe(true));
 expect(JSON.parse(String(calls.find(c=>c.init?.method===method)!.init?.body))).toEqual({sessionDate:persisted.sessionDate,startTime:persisted.startTime,endTime:persisted.endTime,instructorId:'effective-instructor'});
});
