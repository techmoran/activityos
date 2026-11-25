'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiRequest } from '@/lib/management-api';
import { CREDIT_CHANGE, creditDate, creditError, type CreditBalance } from '@/lib/credit-api';
export function StudentCreditBalance({ studentId }: { studentId: string }) {
  const [data, setData] = useState<CreditBalance | null>(null), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  useEffect(() => { const update = () => setRefresh(n => n + 1); window.addEventListener(CREDIT_CHANGE, update); window.addEventListener('focus', update); return () => { window.removeEventListener(CREDIT_CHANGE, update); window.removeEventListener('focus', update); }; }, []);
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<CreditBalance>(`/students/${studentId}/make-up-credit-balance`, { signal: abort.signal }).then(value => { if (!abort.signal.aborted) { setData(value); setError(''); } }).catch(cause => { if (!abort.signal.aborted) setError(creditError(cause)); });
    return () => abort.abort();
  }, [studentId, refresh]);
  return <section className="panel absence-panel" aria-label="Student credit balance"><h2>Make-up credits</h2>
    {!data && !error && <p role="status">Loading credit balance…</p>}
    {error ? <p role="alert">{error} <button className="secondary-button" onClick={() => setRefresh(n => n + 1)}>Retry balance</button></p> : data && <>
      <div className="credit-balance-grid">{[['Available', data.availableQuantity], ['Total issued', data.totalIssued], ['Total expired', data.totalExpired], ['Total revoked', data.totalRevoked], ...(data.totalAccountDebits?[['Negative adjustments',-data.totalAccountDebits]]:[]),...(data.totalDebtOffsets?[['Debt offsets',data.totalDebtOffsets]]:[]), ...(data.totalConsumed ? [['Consumed', data.totalConsumed]] : []), ...(data.totalForfeited ? [['Forfeited', data.totalForfeited]] : [])].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      {!!data.outstandingDebt&&<p role="status">Outstanding make-up debt: −{data.outstandingDebt}. Future earned credits offset this balance before a new make-up can be booked.</p>}
      {data.totalIssued === 0 && <p>No make-up credits have been issued to this student.</p>}
      {data.expiryPostingPendingCount > 0 && <p>{data.expiryPostingPendingCount} expired credit(s) await ledger posting. They are already unavailable.</p>}
      <p>As of {creditDate(data.asOf)} · Expired totals include credits awaiting posting.</p>
    </>}
    <Link href={`/make-up-bookings?studentId=${studentId}`}>Make-up bookings →</Link> ·
    <Link href={`/make-up-credits?studentId=${studentId}`}>View credit history →</Link>
  </section>;
}
