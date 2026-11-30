// @vitest-environment jsdom
import { selectEntity } from '../test-utils/select-entity';
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClassGroupDetails, ClassGroupDirectory } from './class-group-management';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'group-1' }) }));
vi.mock('./management-shell', () => ({ ManagementShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('./enrollment-management', () => ({ EnrollmentManagement: () => <div>Enrollment panel</div> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/class-groups');
});

const schedule = { id: 'schedule-1', dayOfWeek: 2, startTime: '17:00', endTime: '18:00' };
const group = {
  id: 'group-1', name: 'Bharatanatyam Beginners', description: null, capacity: 20, status: 'ACTIVE' as const,
  instructorId: 'instructor-1',
  instructor: { id: 'instructor-1', firstName: 'Asha', lastName: 'Rao', email: null, phone: null, status: 'ACTIVE' as const, classGroups: [] },
  organization: { timezone: 'America/Los_Angeles' }, recurringSchedules: [schedule], archivedSchedules: [],
  activeEnrollmentCount: 0, remainingCapacity: 20, isFull: false
};

function version(overrides: Record<string, unknown> = {}) {
  return {
    id: 'version-1', scheduleId: schedule.id, organizationId: 'org-1', classGroupId: group.id,
    timezoneVersionId: 'timezone-version-1', effectiveFrom: '2020-01-01', effectiveTo: null,
    anchorLocalDate: '2020-01-01', anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED',
    frequency: 'WEEKLY', interval: 1, pattern: 'WEEKLY_DAYS', dayOfMonth: null, ordinal: null, weekday: null, startTime: '17:30', endTime: '18:30',
    ambiguousTimeResolution: 'EARLIER', createdAt: '2020-01-01T00:00:00.000Z', weekdays: [2, 4],
    ...overrides
  };
}

function response(data: unknown, ok = true, error?: unknown) {
  return { ok, json: async () => ok ? { data } : { error } };
}

const pauseFixture = (overrides: Record<string, unknown> = {}) => ({ id: 'pause-1', organizationId: 'org-1', scheduleId: schedule.id, classGroupId: group.id, startsOn: '2026-01-01', endsBefore: null, cancelledAt: null, status: 'ACTIVE', createdAt: '2026-01-01T00:00:00.000Z', ...overrides });
const assignmentFixture = (overrides: Record<string, unknown> = {}) => ({ id: 'assignment-1', organizationId: 'org-1', classGroupId: group.id, instructorId: group.instructorId, effectiveFrom: '2020-01-01', effectiveTo: null, provenance: 'MIGRATION_BASELINE', createdAt: '2020-01-01T00:00:00.000Z', status: 'CURRENT', instructor: group.instructor, ...overrides });

function mockApi(options: { versions?: ReturnType<typeof version>[]; pauses?: ReturnType<typeof pauseFixture>[]; postError?: Record<string, unknown>; scheduleError?: boolean } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  let versionRows = [...(options.versions ?? [version()])];
  const pauseRows = [...(options.pauses ?? [])];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/class-groups/group-1')) return response(group);
    if (url.endsWith('/billing/groups/group-1')) return response({prices: [], rates: [], history: [], enrollments: [], currency: 'USD', today: '2026-11-29', upcoming: '2026-12-01'});
    if (url.endsWith('/organization')) return response({ id: 'org-1', name: 'Demo Dance Academy', timezone: group.organization.timezone });
    if (url.endsWith('/class-groups/group-1/instructor-assignments') && init?.method !== 'POST') return response({ timezone: group.organization.timezone, compatibilityInstructor: group.instructor, assignments: [assignmentFixture()] });
    if (url.endsWith('/class-groups/group-1/instructor-assignments') && init?.method === 'POST') return response({ assignment: assignmentFixture({ id: 'assignment-2', effectiveFrom: JSON.parse(String(init.body)).effectiveFrom, status: 'UPCOMING' }), created: true, compatibilityMirrorUpdated: false });
    if (url.endsWith('/schedules/schedule-1/versions') && init?.method !== 'POST') return response({ versions: versionRows });
    if (url.endsWith('/schedules/schedule-1/pauses') && init?.method !== 'POST') return response({ pauses: pauseRows });
    if (url.includes('/schedules/schedule-1/pauses/') && init?.method === 'POST') return response({ pause: pauseRows[0], resumed: true, cancelled: true });
    if (url.endsWith('/schedules/schedule-1/pauses') && init?.method === 'POST') return response({ pause: pauseFixture({ status: 'ACTIVE' }), created: true });
    if (url.includes('/versions/version-1/occurrences')) return response({ skipped: [] });
    if (url.endsWith('/schedules/schedule-1/versions') && init?.method === 'POST') {
      if (options.postError) return response(null, false, { message: 'Invalid recurring schedule version', fields: options.postError });
      const body = JSON.parse(String(init.body));
      versionRows = versionRows.map((row) => ({ ...row, effectiveTo: body.effectiveFrom }));
      const created = version({ id: 'version-2', effectiveFrom: body.effectiveFrom, anchorLocalDate: body.anchorLocalDate, weekdays: body.weekdays ?? [], frequency: body.frequency ?? 'WEEKLY', pattern: body.pattern ?? 'WEEKLY_DAYS', interval: body.intervalWeeks ?? body.intervalMonths, dayOfMonth: body.dayOfMonth ?? null, ordinal: body.ordinal ?? null, weekday: body.weekday ?? null, startTime: body.startTime, endTime: body.endTime, anchorProvenance: 'PROVIDER_CONFIRMED' });
      versionRows.push(created);
      return response({ version: created });
    }
    if (url.endsWith('/class-groups/group-1/schedules') && init?.method === 'POST') {
      if (options.scheduleError) return response(null, false, { message: 'Initial schedule version could not be saved.' });
      return response(schedule);
    }
    if (url.includes('/instructors/lookup')) return response([{ id: 'instructor-2', firstName: 'Meera', lastName: 'Shah', email: null, phone: null, status: 'ACTIVE', classGroups: [] }]);
    return response({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

function localDate(timezone: string, offsetDays: number) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = new Date(`${dateParts.year}-${dateParts.month}-${dateParts.day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

describe('Class Group schedule version UI', () => {
  it('loads the selected server page and retains unrelated URL state', async () => {
    window.history.replaceState({}, '', '/class-groups?action=create&page=2&pageSize=10&search=Beginners&status=ACTIVE&keep=yes');
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input); calls.push(url);
      if (url.includes('/class-groups?')) return { ok: true, json: async () => ({ data: [group], pagination: { page: 2, pageSize: 10, totalRecords: 11, totalPages: 2 } }) };
      return { ok: true, json: async () => ({ data: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } }) };
    }));
    render(<ClassGroupDirectory />);
    expect(await screen.findByText(group.name)).toBeTruthy();
    expect(screen.getByText('Showing 11–11 of 11')).toBeTruthy();
    await waitFor(() => expect(calls.some((url) => url.includes('page=2') && url.includes('pageSize=10') && url.includes('search=Beginners'))).toBe(true));
    expect(new URL(window.location.href).searchParams.get('action')).toBe('create');
    expect(new URL(window.location.href).searchParams.get('keep')).toBe('yes');
  });

  it('organizes the detail page into an overview and collapsible management sections', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);

    expect(await screen.findByRole('heading', { name: group.name })).toBeTruthy();
    expect(screen.getByText('Demo Dance Academy')).toBeTruthy();
    expect(screen.getByText('Active students')).toBeTruthy();
    expect(screen.getByText('Weekly sessions')).toBeTruthy();
    expect((document.querySelector('.workspace-students') as HTMLDetailsElement).open).toBe(true);
    expect((document.querySelector('.workspace-schedules') as HTMLDetailsElement).open).toBe(true);
    expect((document.querySelector('.workspace-instructor') as HTMLDetailsElement).open).toBe(false);
    expect((document.querySelector('.workspace-sessions') as HTMLDetailsElement).open).toBe(false);

    await user.click(screen.getByText('Students'));
    expect((document.querySelector('.workspace-students') as HTMLDetailsElement).open).toBe(false);
    await user.click(screen.getByText('Instructor assignments'));
    expect((document.querySelector('.workspace-instructor') as HTMLDetailsElement).open).toBe(true);
    expect(screen.getByRole('button', { name: 'Schedule instructor change' })).toBeTruthy();
    await user.click(screen.getByText('Sessions and history'));
    expect(screen.getByRole('link', { name: 'Open Provider Calendar' }).getAttribute('href')).toBe('/class-sessions');
  });

  it('loads and displays the current effective version and prepopulates edit values', async () => {
    mockApi({ versions: [version({ anchorProvenance: 'MIGRATION_INFERRED', provenance: 'MIGRATION_BASELINE' })] });
    const user = userEvent.setup();
    render(<ClassGroupDetails />);

    expect(await screen.findByText('Every week · Tuesday, Thursday 5:30 PM–6:30 PM')).toBeTruthy();
    expect(screen.getAllByText('Effective from 2020-01-01', { exact: false }).length).toBeGreaterThanOrEqual(2);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByText('Current effective version')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Tuesday' })).toHaveProperty('checked', true);
    expect(screen.getByRole('checkbox', { name: 'Thursday' })).toHaveProperty('checked', true);
    expect(screen.getByLabelText('Start time')).toHaveProperty('value', '17:30');
    expect(screen.getByLabelText('End time')).toHaveProperty('value', '18:30');
    expect(screen.getByRole('checkbox', { name: 'Confirm recurrence anchor' })).toBeTruthy();
    expect(screen.getByText(/Calendar projection and session generation do not use this version yet/)).toBeTruthy();
  });

  it('creates a future-dated version, refreshes the displayed schedule, and never calls legacy PATCH', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const effectiveDate = localDate(group.organization.timezone, 7);
    fireEvent.change(screen.getByLabelText('Effective from'), { target: { value: effectiveDate } });
    await user.click(screen.getByRole('checkbox', { name: 'Tuesday' }));
    await user.click(screen.getByRole('checkbox', { name: 'Saturday' }));
    fireEvent.change(screen.getByLabelText('Repeat every weeks'), { target: { value: '2' } });
    await user.click(screen.getByRole('button', { name: 'Save new version' }));

    expect(await screen.findByText('Schedule version saved')).toBeTruthy();
    const post = calls.find((call) => call.url.endsWith('/schedules/schedule-1/versions') && call.init?.method === 'POST');
    expect(post).toBeTruthy();
    expect(JSON.parse(String(post?.init?.body))).toMatchObject({
      effectiveFrom: effectiveDate, anchorLocalDate: '2020-01-01', confirmAnchor: true,
      weekdays: [4, 6], intervalWeeks: 2, startTime: '17:30', endTime: '18:30'
    });
    expect(calls.some((call) => call.init?.method === 'PATCH' && call.url.includes('/schedules/'))).toBe(false);
    await waitFor(() => expect(calls.filter((call) => call.url.endsWith('/class-groups/group-1')).length).toBeGreaterThan(1), { timeout: 1800 });
    await waitFor(() => expect(calls.filter((call) => call.url.endsWith('/schedules/schedule-1/versions') && !call.init?.method).length).toBeGreaterThan(1), { timeout: 1800 });
    await waitFor(() => expect(within(document.getElementById('recurring-schedules')!).getByRole('article').textContent).toContain(`Next: Every 2 weeks · Thursday, Saturday 5:30 PM–6:30 PM · Effective from ${effectiveDate}`));
    expect(await screen.findByText(/still use the existing timetable/)).toBeTruthy();
  });

  it('loads and saves a monthly last-weekday rule with its interval', async () => {
    const monthly = version({ frequency: 'MONTHLY', interval: 2, pattern: 'MONTHLY_LAST_WEEKDAY', weekdayMask: null, dayOfMonth: null, ordinal: null, weekday: 5, weekdays: [] });
    const { calls } = mockApi({ versions: [monthly] });
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    expect(await screen.findByText('Every 2 months · last Friday · 5:30 PM–6:30 PM')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const effectiveDate = localDate(group.organization.timezone, 9);
    fireEvent.change(screen.getByLabelText('Effective from'), { target: { value: effectiveDate } });
    expect(screen.getByLabelText('Recurrence frequency')).toHaveProperty('value', 'MONTHLY');
    await user.click(screen.getByRole('button', { name: 'Save new version' }));
    await waitFor(() => expect(calls.some((call) => call.init?.method === 'POST')).toBe(true));
    const post = calls.find((call) => call.url.endsWith('/schedules/schedule-1/versions') && call.init?.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toMatchObject({
      frequency: 'MONTHLY', pattern: 'MONTHLY_LAST_WEEKDAY', intervalMonths: 2, weekday: 5,
      effectiveFrom: effectiveDate, anchorLocalDate: monthly.anchorLocalDate
    });
    expect(calls.some((call) => call.init?.method === 'PATCH' && call.url.includes('/schedules/'))).toBe(false);
  });

  it('creates a monthly last-day rule without sending a legacy weekday as recurrence data', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Add schedule' }));
    await user.selectOptions(screen.getByLabelText('Recurrence frequency'), 'MONTHLY');
    await user.selectOptions(screen.getByLabelText('Monthly pattern'), 'MONTHLY_LAST_DAY');
    fireEvent.change(screen.getByLabelText('Repeat every months'), { target: { value: '3' } });
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add schedule' }));
    const post = calls.find((call) => call.url.endsWith('/class-groups/group-1/schedules') && call.init?.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toMatchObject({
      frequency: 'MONTHLY', pattern: 'MONTHLY_LAST_DAY', intervalMonths: 3,
      ambiguousTimeResolution: 'EARLIER', startTime: '09:00', endTime: '10:00'
    });
    expect(JSON.parse(String(post?.init?.body))).not.toHaveProperty('dayOfWeek');
  });

  it('shows API field validation errors and retains the chosen effective date', async () => {
    mockApi({ postError: { effectiveFrom: 'A version cannot overlap the existing period.' } });
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const effectiveDate = localDate(group.organization.timezone, 8);
    fireEvent.change(screen.getByLabelText('Effective from'), { target: { value: effectiveDate } });
    await user.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText('A version cannot overlap the existing period.')).toBeTruthy();
    expect(screen.getByLabelText('Effective from')).toHaveProperty('value', effectiveDate);
  });

  it('requires explicit confirmation of an inferred legacy anchor before posting', async () => {
    const { calls } = mockApi({ versions: [version({ anchorProvenance: 'MIGRATION_INFERRED', provenance: 'MIGRATION_BASELINE' })] });
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText('Choose when this version becomes effective.')).toBeTruthy();
    expect(calls.some((call) => call.init?.method === 'POST' && call.url.includes('/versions'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Effective from'), { target: { value: localDate(group.organization.timezone, 7) } });
    await user.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText('Confirm the recurrence anchor before creating a version.')).toBeTruthy();
    expect(calls.some((call) => call.init?.method === 'POST' && call.url.includes('/versions'))).toBe(false);
    await user.click(screen.getByRole('checkbox', { name: 'Confirm recurrence anchor' }));
    await user.click(screen.getByRole('button', { name: 'Save new version' }));
    await waitFor(() => expect(calls.some((call) => call.init?.method === 'POST' && call.url.includes('/versions'))).toBe(true));
  });

  it('creates a new schedule through the atomic create endpoint without a duplicate version request', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Add schedule' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add schedule' }));
    expect(await screen.findByText(/The schedule and recurrence rule were saved together/)).toBeTruthy();
    expect(calls.filter((call) => call.url.endsWith('/class-groups/group-1/schedules') && call.init?.method === 'POST')).toHaveLength(1);
    expect(calls.some((call) => call.init?.method === 'POST' && call.url.includes('/versions'))).toBe(false);
  });

  it('does not show schedule creation success when the atomic API call fails', async () => {
    mockApi({ scheduleError: true });
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Add schedule' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add schedule' }));
    expect(await screen.findByText('Initial schedule version could not be saved.')).toBeTruthy();
    expect(screen.queryByText(/The schedule and recurrence rule were saved together/)).toBeNull();
  });

  it('keeps class-group editing available alongside schedule version management', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Edit group' }));
    await user.clear(screen.getByRole('textbox', { name: 'Class group name' }));
    await user.type(screen.getByRole('textbox', { name: 'Class group name' }), 'Renamed Beginners');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.some((call) => call.init?.method === 'PATCH' && call.url.endsWith('/class-groups/group-1'))).toBe(true));
  });

  it('creates an indefinite pause and refreshes the pause data', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('dialog', { name: 'Schedule pause' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pause schedule' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/schedules/schedule-1/pauses') && call.init?.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((call) => call.url.endsWith('/schedules/schedule-1/pauses') && call.init?.method === 'POST')?.init?.body))).toMatchObject({ startsOn: expect.any(String) });
  });

  it('requires an end date later than start before creating a pause', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    const today = localDate(group.organization.timezone, 0);
    fireEvent.change(screen.getByLabelText('Pause starts on'), { target: { value: today } });
    fireEvent.change(screen.getByLabelText('Planned resume date'), { target: { value: today } });
    await user.click(screen.getByRole('button', { name: 'Pause schedule' }));
    expect(await screen.findByText('Resume date must be later than the pause start date.')).toBeTruthy();
    expect(calls.some((call) => call.init?.method === 'POST' && call.url.endsWith('/pauses'))).toBe(false);
  });

  it('resumes an active pause from its management dialog', async () => {
    const { calls } = mockApi({ pauses: [pauseFixture({ startsOn: localDate(group.organization.timezone, -2), status: 'ACTIVE' })] });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Manage pause' }));
    await user.click(screen.getByRole('button', { name: 'Resume today' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/pauses/pause-1/resume') && call.init?.method === 'POST')).toBe(true));
    expect(confirm).toHaveBeenCalled();
  });

  it('cancels a future planned pause', async () => {
    const { calls } = mockApi({ pauses: [pauseFixture({ startsOn: localDate(group.organization.timezone, 5), endsBefore: localDate(group.organization.timezone, 10), status: 'UPCOMING' })] });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    expect(await screen.findByText('Upcoming pause')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel planned pause' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/pauses/pause-1/cancel') && call.init?.method === 'POST')).toBe(true));
  });

  it('displays assignment history and schedules a future primary instructor change', async () => {
    const { calls } = mockApi();
    const user = userEvent.setup();
    render(<ClassGroupDetails />);
    await user.click(await screen.findByText('Instructor assignments'));
    expect(await screen.findByRole('heading', { name: 'Permanent instructor assignment' })).toBeTruthy();
    expect(screen.getByText('Asha Rao · Current')).toBeTruthy();
    await user.click(screen.getByRole('combobox',{name:'New primary instructor'}));
    await screen.findByRole('option', { name: 'Meera Shah' });
    const date = localDate(group.organization.timezone, 7);
    await selectEntity(userEvent.setup(), screen.getByRole('combobox', { name: 'New primary instructor' }), 'instructor-2');
    fireEvent.change(screen.getByLabelText('Assignment effective from'), { target: { value: date } });
    await user.click(screen.getByRole('button', { name: 'Schedule instructor change' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/instructor-assignments') && call.init?.method === 'POST')).toBe(true));
    const post = calls.find((call) => call.url.endsWith('/instructor-assignments') && call.init?.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toEqual({ instructorId: 'instructor-2', effectiveFrom: date });
    expect(await screen.findByText(/Instructor change scheduled for/)).toBeTruthy();
    expect(screen.getByText(/The compatibility instructor changes only when this local date becomes effective/)).toBeTruthy();
  });
});

it('opens the shared Schedule Class dialog with the exact group and cancels without writes', async () => {
  const api = mockApi(); const user = userEvent.setup(); render(<ClassGroupDetails />);
  const launch = await screen.findByRole('button', { name: 'Schedule Class' });
  await user.click(launch);
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Schedule Class' })).toBeTruthy();
  expect(within(dialog).getByRole('combobox', { name: 'Class Group' })).toHaveProperty('value', group.name);
  await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Instructor' })).toHaveProperty('value', 'Asha Rao'));
  expect(within(dialog).getByRole('radio',{name:'Recurring'})).toHaveProperty('disabled',false);
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull(); expect(document.activeElement).toBe(launch);
  expect(api.calls.filter((c) => c.init?.method === 'POST')).toHaveLength(0);
});

it('creates a Class Group using a committed primary instructor ID and rejects edited free text',async()=>{
 const {calls}=mockApi(),user=userEvent.setup();render(<ClassGroupDirectory/>);
 await user.click(screen.getByRole('button',{name:'Add class group'}));const dialog=screen.getByRole('dialog');
 await user.type(within(dialog).getByLabelText('Class group name'),'Synthetic New Group');
 const field=within(dialog).getByRole('combobox',{name:'Primary instructor'});
 await selectEntity(user,field,'instructor-2');await user.type(field,'unselected');
 await user.click(within(dialog).getByRole('button',{name:'Add class group'}));
 expect(calls.filter(c=>c.url.endsWith('/class-groups')&&c.init?.method==='POST')).toHaveLength(0);
 await user.clear(field);await selectEntity(user,field,'instructor-2');await user.click(within(dialog).getByRole('button',{name:'Add class group'}));
 await waitFor(()=>expect(calls.some(c=>c.url.endsWith('/class-groups')&&c.init?.method==='POST')).toBe(true));
 const post=calls.find(c=>c.url.endsWith('/class-groups')&&c.init?.method==='POST')!;
 expect(JSON.parse(String(post.init?.body))).toEqual({name:'Synthetic New Group',description:null,instructorId:'instructor-2',capacity:20});
});
