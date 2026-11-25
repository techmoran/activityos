'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ApiError, apiRequest, apiRequestPaginated, jsonBody } from '@/lib/management-api';
import { CREDIT_CHANGE, creditChanged, creditDate, creditError, type CreditDetail, type CreditEntry, type CreditHistory, type CreditStudent } from '@/lib/credit-api';
import { useDirectoryQueryState } from '@/lib/directory-query-state';
import { AttendanceNavigation } from './attendance-navigation';
import { ManagementShell } from './management-shell';
import { DirectoryPagination } from './directory-pagination';
import { LookupSelect } from './lookup-select';
import { PolicySummary } from './policy-summary';
import { StudentCreditBalance } from './student-credit-balance';
import type { AbsenceRequest } from '@/lib/absence-api';
const name = (student?: CreditStudent) => student ? `${student.firstName} ${student.lastName}` : 'View student';
const status = (entry: CreditEntry) => entry.status.toLowerCase().replaceAll('_', ' ');

export function CreditHistoryView() {
  const [query, update] = useDirectoryQueryState();
  const [result, setResult] = useState<CreditHistory | null>(null), [error, setError] = useState(''), [refresh, setRefresh] = useState(0), [names, setNames] = useState<Record<string, CreditStudent>>({});
  const [loading, setLoading] = useState(true);
  const studentCache = useRef(new Map<string, CreditStudent>());
  useEffect(() => { const changed = () => setRefresh(n => n + 1); window.addEventListener(CREDIT_CHANGE, changed); return () => window.removeEventListener(CREDIT_CHANGE, changed); }, []);
  useEffect(() => {
    const abort = new AbortController(); const timer = window.setTimeout(() => {
      setLoading(true); setError('');
      const params = new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize), sortOrder: query.sortOrder });
      if (query.studentId) params.set('studentId', query.studentId);
      apiRequestPaginated<CreditEntry>(`/make-up-credits?${params}`, { signal: abort.signal }).then(async data => {
        if (abort.signal.aborted) return; setResult(data);
        if (data.pagination.page !== query.page) update({ page: data.pagination.page });
        // Existing credit contract supplies student IDs, not names. Fetch only the unique
        // students on this bounded page (plus a selected filter), never the whole directory.
        const ids = [...new Set([...data.data.map(c => c.studentId), ...(query.studentId ? [query.studentId] : [])])];
        const people = await Promise.all(ids.map(id => studentCache.current.has(id) ? Promise.resolve(studentCache.current.get(id)!) : apiRequest<CreditStudent>(`/students/${id}`, { signal: abort.signal }).catch(() => null)));
        people.forEach(person => { if (person) studentCache.current.set(person.id, person); });
        if (!abort.signal.aborted) setNames(Object.fromEntries(people.filter((s): s is CreditStudent => !!s).map(s => [s.id, s])));
      }).catch(cause => { if (!abort.signal.aborted) setError(creditError(cause)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    }, 0); return () => { window.clearTimeout(timer); abort.abort(); };
  }, [query.page, query.pageSize, query.studentId, query.sortOrder, refresh, update]);
  return <ManagementShell active="credits" title="Make-up credits"><AttendanceNavigation active="credits"/><section className="welcome-row"><div><div className="eyebrow">PROVIDER OPERATIONS</div><h1>Make-up credits</h1><p>Review balances and immutable credit history. Credits do not book classes automatically.</p></div><Link className="secondary-button" href="/absences">Absences</Link></section>
    <section className="panel absence-panel"><div className="absence-filters"><LookupSelect<CreditStudent> endpoint="/students/lookup" label="Student filter" value={query.studentId} selectedOption={names[query.studentId]} onChange={id => update({ studentId: id }, true)} renderOption={name} />
      <label>Issued order<select aria-label="Issued order" value={query.sortOrder} onChange={e => update({ sortOrder: e.target.value as 'asc' | 'desc' }, true)}><option value="asc">Oldest first</option><option value="desc">Newest first</option></select></label>
      <button className="secondary-button" onClick={() => update({ studentId: '' }, true)}>Clear student filter</button><button className="secondary-button" onClick={() => setRefresh(n => n + 1)}>Refresh credits</button></div>
      {loading && <p role="status">Loading credit history…</p>}{error && <p role="alert">{error}</p>}
      {!loading && !error && result && <>{result.data.length === 0 ? <p>No make-up credits match this selection.</p> : <div className="attendance-report-table"><table><caption>Credit history · Dates shown in your browser timezone</caption><thead><tr>{['Student', 'Source absence', 'Issued', 'Expires', 'Status', 'Available', 'Details'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{result.data.map(c => <tr key={c.id}><td><Link href={`/students/${c.studentId}`}>{name(names[c.studentId])}</Link></td><td><Link href={`/absences/${c.absenceRequestId}`}>View absence</Link></td><td>{creditDate(c.issuedAt)}</td><td>{creditDate(c.expiresAt)}</td><td>{status(c)}{c.expiryPostingPending && ' · posting pending'}</td><td>{c.availableQuantity}</td><td><Link href={`/make-up-credits/${c.id}`}>View credit</Link></td></tr>)}</tbody></table></div>}
      <DirectoryPagination pagination={result.pagination} onPageChange={page => update({ page })} onPageSizeChange={pageSize => update({ pageSize }, true)} /></>}
    </section>{query.studentId && <StudentCreditBalance key={query.studentId} studentId={query.studentId} />}
  </ManagementShell>;
}
export function CreditDetailsPage() { const { id } = useParams<{ id: string }>(); return <CreditDetails key={id} id={id} />; }
export function CreditDetails({ id }: { id: string }) {
  const [data, setData] = useState<CreditDetail | null>(null), [source, setSource] = useState<AbsenceRequest | null>(null), [error, setError] = useState(''), [success, setSuccess] = useState(''), [refresh, setRefresh] = useState(0), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [settling, setSettling] = useState(false);
  const [confirm, setConfirm] = useState<'expire' | 'revoke' | null>(null), [reason, setReason] = useState('');
  const lock = useRef(false), command = useRef<{ action: string; reason: string; key: string } | null>(null), write = useRef<AbortController | null>(null);
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<CreditDetail>(`/make-up-credits/${id}`, { signal: abort.signal }).then(value => {
      if (abort.signal.aborted) return; setData(value); setSettling(false);
      apiRequest<AbsenceRequest>(`/absence-requests/${value.absenceRequestId}`, { signal: abort.signal }).then(s => { if (!abort.signal.aborted) setSource(s); }).catch(() => {});
    }).catch(cause => { if (!abort.signal.aborted) { setError(creditError(cause)); setBlocked(true); setSettling(false); } });
    return () => abort.abort();
  }, [id, refresh]);
  const expireAllowed = !!data?.expiryPostingPending;
  const revokeAllowed = data?.status === 'AVAILABLE' && data.availableQuantity > 0;
  const allowed = !blocked && (confirm === 'expire' ? expireAllowed : revokeAllowed);
  async function save() {
    if (lock.current || settling || !confirm || !allowed) return;
    const normalized = confirm === 'revoke' ? reason.trim() : '';
    if (confirm === 'revoke' && (!normalized || normalized.length > 1000)) { setError('Enter a revocation reason (1–1000 characters).'); return; }
    if (!command.current || command.current.action !== confirm || command.current.reason !== normalized) command.current = { action: confirm, reason: normalized, key: crypto.randomUUID() };
    lock.current = true; setBusy(true); setError(''); setSuccess(''); const abort = new AbortController(); write.current = abort;
    try {
      await apiRequest(`/make-up-credits/${id}/${confirm}`, { method: 'POST', signal: abort.signal, ...jsonBody({ idempotencyKey: command.current.key, ...(confirm === 'revoke' ? { reason: normalized } : {}) }) });
      if (!abort.signal.aborted) { setSuccess(confirm === 'expire' ? 'Expiration posted.' : 'Credit revoked.'); setConfirm(null); setSettling(true); command.current = null; setRefresh(n => n + 1); creditChanged(); }
    } catch (cause) {
      if (!abort.signal.aborted) { setError(creditError(cause)); if (cause instanceof ApiError && [403, 503].includes(cause.status ?? 0)) setBlocked(true); setRefresh(n => n + 1); creditChanged(); }
    } finally { lock.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <ManagementShell active="credits" title="Credit details"><div className="management-back"><Link href="/make-up-credits">← Credit history</Link></div><h1>Make-up credit</h1>
    {!data && !error && <p role="status">Loading credit details…</p>}{error && <p role="alert">{error}</p>}{success && <p role="status">{success}</p>}
    {data && <><section className="panel absence-panel"><h2>{source ? name(source.student) : 'Credit details'}</h2><p><span className="status-pill status-inactive">{status(data)}</span> · Available quantity: {data.availableQuantity}</p><p>Issued {creditDate(data.issuedAt)} · Expires {creditDate(data.expiresAt)}</p><p>As of {creditDate(data.asOf)} · Dates shown in your browser timezone.</p>
      <div className="credit-links"><Link href={`/students/${data.studentId}`}>Student profile</Link><Link href={`/absences/${data.absenceRequestId}`}>Source absence</Link><Link href={`/class-groups/${data.classGroupId}`}>{source?.classGroup.name ?? 'Source class group'}</Link>{data.qualifyingSessionId&&<><Link href={`/class-sessions?sessionId=${data.qualifyingSessionId}`}>Source session in Calendar</Link><Link href={`/class-sessions/${data.qualifyingSessionId}/attendance`}>Qualifying attendance</Link></>}{!data.qualifyingSessionId&&<p>Issued from an advance notice. Original attendance is reconciled independently; expiry uses 30 calendar days after the frozen original class end.</p>}</div>
      <PolicySummary policy={data.resolvedPolicy ?? data.classGroupPolicyVersion ?? data.policyVersion} source={data.classGroupPolicyVersion ? 'CLASS_GROUP' : data.resolvedPolicy?.scope} timeZone={source?.timeZone} />
      <h3>Issuance evidence</h3>{source?.startsAt && <p>Source class: {source.classGroup.name} · {new Date(source.startsAt).toLocaleString(undefined, { timeZone: source.timeZone })} · {source.timeZone}</p>}{data.qualifyingSessionId?<><p>Attendance: {data.issuanceEvidence.attendanceStatus ?? 'See qualifying attendance'} · Roster revision: {data.issuanceEvidence.sheetRevision ?? 'Not recorded'}</p><p>Quantity: {data.issuanceEvidence.quantity ?? 'Not recorded'} · Lifetime: {data.issuanceEvidence.lifetimeHours ?? 'Not recorded'} elapsed hours · Notice override: {data.issuanceEvidence.noticeOverride ? 'Explicitly reviewed' : 'None'}</p></>:<p>Notice-based issuance · Quantity: {data.transactions.find(t=>t.transactionType==='ISSUE')?.quantity??1} · Expiry: 30 calendar days after the frozen original class end.</p>}<p>Evidence and ledger history cannot be edited.</p>
      {data.expiryPostingPending && <p>This credit is expired and already unavailable. Its ledger expiration is awaiting posting.</p>}
      {!blocked && <div className="credit-links">{expireAllowed && <button className="secondary-button" disabled={busy || settling} onClick={() => { setConfirm('expire'); setError(''); }}>Expire Credit</button>}{revokeAllowed && <button className="secondary-button" disabled={busy || settling} onClick={() => { setConfirm('revoke'); setError(''); }}>Revoke Credit</button>}</div>}
      {confirm && !blocked && <form className="management-form credit-confirm" aria-label="Confirm credit action" onSubmit={e => { e.preventDefault(); void save(); }} noValidate><h3>{confirm === 'expire' ? 'Confirm expiration posting' : 'Confirm credit revocation'}</h3><p>This appends an immutable ledger entry. The absence and attendance remain unchanged.</p>{confirm === 'revoke' && <label>Revocation reason<textarea aria-label="Revocation reason" value={reason} maxLength={1000} disabled={busy} onChange={e => { setReason(e.target.value); setError(''); }} /></label>}<div className="credit-links"><button className="primary-button" disabled={busy || !allowed}>{busy ? 'Saving…' : confirm === 'expire' ? 'Confirm expiration' : 'Confirm revocation'}</button><button className="secondary-button" type="button" disabled={busy || settling} onClick={() => { setConfirm(null); command.current = null; setError(''); }}>Cancel</button></div></form>}
    </section><section className="panel absence-panel"><h2>Immutable ledger</h2><ol>{data.transactions.map(t => <li key={t.id}><strong>{t.transactionType}</strong> · {t.transactionType==='ACCOUNT_DEBIT'?'−1 account adjustment':t.transactionType==='DEBT_OFFSET'?'−1 earned credit · +1 debt settlement':`Quantity ${t.quantity}`} · {creditDate(t.occurredAt)}{t.reason && <p>{t.reason}</p>}{t.accountBookingId&&<Link href={`/make-up-bookings/${t.accountBookingId}`}>Completed replacement booking</Link>}{t.settlesDebitId&&<p>Settles ledger adjustment {t.settlesDebitId}.</p>}</li>)}</ol></section><StudentCreditBalance studentId={data.studentId} /></>}
  </ManagementShell>;
}
