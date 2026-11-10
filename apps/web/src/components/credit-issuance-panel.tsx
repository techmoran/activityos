'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { creditChanged, creditError } from '@/lib/credit-api';
import { ApiError, apiRequest, jsonBody } from '@/lib/management-api';

type Credit = { id: string; issuedAt: string; expiresAt: string };
export type CreditEligibility = { eligible: boolean; blockers: Array<{ code: string; message: string }>; existingCredit: Credit | null; policy: { version: number; creditQuantity: number | null; creditLifetimeDays: number | null } | null };
export function CreditIssuancePanel({ absenceId, onCreditPresent, onIssued }: { absenceId: string; onCreditPresent: (present: boolean) => void; onIssued?: () => void }) {
  const [result, setResult] = useState<CreditEligibility | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [refresh, setRefresh] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const key = useRef<string | null>(null), lock = useRef(false), command = useRef<AbortController | null>(null);
  useEffect(() => () => command.current?.abort(), []);
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<CreditEligibility>(`/absence-requests/${absenceId}/credit-eligibility`, { signal: abort.signal }).then(data => { if (!abort.signal.aborted) { setResult(data); onCreditPresent(!!data.existingCredit); } }).catch(cause => { if (!abort.signal.aborted) { setError(creditError(cause)); setResult(null); } }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [absenceId, refresh, onCreditPresent]);
  async function issue() {
    if (lock.current || blocked || !result?.eligible) return;
    lock.current = true; setBusy(true); setError('');
    key.current ??= crypto.randomUUID(); const abort = new AbortController(); command.current = abort;
    try {
      const response = await apiRequest<{ credit: Credit; duplicate: boolean }>(`/absence-requests/${absenceId}/credit`, { method: 'POST', ...jsonBody({ idempotencyKey: key.current }), signal: abort.signal });
      if (!abort.signal.aborted) { setResult({ ...result, eligible: false, blockers: [], existingCredit: response.credit }); onCreditPresent(true); creditChanged(); onIssued?.(); }
    } catch (cause) { if (!abort.signal.aborted) { setError(creditError(cause)); if (cause instanceof ApiError && [403, 503].includes(cause.status ?? 0)) setBlocked(true); setRefresh(n => n + 1); } }
    finally { lock.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <section className="panel absence-panel" aria-label="Make-up credit issuance"><h2>Make-up credit</h2>
    <p>Explicit development-only issuance. One credit expires 720 elapsed hours after issuance.</p>
    {loading && <p role="status">Checking credit eligibility…</p>}
    {error && <p role="alert">{error}</p>}
    {result?.existingCredit ? <div role="status"><p>Credit issued: {result.existingCredit.id}</p><Link href={`/make-up-credits/${result.existingCredit.id}`}>View credit and ledger →</Link><p>Expires {new Date(result.existingCredit.expiresAt).toLocaleString()}</p><p>Withdrawal is blocked, including after expiry or revocation.</p></div> : result && <>
      {result.blockers.length > 0 && <ul>{result.blockers.map(b => <li key={b.code} data-reason-code={b.code}>{b.message}</li>)}</ul>}
      {result.eligible && <p>Confirmed policy version {result.policy?.version}: 1 credit, 30 elapsed days. Issuing does not change attendance.</p>}
      <button className="primary-button" disabled={!result.eligible || busy || blocked} onClick={() => void issue()}>{busy ? 'Issuing…' : 'Issue Credit'}</button>
    </>}
    {!loading && <button className="secondary-button" disabled={busy} onClick={() => { setError(''); setRefresh(n => n + 1); }}>Refresh eligibility</button>}
  </section>;
}
