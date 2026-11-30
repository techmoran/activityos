// @vitest-environment jsdom
import React from 'react';
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ClassGroupBilling} from './class-group-billing';
import {OrganizationBillingSettings} from './billing-settings';

const {request} = vi.hoisted(() => ({request: vi.fn()}));
vi.mock('@/lib/management-api', () => ({
  apiRequest: request,
  jsonBody: (data: unknown) => ({body: JSON.stringify(data)}),
  ApiError: class ApiError extends Error {}
}));
vi.mock('./management-shell', () => ({ManagementShell: ({children}: {children: React.ReactNode}) => <main>{children}</main>}));
afterEach(() => {cleanup(); request.mockReset();});

it('saves settings through the form and reads the persisted values back', async () => {
  let settings = {frequency: 1, currency: 'USD', leadDays: 0, dueDays: 14, siblingBasisPoints: 0,
    siblingPolicy: 'ADDITIONAL', zelleRecipient: '', zelleMemo: '', automaticFrom: null};
  request.mockImplementation(async (_path, init) => {
    if (init?.method === 'PUT') {
      const {automatic: _automatic, ...submitted} = JSON.parse(init.body);
      settings = {...settings, ...submitted};
      return settings;
    }
    return {settings};
  });
  const view = render(<OrganizationBillingSettings/>);
  fireEvent.change(await screen.findByLabelText('Billing frequency'), {target: {value: '6'}});
  fireEvent.change(screen.getByLabelText('Sibling discount (%)'), {target: {value: '12.50'}});
  fireEvent.change(screen.getByLabelText('Zelle recipient'), {target: {value: '  fixture@example.test  '}});
  fireEvent.submit(screen.getByRole('button', {name: 'Save billing settings'}).closest('form')!);
  await screen.findByText('Billing settings saved.');
  expect(settings).toMatchObject({frequency: 6, siblingBasisPoints: 1250, zelleRecipient: 'fixture@example.test'});
  view.unmount();
  render(<OrganizationBillingSettings/>);
  expect((await screen.findByLabelText('Billing frequency') as HTMLSelectElement).value).toBe('6');
});

it('shows pricing immediately, saves a currency amount, and displays exclusions in the selected period', async () => {
  const prices: Record<string, unknown>[] = [];
  request.mockImplementation(async (path, init) => {
    if (init?.method === 'POST') {
      const saved = {id: 'price', ...JSON.parse(init.body)};
      prices.push(saved);
      return saved;
    }
    if (path.includes('/preview?')) return {pricing: prices, start: '2027-01-01', end: '2027-06-30', currency: 'USD', warnings: [], slots: [
      {key: 'holiday', date: '2027-01-18', excluded: 'Martin Luther King Jr. Day', exclusion: 'HOLIDAY'},
      {key: 'cancelled', date: '2027-03-10', excluded: 'Cancelled or replaced', exclusion: 'CANCELLED'},
      {key: 'late-class', date: '2027-06-29'}
    ], lines: [{studentId: 'student', student: 'Fixture Student', billableCount: 23, amount: 57500}]};
    return {today: '2027-01-01', upcoming: '2027-07-01', currency: 'USD', prices, rates: [], history: [], enrollments: []};
  });
  const view = render(<ClassGroupBilling groupId="class" hasRecurringSchedule={false}/>);
  await screen.findByText(/No pricing is configured/);
  expect(screen.getByRole('link', {name: 'Add a schedule'}).getAttribute('href')).toBe('#recurring-schedules');
  fireEvent.change(screen.getByLabelText('Amount (USD)'), {target: {value: '25.00'}});
  fireEvent.change(screen.getByLabelText('Billing frequency'), {target: {value: '6'}});
  fireEvent.submit(screen.getByRole('button', {name: 'Save price'}).closest('form')!);
  await screen.findByText('Price saved.');
  expect(prices[0]).toMatchObject({amount: 2500, frequency: 6, mode: 'PER_CLASS'});
  view.unmount();
  render(<ClassGroupBilling groupId="class" hasRecurringSchedule/>);
  await screen.findByRole('button', {name: 'Edit price'});
  fireEvent.submit(screen.getByRole('button', {name: 'Preview tuition'}).closest('form')!);
  const student = await screen.findByRole('row', {name: /Fixture Student/});
  expect(within(student).getByText('$575.00')).toBeTruthy();
  expect(screen.getByText(/Holiday · Martin Luther King/)).toBeTruthy();
  expect(screen.getByText('Cancelled or replaced')).toBeTruthy();
  expect(screen.getByText('2027-06-29')).toBeTruthy();
});

it('records a payment and reverses it through the Transactions controls', async () => {
  const {PaymentsWorkspace} = await import('./payments-workspace');
  let payments: unknown[] = [];
  request.mockImplementation(async (path, init) => {
    if (path.endsWith('/accounts')) return {accounts: [{id: 'family', name: 'Fixture Family', students: []}], guardians: [], students: []};
    if (path.endsWith('/payments')) {
      const payment = JSON.parse(init.body);
      payments = [{id: 'payment', ...payment, reversedOn: null}];
      return payments[0];
    }
    if (path.endsWith('/reverse')) {
      payments = payments.map(item => ({...(item as object), reversedOn: '2027-01-06'}));
      return {};
    }
    return {today: '2027-01-06', from: '2027-01-01', to: '2027-01-31', currency: 'USD', groups: [], payments, invoices: []};
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    render(<PaymentsWorkspace tab="transactions"/>);
    fireEvent.change(await screen.findByLabelText('Family billing account'), {target: {value: 'family'}});
    fireEvent.change(screen.getByLabelText('Payment amount (USD)'), {target: {value: '24.65'}});
    fireEvent.change(screen.getByLabelText('Zelle transaction reference'), {target: {value: 'fixture-reference'}});
    fireEvent.submit(screen.getByRole('button', {name: 'Record payment'}).closest('form')!);
    fireEvent.click(await screen.findByRole('button', {name: 'Payment details'}));
    expect(payments[0]).toMatchObject({amount: 2465, allocations: []});
    fireEvent.change(screen.getByLabelText('Reversal reason'), {target: {value: 'Fixture reversal'}});
    fireEvent.submit(screen.getByRole('button', {name: 'Reverse payment'}).closest('form')!);
    await screen.findByText('Reversed 2027-01-06');
  } finally {
    vi.restoreAllMocks();
  }
});
