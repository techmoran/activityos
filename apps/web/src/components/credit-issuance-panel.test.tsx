// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreditIssuancePanel } from './credit-issuance-panel';
import { CreditPolicyPanel } from './credit-policy-panel';
const eligible = { eligible: true, blockers: [], existingCredit: null, policy: { version: 1, creditQuantity: 1, creditLifetimeDays: 30 } };
const credit = { id: 'credit', issuedAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-31T00:00:00Z' };
const response = (data: unknown) => new Response(JSON.stringify({ data }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('Focused credit issuance and policy administration', () => {
  it('shows structured blockers and does not POST on an ineligible read', async () => {
    const fetcher = vi.fn(async () => response({ ...eligible, eligible: false, blockers: [{ code: 'ATTENDANCE_NOT_SUBMITTED', message: 'Submit source attendance first.' }] })); vi.stubGlobal('fetch', fetcher);
    render(<CreditIssuancePanel absenceId="absence" onCreditPresent={vi.fn()} />);
    await screen.findByText('Submit source attendance first.'); expect((screen.getByRole('button', { name: 'Issue Credit' }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetcher.mock.calls).toHaveLength(1);
  });
  it('guards duplicate submissions and posts only an idempotency key', async () => {
    let finish!: (value: Response) => void;
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? new Promise<Response>(resolve => { finish = resolve; }) : response(eligible)); vi.stubGlobal('fetch', fetcher); const present = vi.fn();
    render(<CreditIssuancePanel absenceId="absence" onCreditPresent={present} />);
    await screen.findByText(/Confirmed policy version/); await userEvent.dblClick(screen.getByRole('button', { name: 'Issue Credit' }));
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    const body = JSON.parse(String(fetcher.mock.calls.find(([, init]) => init?.method === 'POST')![1]?.body)); expect(Object.keys(body)).toEqual(['idempotencyKey']); expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    finish(response({ credit, duplicate: false })); await screen.findByText('Credit issued: credit'); expect(present).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole('button', { name: 'Issue Credit' })).toBeNull();
  });
  it('reuses the same command key after a failed response and shows a useful error', async () => {
    let posts = 0; const keys: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') return response(eligible);
      keys.push(JSON.parse(String(init.body)).idempotencyKey);
      if (++posts === 1) return new Response(JSON.stringify({ error: { message: 'Retry the same command.' } }), { status: 409 });
      return response({ credit, duplicate: true });
    }));
    render(<CreditIssuancePanel absenceId="absence" onCreditPresent={vi.fn()} />); await screen.findByText(/Confirmed policy version/);
    await userEvent.click(screen.getByRole('button', { name: 'Issue Credit' })); await screen.findByText('Retry the same command.');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Issue Credit' }) as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(screen.getByRole('button', { name: 'Issue Credit' })); await screen.findByText('Credit issued: credit'); expect(keys[0]).toBe(keys[1]);
  });
  it('keeps the existing detail usable when the foundation is not deployed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Credit foundation is pending.' } }), { status: 503 })));
    render(<CreditIssuancePanel absenceId="absence" onCreditPresent={vi.fn()} />); await screen.findByText(/Credit management is unavailable until the approved database migration/); expect(screen.queryByRole('button', { name: 'Issue Credit' })).toBeNull();
  });
  it('loads policies only on request and explicitly approves a selected legacy version', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? response({ approval: { id: 'approval' }, duplicate: false }) : response({ items: [{ id: 'legacy', version: 1, effectiveFrom: '2020-01-01', effectiveTo: null, creditsEnabled: null, minimumNoticeHours: 24, legacyCreditApproval: null }], pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } })); vi.stubGlobal('fetch', fetcher);
    render(<CreditPolicyPanel />); expect(fetcher).not.toHaveBeenCalled(); await userEvent.click(screen.getByRole('button', { name: 'Credit policy administration' })); await screen.findByText('Legacy credit rules unconfirmed');
    await userEvent.type(screen.getByLabelText('Legacy approval reason'), 'Reviewed this exact historical policy'); await userEvent.click(screen.getByRole('button', { name: 'Approve legacy policy version 1' })); await screen.findByText('Legacy policy approval recorded.');
    const [url, init] = fetcher.mock.calls.find(([, init]) => init?.method === 'POST')!; expect(String(url)).toContain('/legacy/legacy-approval'); expect(JSON.parse(String(init?.body))).toEqual({ reason: 'Reviewed this exact historical policy' });
  });
  it('validates future policy inputs and uses the approved fixed credit rules', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? response({ id: 'future' }) : response({ items: [], pagination: { page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 } })); vi.stubGlobal('fetch', fetcher);
    render(<CreditPolicyPanel />); await userEvent.click(screen.getByRole('button', { name: 'Credit policy administration' })); await userEvent.click(screen.getByRole('button', { name: 'Create future policy version' })); await screen.findByText(/Enter a future ISO timestamp/);
    await userEvent.type(screen.getByLabelText('Effective timestamp'), '2035-01-01T00:00:00Z'); await userEvent.click(screen.getByLabelText('Enable credits in this future version')); await userEvent.click(screen.getByRole('button', { name: 'Create future policy version' })); await screen.findByText('Future policy version created.');
    const body = JSON.parse(String(fetcher.mock.calls.find(([, init]) => init?.method === 'POST')![1]?.body)); expect(body).toMatchObject({ creditsEnabled: true, creditQuantity: 1, creditLifetimeDays: 30 }); expect(body).not.toHaveProperty('organizationId');
  });
});
