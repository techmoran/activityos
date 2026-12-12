'use client';

import React from 'react';
import { apiRequest } from '@/lib/management-api';
import { EntityAutocomplete } from './entity-autocomplete';

export type GuardianContact = { id: string; firstName: string; lastName: string; email: string | null; phone: string | null };
export type GuardianDraft = {
  existing: GuardianContact | null;
  mode: 'new' | 'existing';
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  relationship: string;
  primaryContact: boolean;
  loginEnabled: boolean;
};
export const initialGuardianDraft = (): GuardianDraft => ({
  existing: null, mode: 'new', firstName: '', lastName: '', email: '', phone: '',
  relationship: '', primaryContact: false, loginEnabled: true
});

export function guardianPayload(draft: GuardianDraft) {
  if (draft.mode === 'existing' && !draft.existing) throw new Error('Choose an existing guardian from the results.');
  if (draft.mode === 'new' && (!draft.firstName.trim() || !draft.lastName.trim())) throw new Error('Enter the guardian’s first and last name.');
  const email = draft.mode === 'existing' ? draft.existing?.email : draft.email.trim();
  if (draft.loginEnabled && !email) throw new Error('An email is required for parent portal login.');
  if (!draft.relationship.trim()) throw new Error('Enter the guardian’s relationship to the student.');
  return {
    ...(draft.mode === 'existing' ? { guardianId: draft.existing!.id } : {
      firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), email: email || null, phone: draft.phone.trim() || null
    }), relationship: draft.relationship.trim(), primaryContact: draft.primaryContact, loginEnabled: draft.loginEnabled
  };
}

async function loadGuardians(search: string, page: number, signal: AbortSignal) {
  const query = new URLSearchParams({ search, page: String(page) });
  const data = await apiRequest<{ guardians: GuardianContact[]; hasNext: boolean }>('/families?' + query, { signal });
  return { data: data.guardians, pagination: {
    page, pageSize: 25, totalPages: page + Number(data.hasNext), totalRecords: (page - 1) * 25 + data.guardians.length + Number(data.hasNext)
  } };
}

const guardianLabel = (item: GuardianContact) => [item.firstName + ' ' + item.lastName, item.email].filter(Boolean).join(' · ');

export function GuardianContactFields({ value, onChange }: {
  value: { firstName: string; lastName: string; email: string; phone: string };
  onChange: (patch: Partial<Pick<GuardianDraft, 'firstName' | 'lastName' | 'email' | 'phone'>>) => void;
}) {
  return <>
    <div className="form-grid">
      <label>Guardian first name<input value={value.firstName} onChange={e => onChange({ firstName: e.target.value })} maxLength={100} required /></label>
      <label>Guardian last name<input value={value.lastName} onChange={e => onChange({ lastName: e.target.value })} maxLength={100} required /></label>
    </div>
    <div className="form-grid">
      <label>Guardian email<input type="email" value={value.email} onChange={e => onChange({ email: e.target.value })} maxLength={254} /></label>
      <label>Guardian phone<input type="tel" value={value.phone} onChange={e => onChange({ phone: e.target.value })} maxLength={30} /></label>
    </div>
  </>;
}

type Relationship = Pick<GuardianDraft, 'relationship' | 'loginEnabled' | 'primaryContact'>;
export function GuardianRelationshipFields({ value, onChange,toggles=false }: {toggles?:boolean; value: Relationship; onChange: (update: Partial<Relationship>) => void }) {
  return <>
    <label>Relationship<input value={value.relationship} onChange={e => onChange({ relationship: e.target.value })} placeholder="e.g. Parent" maxLength={80} required /></label>
    {toggles?<div className="family-editor-toggles">{([{key:'primaryContact',label:'Primary contact'},{key:'loginEnabled',label:'Allow Parent Portal Login'}] as const).map(({key,label})=><div className="family-draft-toggle" key={key}><span>{label}</span><button type="button" role="switch" aria-label={label} aria-checked={value[key]} className="notification-switch" onClick={()=>onChange({[key]:!value[key]})}><span/></button></div>)}</div>:<>
    <label className="scheduling-checkbox"><input type="checkbox" checked={value.primaryContact} onChange={e => onChange({ primaryContact: e.target.checked })} /> Primary contact</label>
    <label className="scheduling-checkbox"><input type="checkbox" checked={value.loginEnabled} onChange={e => onChange({ loginEnabled: e.target.checked })} /> Allow Parent Portal Login</label>
    </>}
    {value.loginEnabled && <p>Portal login requires an email. Invitations are queued when you save.</p>}
  </>;
}

export function GuardianFields({ draft, onChange,toggles=false }: {toggles?:boolean; draft: GuardianDraft; onChange: (patch: Partial<GuardianDraft>) => void }) {
  return <>
    <label>Guardian record<select value={draft.mode} onChange={e => onChange({ mode: e.target.value === 'existing' ? 'existing' : 'new' })}>
      <option value="new">Create guardian</option><option value="existing">Link existing guardian</option>
    </select></label>
    {draft.mode === 'new' ? <GuardianContactFields value={draft} onChange={onChange} /> :
      <EntityAutocomplete label="Find guardian" value={draft.existing} getLabel={guardianLabel} loadOptions={loadGuardians}
        onChange={existing => onChange({ existing })} required />}
    <GuardianRelationshipFields toggles={toggles} value={draft} onChange={onChange} />
  </>;
}
