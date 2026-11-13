import React from 'react';
import { policyDate, type PolicyRule } from '@/lib/policy-api';
export function PolicySummary({ policy, source, timeZone }: { policy: PolicyRule | null; source?: string; timeZone?: string }) {
  if (!policy) return <p>No effective policy is configured at this instant.</p>;
  return <dl className="absence-evidence"><dt>Policy source</dt><dd>{(source ?? policy.scope) === 'CLASS_GROUP' ? 'Class Group Override' : 'Organization Default'}</dd><dt>Make-up credits</dt><dd>{policy.creditsEnabled === undefined ? 'Credit configuration not supplied' : policy.creditsEnabled === null ? 'Legacy credit rules unconfirmed' : policy.creditsEnabled ? 'Credits enabled' : 'Credits disabled'}</dd><dt>Minimum notice</dt><dd>{policy.minimumNoticeHours} hours</dd><dt>Policy version</dt><dd>Version {policy.version}</dd><dt>Effective from</dt><dd>{policyDate(policy.effectiveFrom, timeZone)}</dd>{policy.effectiveTo && <><dt>Effective until (exclusive)</dt><dd>{policyDate(policy.effectiveTo, timeZone)}</dd></>}</dl>;
}
