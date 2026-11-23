'use client';
import type {AdminApproval} from './admin-approval-fields';

import React, { useEffect, useRef, useState } from 'react';
import { creditError } from '@/lib/credit-api';
import { ApiError, apiRequest, jsonBody, type PaginationMetadata } from '@/lib/management-api';
import { policyDate, validPolicyBoundary, type PolicyPreview, type PolicyRule, type PolicyVersion } from '@/lib/policy-api';
import { DirectoryPagination } from './directory-pagination';
import { PolicySummary } from './policy-summary';
import { OrganizationPolicyPanel } from './organization-policy-panel';

type Pending = { path: string; body: Record<string, unknown>; description: string };
function GroupCreditPolicyPanel({ groupId, timezone, initiallyOpen = false,approval }: { groupId?: string; timezone?: string; initiallyOpen?: boolean;approval?:AdminApproval }) {
  const [open, setOpen] = useState(initiallyOpen), [items, setItems] = useState<PolicyVersion[]>([]), [pagination, setPagination] = useState<PaginationMetadata | null>(null);
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState<10 | 25 | 50>(25), [refresh, setRefresh] = useState(0);
  const [current, setCurrent] = useState<PolicyRule | null>(null), [source, setSource] = useState('ORGANIZATION'), [asOf, setAsOf] = useState(''), [future, setFuture] = useState<PolicyVersion[]>([]), [latestId, setLatestId] = useState<string | null>(null);
  const [zone, setZone] = useState(timezone), [error, setError] = useState(''), [success, setSuccess] = useState(''), [busy, setBusy] = useState(false), [ready, setReady] = useState(false), [blocked, setBlocked] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState(''), [enabled, setEnabled] = useState(false), [notice, setNotice] = useState(24), [reason, setReason] = useState(''), [pending, setPending] = useState<Pending | null>(null);
  const lock = useRef(false), command = useRef<AbortController | null>(null);
  const base = groupId ? `/class-groups/${groupId}/credit-policy` : '/organization/credit-policy';
  useEffect(() => () => command.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    // Fetch the latest page separately when viewing history: optimistic concurrency always
    // references the last pending transition, never the last record on a historical page.
    const read = <T,>(path: string) => apiRequest<T>(path, { signal: abort.signal });
    Promise.all([
      read<{ items: PolicyVersion[]; pagination: PaginationMetadata }>(`${base}-versions?page=${page}&pageSize=${pageSize}`),
      read<PolicyPreview & { current?: PolicyRule | null; upcoming?: PolicyVersion[] }>(base),
      groupId && page !== 1 ? read<{ items: PolicyVersion[] }>(`${base}-versions?page=1&pageSize=25`) : Promise.resolve(null),
      timezone ? Promise.resolve({ timezone }) : read<{ timezone: string }>('/organization')
    ]).then(([history, effective, latest, org]) => {
      if (abort.signal.aborted) return;
      if (!Array.isArray(history?.items) || !history.pagination) throw new Error('Policy history response is unavailable. A compatible backend is required.');
      setItems(history.items); setPagination(history.pagination); setCurrent(groupId ? effective.resolvedPolicy : effective.current ?? null);
      setSource(groupId ? effective.source : 'ORGANIZATION'); setAsOf(effective.asOf); setFuture(groupId ? (latest ?? history).items.filter(p => Date.parse(p.effectiveFrom) > Date.parse(effective.asOf)) : effective.upcoming ?? []); setZone(org.timezone);
      setLatestId((latest ?? history).items[0]?.id ?? null); setReady(true); setError('');
      if (history.pagination.page !== page) setPage(history.pagination.page);
    }).catch(cause => { if (!abort.signal.aborted) { setError(creditError(cause)); setReady(false); } });
    return () => abort.abort();
  }, [open, page, pageSize, refresh, base, groupId, timezone]);
  function review(mode: 'OVERRIDE' | 'INHERIT' | 'LEGACY', policyId?: string) {
    setError(''); setSuccess('');
    if (mode !== 'LEGACY' && (!validPolicyBoundary(effectiveFrom) || mode === 'OVERRIDE' && (!Number.isInteger(notice) || notice < 0 || notice > 8760))) { setError('Enter a valid future ISO timestamp with Z or an explicit timezone offset, and notice hours from 0 to 8760.'); return; }
    if(approval&&(!approval.operatorName.trim()||!approval.approvalReference.trim())){setError('Enter recorded operator and approval reference.');return;}
    if ((groupId || mode === 'LEGACY') && !reason.trim()) { setError('Enter a reason for this policy transition.'); return; }
    const rules = { ...approval,effectiveFrom, minimumNoticeHours: notice, eligibleAbsenceStatuses: ['ABSENT', 'EXCUSED'], creditsEnabled: enabled, creditQuantity: 1, creditLifetimeDays: 30 };
    setPending(mode === 'LEGACY' ? { path: `${base}-versions/${policyId}/legacy-approval`, body: { reason: reason.trim() }, description: 'Approve this exact legacy policy. This explicitly changes credit approval for absences attached to that legacy version.' } : groupId ? {
      path: mode === 'INHERIT' ? `${base}-inheritance` : `${base}-versions`, body: { ...(mode === 'OVERRIDE' ? rules : { effectiveFrom,...approval }), expectedLatestVersionId: latestId, idempotencyKey: crypto.randomUUID(), reason: reason.trim() },
      description: mode === 'INHERIT' ? 'Return to Organization Default. No override rule will be copied; the organization policy effective at future notice time will apply.' : `Class Group Override: credits ${enabled ? 'enabled' : 'disabled'}, ${notice} hours notice. Later organization changes will not change this override.`
    } : { path: `${base}-versions`, body: rules, description: `Organization Default: credits ${enabled ? 'enabled' : 'disabled'}, ${notice} hours notice. Inheriting groups will use this default; explicit group overrides remain unchanged.` });
  }
  async function save() {
    if (!pending || lock.current || !ready || blocked) return;
    if (pending.body.effectiveFrom && !validPolicyBoundary(String(pending.body.effectiveFrom))) { setError('The effective timestamp must still be in the future. Return to editing and choose a later instant.'); return; }
    lock.current = true; setBusy(true); setError(''); const abort = new AbortController(); command.current = abort;
    try {
      await apiRequest(pending.path, { method: 'POST', ...jsonBody(pending.body), signal: abort.signal });
      if (!abort.signal.aborted) { setSuccess('Policy change saved. Future versions activate only at their effective timestamp.'); setPending(null); setEffectiveFrom(''); setRefresh(n => n + 1); }
    } catch (cause) { if (!abort.signal.aborted) { setError(creditError(cause)); if (cause instanceof ApiError && [403, 503].includes(cause.status ?? 0)) setBlocked(true); } }
    finally { lock.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <section className="panel absence-panel policy-panel">
    {!initiallyOpen && <button className="secondary-button" aria-expanded={open} onClick={() => setOpen(v => !v)}>Credit policy administration</button>}
    {open && <><h2>Absence &amp; Make-up Policy</h2><p>Local pilot administration. Policy selection uses server-recorded absence notice time. Policy changes do not retroactively modify recorded absences or existing credits.</p>
      <p>Timezone: {zone ?? 'Loading organization timezone…'}</p><button className="secondary-button" disabled={busy} onClick={() => { setReady(false); setPending(null); setBlocked(false); setRefresh(n => n + 1); }}>Refresh policies</button>
      {error && <p role="alert">{error}</p>}{success && <p role="status">{success}</p>}
      {!ready && !error && <p role="status">Loading credit policies…</p>}
      {ready && <><h3>Current effective policy</h3><PolicySummary policy={current} source={source} timeZone={zone} />{asOf && <small>As of {policyDate(asOf, zone)}</small>}
        <h3>Scheduled future changes</h3>{future.map(p => <p key={p.id}>Scheduled · Version {p.version} · {p.mode === 'INHERIT' ? 'Return to Organization Default' : groupId ? 'Class Group Override' : 'Organization Default'} · {policyDate(p.effectiveFrom, zone)}</p>)}
        {!future.length && <p>No scheduled future changes in this summary.</p>}
      </>}
      <form className="management-form" onSubmit={e => { e.preventDefault(); review('OVERRIDE'); }} noValidate>
        <h3>{groupId ? 'Schedule a Class Group Override' : 'Create a future policy version'}</h3>
        <label>Effective timestamp<input value={effectiveFrom} disabled={busy || !ready || blocked || !!pending} onChange={e => setEffectiveFrom(e.target.value)} placeholder="2030-01-01T00:00:00-08:00" /></label>
        <small>Use seconds and an explicit UTC offset or Z. Preview is shown in {zone ?? 'the organization timezone'}; the server validates the effective instant.</small>
        <label>Minimum notice hours<input type="number" min={0} max={8760} value={notice} disabled={busy || !ready || blocked || !!pending} onChange={e => setNotice(Number(e.target.value))} /></label>
        <label className="policy-enable-row"><input type="checkbox" checked={enabled} disabled={busy || !ready || blocked || !!pending} onChange={e => setEnabled(e.target.checked)} />Enable credits in this future version</label>
        <p>One credit. Notice-based entitlement: 30 calendar days after original class end. Legacy attendance-verified credits retain their existing expiry.</p>
        {(groupId || items.some(p => p.creditsEnabled === null && !p.legacyCreditApproval)) && <label>{groupId ? 'Policy change reason' : 'Legacy approval reason'}<textarea value={reason} disabled={busy || !ready || blocked || !!pending} maxLength={1000} onChange={e => setReason(e.target.value)} /></label>}
        <div className="modal-actions"><button className="primary-button" disabled={busy || !ready || blocked || !!pending}>{groupId ? 'Review Class Group override' : 'Create future policy version'}</button>{groupId && <button type="button" className="secondary-button" disabled={busy || !ready || blocked || !!pending || !latestId} onClick={() => review('INHERIT')}>Schedule return to inheritance</button>}</div>
      </form>
      {pending && <section className="policy-confirmation" role="region" aria-label="Review policy change"><h3>Review policy change</h3><p>{pending.description}</p>{pending.body.effectiveFrom ? <p>Effective: {policyDate(String(pending.body.effectiveFrom), zone)}</p> : null}<p>Existing absence policy associations and issued credits remain unchanged by future versions.</p><div className="modal-actions"><button className="primary-button" disabled={busy || blocked} onClick={() => void save()}>{busy ? 'Saving…' : 'Confirm policy change'}</button><button className="secondary-button" disabled={busy} onClick={() => setPending(null)}>Back to editing</button></div></section>}
      <h3>Policy version history</h3>{ready && items.length === 0 && <p>{groupId ? 'No Class Group overrides or transitions. This group inherits Organization Default.' : 'No policy versions have been created.'}</p>}
      {items.map(p => <article className="policy-history-entry" key={p.id}><h4>Policy version {p.version} {p.mode === 'INHERIT' ? '· Return to inheritance' : ''}</h4><p>{Date.parse(p.effectiveFrom) > Date.parse(asOf) ? 'Scheduled' : p.effectiveTo && Date.parse(p.effectiveTo) <= Date.parse(asOf) ? 'Historical' : 'Effective'} · {policyDate(p.effectiveFrom, zone)} – {p.effectiveTo ? policyDate(p.effectiveTo, zone) : 'open-ended'}</p>{p.mode !== 'INHERIT' && <><p>Notice: {p.minimumNoticeHours} hours</p><p>{p.creditsEnabled === null ? p.legacyCreditApproval ? `Legacy approved: ${p.legacyCreditApproval.reason}` : 'Legacy credit rules unconfirmed' : p.creditsEnabled ? 'Credits enabled' : 'Credits disabled'}</p></>}{!groupId && p.creditsEnabled === null && !p.legacyCreditApproval && <button className="secondary-button" disabled={busy || !ready || blocked || !!pending} onClick={() => review('LEGACY', p.id)}>Approve legacy policy version {p.version}</button>}</article>)}
      {pagination && <DirectoryPagination pagination={pagination} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />}
    </>}
  </section>;
}

export function ClassGroupPolicySection({ groupId, timezone }: { groupId: string; timezone: string }) {
  const [open, setOpen] = useState(false);
  return <details className="panel workspace-section workspace-policies" id="policies" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span className="workspace-section-title">Policies</span><span className="workspace-section-meta">Absence &amp; Make-up Policy · Inherit or override</span></summary>
    {open && <div className="workspace-section-body"><CreditPolicyPanel key={groupId} groupId={groupId} timezone={timezone} initiallyOpen /></div>}
  </details>;
}

// Keep the exported entry point compatible while organization editing has a single owner.
export function CreditPolicyPanel(props: {groupId?:string;timezone?:string;initiallyOpen?:boolean;approval?:AdminApproval}) {
  return props.groupId ? <GroupCreditPolicyPanel {...props}/> : <OrganizationPolicyPanel/>;
}
