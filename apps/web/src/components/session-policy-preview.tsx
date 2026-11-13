'use client';
import React, { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/management-api';
import { creditError } from '@/lib/credit-api';
import type { PolicyPreview } from '@/lib/policy-api';
import { PolicySummary } from './policy-summary';
export function SessionPolicyPreview({ sessionId, groupId, timezone }: { sessionId?: string; groupId: string; timezone: string }) {
  const [value, setValue] = useState<PolicyPreview | null>(null), [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<PolicyPreview>(sessionId ? `/class-sessions/${sessionId}/credit-policy` : `/class-groups/${groupId}/credit-policy`, { signal: abort.signal }).then(data => { if (!abort.signal.aborted) setValue(data); }).catch(cause => { if (!abort.signal.aborted) setError(creditError(cause)); });
    return () => abort.abort();
  }, [sessionId, groupId]);
  return <section className="policy-preview"><h3>Absence &amp; Make-up Policy</h3><p>Policy for an absence recorded now. Informational only; an already-recorded absence retains its original policy version.</p>{error ? <p role="alert">{error}</p> : !value ? <p role="status">Loading policy…</p> : <PolicySummary policy={value.resolvedPolicy} source={value.source} timeZone={timezone} />}</section>;
}
