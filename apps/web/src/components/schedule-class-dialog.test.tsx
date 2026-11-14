// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ScheduleClassDialog, oneHourLater, organizationToday } from './schedule-class-dialog';
import type { ClassGroup } from '@/lib/management-api';
const instructor = { id: 'teacher', firstName: 'Assigned', lastName: 'Teacher', status: 'ACTIVE', classGroups: [] };
const future = { ...instructor, id: 'future', firstName: 'Future' };
const group = { id: 'group', name: 'Dance', status: 'ACTIVE', instructorId: 'stale-mirror', instructor: { ...instructor, id: 'stale-mirror' } } as unknown as ClassGroup;
const props = { timeZone: 'America/Los_Angeles', initialDate: '2026-11-16', initialStartTime: '16:00', initialGroup: group, onClose: vi.fn(), onScheduled: vi.fn() };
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
async function ready() { await waitFor(() => expect(screen.getByLabelText('Instructor', { selector: 'select' })).toHaveProperty('value', 'teacher')); }
describe('Schedule Class', () => {
 it('uses one-time only, live 12-hour summary and date-effective assignment instead of mirror', async () => {
  mockApi(); render(<ScheduleClassDialog {...props} />); await ready();
  expect(screen.getByRole('radio', { name: 'One-time' })).toHaveProperty('checked', true);
  expect(screen.getByRole('radio', { name: /Recurring/ })).toHaveProperty('disabled', true);
  expect(screen.getByLabelText('Start Time AM/PM')).toHaveProperty('value', 'PM');
  expect(screen.getByRole('region', { name: 'Schedule summary' }).textContent).toContain('4:00 PM – 5:00 PM');
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-01' } });
  await waitFor(() => expect(screen.getByLabelText('Instructor', { selector: 'select' })).toHaveProperty('value', 'future'));
  expect(screen.getByRole('region', { name: 'Schedule summary' }).textContent).toContain('Future Teacher');
 });
 it('requires fields and validates same-day order without a write', async () => {
  const calls = mockApi(); render(<ScheduleClassDialog {...props} initialGroup={undefined} initialStartTime="23:30" />);
  fireEvent.click(save()); expect(screen.getByText('Choose an active class group.')).toBeTruthy(); expect(screen.getByText(/End time must be later/)).toBeTruthy();
  expect(calls.filter((c) => c.init?.method)).toHaveLength(0); expect(oneHourLater('23:30')).toBe('');
 });
 it('submits local wall-clock values once, disables while pending and reports success', async () => {
  let release!: () => void; const gate = new Promise<void>((done) => { release = done; }); const calls = mockApi(undefined, gate);
  render(<ScheduleClassDialog {...props} />); await ready();
  const form = save().closest('form')!; fireEvent.submit(form); fireEvent.submit(form);
  const writes = calls.filter((c) => c.init?.method); expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0].init?.body))).toEqual({ classGroupId: group.id, sessionDate: '2026-11-16', startTime: '16:00', endTime: '17:00', instructorId: instructor.id });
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
