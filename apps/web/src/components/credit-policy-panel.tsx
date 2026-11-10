'use client';
import React, { useEffect, useRef, useState } from 'react';
import { creditError } from '@/lib/credit-api';
import { ApiError, apiRequest, jsonBody } from '@/lib/management-api';
import { DirectoryPagination } from './directory-pagination';
import type { PaginationMetadata } from '@/lib/management-api';

type Policy = { id: string; version: number; effectiveFrom: string; effectiveTo: string | null; minimumNoticeHours: number; creditsEnabled: boolean | null; legacyCreditApproval: { id: string; reason: string; approvedAt: string } | null };
export function CreditPolicyPanel() {
  const [open, setOpen] = useState(false), [items, setItems] = useState<Policy[]>([]), [pagination, setPagination] = useState<PaginationMetadata | null>(null), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<10 | 25 | 50>(25), [refresh, setRefresh] = useState(0);
  const [error, setError] = useState(''), [success, setSuccess] = useState(''), [busy, setBusy] = useState(false), [effectiveFrom, setEffectiveFrom] = useState(''), [enabled, setEnabled] = useState(false), [notice, setNotice] = useState(24), [reason, setReason] = useState('');
  const [ready, setReady] = useState(false), [blocked, setBlocked] = useState(false);
  const lock = useRef(false), command = useRef<AbortController | null>(null);
  useEffect(() => () => command.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    apiRequest<{ items: Policy[]; pagination: PaginationMetadata }>(`/organization/credit-policy-versions?page=${page}&pageSize=${pageSize}`, { signal: abort.signal }).then(data => { if (!abort.signal.aborted) { setReady(true); setItems(data.items); setPagination(data.pagination); setError(''); if (data.pagination.page !== page) setPage(data.pagination.page); } }).catch(cause => { if (!abort.signal.aborted) { setError(creditError(cause)); setReady(false); } });
    return () => abort.abort();
  }, [open, page, pageSize, refresh]);
  async function save(policyId?: string) {
    if (lock.current || !ready || blocked) return;
    if (policyId ? !reason.trim() : !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(effectiveFrom) || !Number.isInteger(notice) || notice < 0 || notice > 8760) { setError(policyId ? 'Enter a reason for approving this exact legacy policy.' : 'Enter a future ISO timestamp with timezone and valid notice hours.'); return; }
    lock.current = true; setBusy(true); setError(''); setSuccess(''); const abort = new AbortController(); command.current = abort;
    try {
      await apiRequest(policyId ? `/organization/credit-policy-versions/${policyId}/legacy-approval` : '/organization/credit-policy-versions', { method: 'POST', ...jsonBody(policyId ? { reason: reason.trim() } : { effectiveFrom, minimumNoticeHours: notice, eligibleAbsenceStatuses: ['ABSENT', 'EXCUSED'], creditsEnabled: enabled, creditQuantity: 1, creditLifetimeDays: 30 }), signal: abort.signal });
      if (!abort.signal.aborted) { setSuccess(policyId ? 'Legacy policy approval recorded.' : 'Future policy version created.'); if (!policyId) { setEnabled(false); setEffectiveFrom(''); } setRefresh(n => n + 1); }
    } catch (cause) { if (!abort.signal.aborted) { setError(creditError(cause)); if (cause instanceof ApiError && [403,503].includes(cause.status ?? 0)) setBlocked(true); } }
    finally { lock.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <section className="panel absence-panel"><button className="secondary-button" aria-expanded={open} onClick={() => setOpen(v => !v)}>Credit policy administration</button>{open && <>
    <h2>Credit policy versions</h2><p>Local development administration; no authenticated administrator is available. Production mutations are blocked.</p>
    {error && <p role="alert">{error}</p>}{success && <p role="status">{success}</p>}
    {!ready && !error && <p role="status">Loading credit policies…</p>}
    <p>New policy versions default to credits disabled. Legacy approval applies only to the selected version.</p>
    <form className="management-form" onSubmit={e => { e.preventDefault(); void save(); }} noValidate>
      <label>Effective timestamp<input value={effectiveFrom} disabled={busy || !ready || blocked} onChange={e => setEffectiveFrom(e.target.value)} placeholder="2030-01-01T00:00:00Z" /></label>
      <label>Minimum notice hours<input type="number" min={0} max={8760} value={notice} disabled={busy || !ready || blocked} onChange={e => setNotice(Number(e.target.value))} /></label>
      <label><input type="checkbox" checked={enabled} disabled={busy || !ready || blocked} onChange={e => setEnabled(e.target.checked)} />Enable credits in this future version</label>
      <p>1 credit · 720 elapsed hours · ABSENT or EXCUSED. Existing absence policies remain unchanged.</p><button className="primary-button" disabled={busy || !ready || blocked}>Create future policy version</button>
    </form>
    <label>Legacy approval reason<textarea value={reason} disabled={busy || !ready || blocked} maxLength={1000} onChange={e => setReason(e.target.value)} /></label>
    {items.map(policy => <article key={policy.id}><h3>Policy version {policy.version}</h3><p>{policy.effectiveFrom} – {policy.effectiveTo ?? 'open-ended'} · Notice: {policy.minimumNoticeHours} hours</p><p>{policy.creditsEnabled === null ? policy.legacyCreditApproval ? `Legacy approved: ${policy.legacyCreditApproval.reason}` : 'Legacy credit rules unconfirmed' : policy.creditsEnabled ? 'Credits enabled' : 'Credits disabled'}</p>{policy.creditsEnabled === null && !policy.legacyCreditApproval && <button className="secondary-button" disabled={busy || !ready || blocked} onClick={() => void save(policy.id)}>Approve legacy policy version {policy.version}</button>}</article>)}
    {pagination && <DirectoryPagination pagination={pagination} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />}
  </>}</section>;
}
