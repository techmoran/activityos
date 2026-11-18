// @vitest-environment jsdom
import { selectEntity } from '../test-utils/select-entity';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreditDetails, CreditHistoryView } from './credit-management';
import { StudentCreditBalance } from './student-credit-balance';
import { CreditPolicyPanel } from './credit-policy-panel';
import { CreditIssuancePanel } from './credit-issuance-panel';
import { creditChanged } from '@/lib/credit-api';
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'credit' }) }));
const balance = { studentId: 'student', organizationId: 'org', asOf: '2030-01-02T00:00:00Z', totalIssued: 1, totalExpired: 0, totalRevoked: 0, availableQuantity: 1, expiryPostingPendingCount: 0 };
const student = { id: 'student', firstName: 'Maya', lastName: 'Shah' };
export const entry = { id: 'credit', studentId: 'student', absenceRequestId: 'absence', classGroupId: 'group', issuedAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-31T00:00:00Z', status: 'AVAILABLE', availableQuantity: 1, expiryPostingPending: false };
export const detail = { ...entry, asOf: balance.asOf, qualifyingSessionId: 'session', qualifyingAttendanceRecordId: 'mark', enrollmentId: 'enrollment', policyVersion: { id: 'policy', version: 1, minimumNoticeHours: 24 }, issuanceEvidence: { quantity: 1, lifetimeHours: 720, attendanceStatus: 'ABSENT', sheetRevision: 1, commandFingerprint: 'PRIVATE-FINGERPRINT' }, transactions: [{ id: 'issue', transactionType: 'ISSUE', quantity: 1, occurredAt: entry.issuedAt, reason: null }] };
const response = (data: unknown) => new Response(JSON.stringify({ data }));
const error = (status: number, message = 'Raw internal failure') => new Response(JSON.stringify({ error: { message } }), { status });
const list = (rows: unknown[], page = 1, totalRecords = rows.length, pageSize = 25) => new Response(JSON.stringify({ data: rows, pagination: { page, pageSize, totalRecords, totalPages: Math.ceil(totalRecords / pageSize) } }));
function base(url: RequestInfo | URL) { const path = String(url); if (path.includes('/make-up-credit-balance')) return response(balance); if (path.endsWith('/students/student')) return response(student); if (path.includes('/absence-requests/')) return response({ student, classGroup: { name: 'Dance' } }); return response(detail); }
beforeEach(() => window.history.replaceState({}, '', '/make-up-credits'));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('Provider credit management', () => {
  it.each(['CONSUMED', 'FORFEITED'])('displays %s credit state without offering terminal mutations', async status => {
    vi.stubGlobal('fetch', vi.fn(async url => String(url).includes('/make-up-credit-balance')
      ? response({ ...balance, availableQuantity: 0, totalConsumed: status === 'CONSUMED' ? 1 : 0, totalForfeited: status === 'FORFEITED' ? 1 : 0 })
      : String(url).endsWith('/make-up-credits/credit')
        ? response({ ...detail, status, availableQuantity: 0, transactions: [...detail.transactions, { id: 'consume', transactionType: 'CONSUME', quantity: 1, occurredAt: balance.asOf, reason: null }] })
        : base(url)));
    render(<CreditDetails id="credit" />);
    await screen.findByText('CONSUME');
    await screen.findByText(status === 'CONSUMED' ? 'Consumed' : 'Forfeited');
    expect(screen.queryByRole('button', { name: 'Revoke Credit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expire Credit' })).toBeNull();
  });
  it('shows balance loading, empty state and as-of timestamp', async () => {
    let finish!: (r: Response) => void; vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    render(<StudentCreditBalance studentId="student" />); expect(screen.getByText('Loading credit balance…')).toBeTruthy();
    finish(response({ ...balance, totalIssued: 0, availableQuantity: 0 })); await screen.findByText('No make-up credits have been issued to this student.'); expect(screen.getByText(/As of/)).toBeTruthy();
  });
  it('refreshes balance on credit changes and explains pending expiration', async () => {
    const fetcher = vi.fn(async () => response({ ...balance, totalExpired: 1, availableQuantity: 0, expiryPostingPendingCount: 1 })); vi.stubGlobal('fetch', fetcher);
    render(<StudentCreditBalance studentId="student" />); await screen.findByText(/await ledger posting/); creditChanged(); await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });
  it('paginates and filters history through the server, preserving URL state', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => { const u = new URL(String(url)); if (u.pathname.endsWith('/lookup')) return list([student]); if (u.pathname.endsWith('/make-up-credits')) return list([{ ...entry, id: u.searchParams.get('page') === '2' ? 'second' : 'credit' }], Number(u.searchParams.get('page')), 31, Number(u.searchParams.get('pageSize'))); return base(url); }); vi.stubGlobal('fetch', fetcher);
    window.history.replaceState({}, '', '/make-up-credits?keep=yes'); render(<CreditHistoryView />); await screen.findByRole('link', { name: 'Maya Shah' }); await userEvent.click(screen.getByRole('button', { name: 'Next' })); await waitFor(() => expect(window.location.search).toContain('page=2'));
    await screen.findByRole('link', { name: 'View credit' }); await userEvent.selectOptions(screen.getByLabelText('Rows per page'), '10'); await waitFor(() => expect(window.location.search).toContain('pageSize=10'));
    await userEvent.click(screen.getByRole('combobox',{name:'Student filter'}));await screen.findByRole('option', { name: 'Maya Shah' }); await selectEntity(userEvent.setup(),screen.getByRole('combobox', {name:'Student filter'}),'student'); await waitFor(() => expect(window.location.search).toContain('studentId=student')); expect(window.location.search).toContain('keep=yes'); expect(window.location.search).toContain('page=1');
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('studentId=student'))).toBe(true);
  });
  it('shows empty history', async () => { vi.stubGlobal('fetch', vi.fn(async () => list([]))); render(<CreditHistoryView />); await screen.findByText('No make-up credits match this selection.'); });
  it('renders grant details and immutable ledger without internal fingerprints', async () => {
    vi.stubGlobal('fetch', vi.fn(async url => base(url))); render(<CreditDetails id="credit" />); await screen.findByText('Immutable ledger'); await screen.findByRole('heading', { name: 'Maya Shah' }); expect(screen.getByText('ISSUE')).toBeTruthy(); expect(screen.queryByDisplayValue('ISSUE')).toBeNull(); expect(screen.queryByText('PRIVATE-FINGERPRINT')).toBeNull(); expect(screen.getByRole('link', { name: 'Qualifying attendance' }).getAttribute('href')).toContain('/session/attendance');
  });
  it('requires confirmation and a nonblank reason, then refreshes detail and balance', async () => {
    let saved = false; const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'POST') { saved = true; return response({}); } if (String(url).endsWith('/make-up-credits/credit')) return response(saved ? { ...detail, status: 'REVOKED', availableQuantity: 0, transactions: [...detail.transactions, { id: 'revoke', transactionType: 'REVOKE', quantity: 1, occurredAt: balance.asOf, reason: 'Reviewed' }] } : detail); return base(url); }); vi.stubGlobal('fetch', fetcher);
    render(<CreditDetails id="credit" />); await userEvent.click(await screen.findByRole('button', { name: 'Revoke Credit' })); expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm revocation' })); await screen.findByText('Enter a revocation reason (1–1000 characters).'); await userEvent.type(screen.getByLabelText('Revocation reason'), '  Reviewed  '); await userEvent.dblClick(screen.getByRole('button', { name: 'Confirm revocation' })); await screen.findByText('Credit revoked.');
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === 'POST'); expect(writes).toHaveLength(1); expect(JSON.parse(String(writes[0][1]?.body))).toEqual({ idempotencyKey: expect.any(String), reason: 'Reviewed' }); await screen.findByText('REVOKE'); expect(screen.queryByRole('button', { name: 'Revoke Credit' })).toBeNull(); expect(fetcher.mock.calls.filter(([url]) => String(url).includes('make-up-credit-balance')).length).toBeGreaterThan(1);
  });
  it('preserves the same idempotency key on uncertain network retry', async () => {
    const keys: string[] = []; vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'POST') { keys.push(JSON.parse(String(init.body)).idempotencyKey); if (keys.length === 1) throw new Error('Lost response'); return response({ duplicate: true }); } return base(url); }));
    render(<CreditDetails id="credit" />); await userEvent.click(await screen.findByRole('button', { name: 'Revoke Credit' })); await userEvent.type(screen.getByLabelText('Revocation reason'), 'Reviewed'); await userEvent.click(screen.getByRole('button', { name: 'Confirm revocation' })); await screen.findByText(/Could not reach credit management/); await userEvent.click(screen.getByRole('button', { name: 'Confirm revocation' })); await screen.findByText('Credit revoked.'); expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]);
  });
  it('offers expiration only for API-reported pending postings and requires confirmation', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? response({}) : String(url).endsWith('/make-up-credits/credit') ? response({ ...detail, status: 'EXPIRED', availableQuantity: 0, expiryPostingPending: true }) : base(url)); vi.stubGlobal('fetch', fetcher);
    render(<CreditDetails id="credit" />); await userEvent.click(await screen.findByRole('button', { name: 'Expire Credit' })); expect(screen.queryByRole('button', { name: 'Revoke Credit' })).toBeNull(); expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0); await userEvent.click(screen.getByRole('button', { name: 'Confirm expiration' })); await screen.findByText('Expiration posted.'); expect(fetcher.mock.calls.find(([, init]) => init?.method === 'POST')![0]).toContain('/expire');
  });
  it.each([403,503])('hides terminal actions after server rejection %i', async code => {
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? error(code) : base(url))); render(<CreditDetails id="credit" />); await userEvent.click(await screen.findByRole('button', { name: 'Revoke Credit' })); await userEvent.type(screen.getByLabelText('Revocation reason'), 'Reviewed'); await userEvent.click(screen.getByRole('button', { name: 'Confirm revocation' })); await screen.findByRole('alert'); expect(screen.queryByRole('button', { name: 'Revoke Credit' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Confirm revocation' })).toBeNull(); expect(screen.queryByText('Raw internal failure')).toBeNull();
  });
  it('shows a 409 conflict and refreshes authoritative state', async () => { let reads = 0; vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'POST') return error(409, 'Credit was changed. Refresh before retrying.'); if (String(url).endsWith('/make-up-credits/credit')) { reads++; return response(detail); } return base(url); })); render(<CreditDetails id="credit" />); await userEvent.click(await screen.findByRole('button', { name: 'Revoke Credit' })); await userEvent.type(screen.getByLabelText('Revocation reason'), 'Reviewed'); await userEvent.click(screen.getByRole('button', { name: 'Confirm revocation' })); await screen.findByText('Credit was changed. Refresh before retrying.'); await waitFor(() => expect(reads).toBe(2)); });
  it('handles migration-gated history and policy actions without predictable writes', async () => { vi.stubGlobal('fetch', vi.fn(async () => error(503))); const view = render(<CreditHistoryView />); await screen.findByText(/Credit management is unavailable/); view.unmount(); render(<CreditPolicyPanel />); await screen.findByRole('alert'); expect((screen.getByRole('button', { name: '+ New Policy' }) as HTMLButtonElement).disabled).toBe(true); });
  it('renders disabled historical policy, unconfirmed legacy policy and eligibility blockers',async()=>{
    const empty={items:[],pagination:{page:1,pageSize:25,totalRecords:0,totalPages:0}};
    vi.stubGlobal('fetch',vi.fn(async url=>String(url).includes('credit-eligibility')?response({eligible:false,blockers:[{code:'CREDITS_DISABLED',message:'Credits are disabled in the recorded policy.'}],existingCredit:null,policy:null}):String(url).endsWith('/organization')?response({timezone:'UTC'}):response({asOf:'2030-01-01T00:00:00Z',current:{id:'l',version:2,creditsEnabled:null,minimumNoticeHours:24,effectiveFrom:'2020-01-01T00:00:00Z'},scheduled:empty,history:{items:[{id:'p',version:1,creditsEnabled:false,minimumNoticeHours:24,effectiveFrom:'2019-01-01T00:00:00Z',effectiveTo:'2020-01-01T00:00:00Z'}],pagination:{page:1,pageSize:25,totalRecords:1,totalPages:1}}})));
    render(<><CreditPolicyPanel/><CreditIssuancePanel absenceId="absence" onCreditPresent={vi.fn()}/></>);await screen.findByText('Credits are disabled in the recorded policy.');await screen.findByText('Disabled',{exact:true});await screen.findByText('Legacy credit rules unconfirmed');expect((screen.getByRole('button',{name:'Issue Credit'}) as HTMLButtonElement).disabled).toBe(true);
  });
  it('links an already-issued credit to detail without offering reissue', async () => { vi.stubGlobal('fetch', vi.fn(async () => response({ eligible: false, existingCredit: entry, blockers: [] }))); render(<CreditIssuancePanel absenceId="absence" onCreditPresent={vi.fn()} />); await screen.findByRole('link', { name: 'View credit and ledger →' }); expect(screen.queryByRole('button', { name: 'Issue Credit' })).toBeNull(); });
});
