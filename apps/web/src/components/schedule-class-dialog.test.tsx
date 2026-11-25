// @vitest-environment jsdom
import { mockScheduleClassGeometry } from './schedule-class-test-utils';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ScheduleClassDialog, oneHourLater, organizationToday } from './schedule-class-dialog';
import type { ClassGroup } from '@/lib/management-api';
const instructor = { id: 'teacher', firstName: 'Assigned', lastName: 'Teacher', status: 'ACTIVE', classGroups: [] };
const future = { ...instructor, id: 'future', firstName: 'Future' };
const group = { id: 'group', name: 'Dance', status: 'ACTIVE', instructorId: 'stale-mirror', instructor: { ...instructor, id: 'stale-mirror' } } as unknown as ClassGroup;
const props = { timeZone: 'America/Los_Angeles', initialDate: '2026-11-16', initialStartTime: '16:00', initialGroup: group, onClose: vi.fn(), onScheduled: vi.fn() };
beforeEach(mockScheduleClassGeometry);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); props.onClose.mockClear(); props.onScheduled.mockClear(); });
function mockApi(reject?: Record<string, unknown>, gate?: Promise<void>) {
 const calls: { url: string; init?: RequestInit }[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  calls.push({ url, init });
  let data: unknown = [];
  if (url.includes('instructor-assignments')) data = { assignments: [{ effectiveFrom: '2020-01-01', effectiveTo: '2027-01-01', instructor }, { effectiveFrom: '2027-01-01', effectiveTo: null, instructor: future }] };
  if (url.includes('class-groups/lookup')) data = [group];
  if (url.includes('instructors/lookup')) data = [instructor, future];
  if (init?.method === 'POST') { await gate; if (reject) return { ok: false, status: 400, json: async () => ({ error: reject }) }; data = { id: 'new', sessionDate: '2026-11-16', classGroupId: group.id }; }
  return { ok: true, json: async () => ({ data, pagination: { page: 1, pageSize: 25, totalRecords: 2, totalPages: 1 } }) };
 })); return calls;
}
const save = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Schedule Class' });
async function ready() { await waitFor(() => expect(screen.getByRole('combobox', { name: 'Instructor' })).toHaveProperty('value', 'Assigned Teacher')); }
describe('Schedule Class', () => {
 it('defaults to one-time, supports recurrence, and uses live 12-hour summary and date-effective assignment instead of mirror', async () => {
  mockApi(); render(<ScheduleClassDialog {...props} />); await ready();
  expect(screen.getByRole('group', { name: 'Schedule type' }).textContent).toContain('One-time');
  expect(screen.getByRole('radio',{name:'One-time'})).toHaveProperty('checked',true);
  expect(screen.getByRole('radio',{name:'Recurring'})).toHaveProperty('disabled',false);
  expect(screen.getByLabelText('Start Time AM/PM')).toHaveProperty('value', 'PM');
  expect(screen.getByRole('region', { name: 'Schedule summary' }).textContent).toContain('4:00 PM – 5:00 PM');
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-01' } });
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Instructor' })).toHaveProperty('value', 'Future Teacher'));
  expect(screen.getByRole('region', { name: 'Schedule summary' }).textContent).toContain('Future Teacher');
 });
 it('requires fields and validates same-day order without a write', async () => {
  const calls = mockApi(); render(<ScheduleClassDialog {...props} initialGroup={undefined} initialStartTime="23:30" />);
  fireEvent.click(save()); expect(screen.getByText('Select a class from the suggestions.')).toBeTruthy(); expect(screen.getByText(/End time must be later/)).toBeTruthy();
  expect(calls.filter((c) => c.init?.method)).toHaveLength(0); expect(oneHourLater('23:30')).toBe('');
 });
 it('submits local wall-clock values once, disables while pending and reports success', async () => {
  let release!: () => void; const gate = new Promise<void>((done) => { release = done; }); const calls = mockApi(undefined, gate);
  render(<ScheduleClassDialog {...props} />); await ready();
  const form = save().closest('form')!; fireEvent.submit(form); fireEvent.submit(form);
  const writes = calls.filter((c) => c.init?.method); expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0].init?.body))).toEqual({ acceptMakeUpBookings:false,classGroupId: group.id, sessionDate: '2026-11-16', startTime: '16:00', endTime: '17:00', instructorId: instructor.id });
  expect(writes[0].url).toBe('http://localhost:4000/api/v1/class-sessions'); expect(screen.getByRole('button', { name: 'Scheduling…' })).toHaveProperty('disabled', true);
  release(); await waitFor(() => expect(props.onScheduled).toHaveBeenCalledOnce());
 });
 it.each([
  ['DST gap', { message: 'This local time does not exist.', fields: { startTime: 'Choose a valid local time.' } }],
  ['DST ambiguity', { message: 'An explicit resolution is required.', fields: { ambiguousTimeResolution: 'Choose EARLIER or LATER.' } }],
  ['conflict', { message: 'Instructor already has a session.' }]
 ])('preserves inputs after %s and exposes server validation', async (_, error) => {
  const calls = mockApi(error); render(<ScheduleClassDialog {...props} />); await ready(); fireEvent.click(save());
  await screen.findByText(error.message); expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-16'); expect(props.onScheduled).not.toHaveBeenCalled();
  if ('fields' in error && 'ambiguousTimeResolution' in error.fields) {
   fireEvent.change(screen.getByLabelText('Repeated local time'), { target: { value: 'LATER' } }); fireEvent.click(save());
   await waitFor(() => expect(calls.filter((c) => c.init?.method)).toHaveLength(2));
   expect(JSON.parse(String(calls.at(-1)?.init?.body)).ambiguousTimeResolution).toBe('LATER');
  }
 });
 it('traps focus, supports Escape/cancel with no writes and restores the launcher', async () => {
  const calls = mockApi(); const user = userEvent.setup();
  function Wrapper() { const [open, setOpen] = React.useState(false); return <><button onClick={() => setOpen(true)}>Launch</button>{open && <ScheduleClassDialog {...props} onClose={() => setOpen(false)} />}</>; }
  render(<Wrapper />); const launch = screen.getByRole('button', { name: 'Launch' }); await user.click(launch); await ready();
  save().focus(); await user.tab(); expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close Schedule Class' }));
  await user.tab({ shift: true }); expect(document.activeElement).toBe(save()); await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull(); expect(document.activeElement).toBe(launch); expect(calls.filter((c) => c.init?.method)).toHaveLength(0);
 });
 it('uses the organization date near a UTC date boundary', () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
  expect(organizationToday('America/Los_Angeles')).toBe('2026-12-31'); vi.useRealTimers();
 });
});

it('does not blindly repeat a creation after a transport failure with an unknown outcome', async () => {
  const calls = mockApi();
  const original = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? Promise.reject(new TypeError('Connection lost')) : original(input, init)));
  render(<ScheduleClassDialog {...props} />); await ready(); fireEvent.click(save());
  await screen.findByText(/this class may already be scheduled/); expect(save()).toHaveProperty('disabled', true);
  expect(props.onScheduled).not.toHaveBeenCalled(); expect(calls.filter((c) => c.init?.method)).toHaveLength(0);
});

it('rejects free class text, clears a preselected ID on editing and submits only an explicitly selected result', async () => {
  const calls = mockApi(); const user = userEvent.setup(); render(<ScheduleClassDialog {...props} />); await ready();
  const field = screen.getByRole('combobox', { name: 'Class Group' }); await user.type(field, ' not a selected record');
  fireEvent.click(save()); expect(screen.getByText('Select a class from the suggestions.')).toBeTruthy(); expect(calls.filter((c) => c.init?.method)).toHaveLength(0);
  await user.clear(field); await user.type(field, 'Dance'); await user.click(await screen.findByRole('option', { name: 'Dance' })); await ready();
  fireEvent.click(save()); await waitFor(() => expect(props.onScheduled).toHaveBeenCalledOnce());
  expect(JSON.parse(String(calls.find((c) => c.init?.method === 'POST')?.init?.body)).classGroupId).toBe('group');
});

it('preserves an explicit instructor across date changes, but clearing it does not silently restore the default', async () => {
  const calls = mockApi(); const user = userEvent.setup(); render(<ScheduleClassDialog {...props} />); await ready();
  const field = screen.getByRole('combobox', { name: 'Instructor' }); await user.click(field); await user.click(await screen.findByRole('option', { name: 'Future Teacher' }));
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-01' } }); expect(field).toHaveProperty('value', 'Future Teacher');
  await user.click(screen.getByRole('button', { name: 'Clear Instructor' })); expect(field).toHaveProperty('value', '');
  fireEvent.click(save()); expect(screen.getByText('Choose an active instructor.')).toBeTruthy(); expect(calls.filter((c) => c.init?.method)).toHaveLength(0);
});

it('focuses the first invalid field and links errors without losing entered values', async () => {
 mockApi(); render(<ScheduleClassDialog {...props} initialGroup={undefined} />);
 fireEvent.submit(save().closest('form')!); const input = screen.getByRole('combobox', { name: 'Class Group' });
 await waitFor(() => expect(document.activeElement).toBe(input));
 const id = input.getAttribute('aria-describedby')!; expect(document.getElementById(id)?.textContent).toBe('Select a class from the suggestions.');
 expect(screen.getByLabelText('Date')).toHaveProperty('value', '2026-11-16');
});
it('shows invalid range before submission, associates all end controls and focuses the failed end field', async () => {
 const calls = mockApi(); render(<ScheduleClassDialog {...props} />); await ready();
 fireEvent.change(screen.getByLabelText('End Time hour'), { target: { value: '3' } });
 const field = screen.getByLabelText('End Time hour'); expect(field.getAttribute('aria-invalid')).toBe('true');
 expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toContain('End time must be later');
 expect(screen.getByRole('region', { name: 'Schedule summary' }).textContent).toContain('Check the time range');
 fireEvent.submit(save().closest('form')!); await waitFor(() => expect(document.activeElement).toBe(field));
 expect(calls.filter((c) => c.init?.method)).toHaveLength(0);
});
it('starts with a neutral instructor hint instead of an assignment warning', () => {
 mockApi(); render(<ScheduleClassDialog {...props} initialGroup={undefined} />);
 expect(screen.getByText('Select a class to suggest its instructor.')).toBeTruthy();
 expect(screen.queryByText(/No single active assignment/)).toBeNull();
});

it('links and focuses a missing date, and focuses an API DST resolution error after rendering', async () => {
 mockApi(); const view = render(<ScheduleClassDialog {...props} />); await ready();
 const date = screen.getByLabelText('Date'); fireEvent.change(date, { target: { value: '' } }); fireEvent.submit(save().closest('form')!);
 await waitFor(() => expect(document.activeElement).toBe(date)); expect(date.getAttribute('aria-invalid')).toBe('true'); expect(document.getElementById(date.getAttribute('aria-describedby')!)?.textContent).toBe('Choose a valid date.');
 view.unmount(); mockApi({ message: 'Choose a DST occurrence.', fields: { ambiguousTimeResolution: 'Choose EARLIER or LATER.' } }); render(<ScheduleClassDialog {...props} />); await ready(); fireEvent.submit(save().closest('form')!);
 const resolution = await screen.findByLabelText('Repeated local time'); await waitFor(() => expect(document.activeElement).toBe(resolution)); expect(document.getElementById(resolution.getAttribute('aria-describedby')!)?.textContent).toContain('EARLIER or LATER');
});


it('keeps section and instructor sibling keys distinct for each class group', async () => {
 mockApi();
 const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
 const view = render(<ScheduleClassDialog {...props} />);
 await ready();
 expect(screen.getAllByRole('combobox', { name: 'Attendance section' })).toHaveLength(1);
 expect(screen.getAllByRole('combobox', { name: 'Instructor' })).toHaveLength(1);
 view.unmount();
 render(<ScheduleClassDialog {...props} initialGroup={{ ...group, id: 'another-group' }} />);
 await ready();
 expect(screen.getAllByRole('combobox', { name: 'Attendance section' })).toHaveLength(1);
 expect(screen.getAllByRole('combobox', { name: 'Instructor' })).toHaveLength(1);
 expect(errors.mock.calls.filter(args => args.some(arg => typeof arg === 'string' && /same key|unique.*key/i.test(arg)))).toEqual([]);
});

it('allows a per-session make-up override in the creation payload',async()=>{const calls=mockApi();render(<ScheduleClassDialog {...props}/>);await ready();const input=screen.getByRole('checkbox',{name:'Accept make-up bookings'});fireEvent.click(input);fireEvent.click(save());await waitFor(()=>expect(calls.some(c=>c.init?.method==='POST')).toBe(true));expect(JSON.parse(String(calls.find(c=>c.init?.method==='POST')!.init!.body)).acceptMakeUpBookings).toBe(true)});

it('submits recurring weekdays, interval and count through the managed series endpoint',async()=>{const calls=mockApi();render(<ScheduleClassDialog {...props}/>);await ready();fireEvent.click(screen.getByRole('radio',{name:'Recurring'}));fireEvent.change(screen.getByLabelText('Repeat every (weeks)'),{target:{value:'2'}});fireEvent.click(screen.getByLabelText('Wed'));fireEvent.change(screen.getByLabelText('Recurrence ends'),{target:{value:'COUNT'}});fireEvent.change(screen.getByLabelText('Number of classes'),{target:{value:'6'}});fireEvent.click(save());await waitFor(()=>expect(props.onScheduled).toHaveBeenCalledOnce());const write=calls.find(c=>c.init?.method==='POST')!;expect(write.url).toContain('/recurring-classes');expect(JSON.parse(String(write.init?.body))).toMatchObject({weekdays:[1,3],intervalWeeks:2,endType:'COUNT',occurrenceCount:6,acceptMakeUpBookings:false,classGroupId:group.id,instructorId:instructor.id});});
