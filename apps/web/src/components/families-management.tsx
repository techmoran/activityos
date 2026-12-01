'use client';

import React, { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { apiRequest, jsonBody } from '@/lib/management-api';
import { ManagementShell } from './management-shell';
import { GuardianContactFields, GuardianFields, GuardianRelationshipFields, guardianPayload, initialGuardianDraft, type GuardianContact } from './guardian-fields';
import { LookupSelect } from './lookup-select';

type Student = { id: string; firstName: string; lastName: string };
type GuardianLink = { id: string; student: Student; relationship: string; primaryContact: boolean; loginEnabled: boolean; status: string };
type Guardian = GuardianContact & { links: GuardianLink[] };
type FamiliesResult = { guardians: Guardian[]; preview: boolean; hasNext: boolean };

const labels: Record<string, string> = {
  CONNECTED: 'Connected', INVITATION_PENDING: 'Invitation pending', EXPIRED: 'Expired',
  DELIVERY_FAILED: 'Delivery failed', LOGIN_DISABLED: 'Login disabled', INVITATION_REVOKED: 'Invitation revoked'
};
const message = (error: unknown) => error instanceof Error ? error.message : 'The change could not be saved.';
const name = (person: Student) => person.firstName + ' ' + person.lastName;

function FamilyRecords({ studentId, initialInvitation }: { studentId?: string; initialInvitation?: 'OPEN' }) {
  const [search, setSearch] = useState('');
  const [invitation, setInvitation] = useState(initialInvitation ?? '');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<FamiliesResult>();
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(initialGuardianDraft);
  const [busy, setBusy] = useState(false);
  const reload = () => setRevision(value => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ search, page: String(page), ...(studentId ? { studentId } : {}), ...(invitation ? {invitation} : {}) });
    apiRequest<FamiliesResult>('/families?' + query, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setData(result); setError(''); } })
      .catch(err => { if (!controller.signal.aborted) setError(message(err)); });
    return () => controller.abort();
  }, [studentId, search, page, revision, invitation]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/students/' + studentId + '/guardians', { method: 'POST', ...jsonBody(guardianPayload(draft)) });
      setAdding(false); setDraft(initialGuardianDraft()); reload();
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }

  return <section className="panel absence-panel family-records">
    {studentId ? <div className="identity-panel-heading"><h2>Parents &amp; Guardians</h2>
      <button className="secondary-button" type="button" onClick={() => setAdding(value => !value)}>{adding ? 'Cancel' : 'Add guardian'}</button></div> :
      <div className="management-form"><label>Search families<input type="search" value={search}
        placeholder="Search by name, email, or phone" onChange={e => { setSearch(e.target.value); setPage(1); }} /></label><label>Invitations<select value={invitation} onChange={e=>{setInvitation(e.target.value);setPage(1);}}><option value="">All families</option><option value="OPEN">Pending or failed</option></select></label></div>}
    {adding && <form className="management-form family-editor" onSubmit={save}>
      <GuardianFields draft={draft} onChange={patch => setDraft(old => ({ ...old, ...patch }))} />
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save guardian'}</button>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!data && !error && <p role="status">Loading guardians…</p>}
    {data?.guardians.length === 0 && <p>{studentId ? 'No guardians linked to this student.' : 'No guardians found.'}</p>}
    {data?.guardians.map(guardian => <GuardianCard key={guardian.id} guardian={guardian} preview={data.preview}
      currentStudentId={studentId} onChanged={reload} />)}
    {(page > 1 || data?.hasNext) && <div className="identity-actions">
      <button className="secondary-button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button>
      <button className="secondary-button" disabled={!data?.hasNext} onClick={() => setPage(value => value + 1)}>Next</button>
    </div>}
  </section>;
}

function GuardianCard({ guardian, preview, currentStudentId, onChanged }: {
  guardian: Guardian; preview: boolean; currentStudentId?: string; onChanged: () => void;
}) {
  const [mode, setMode] = useState<'contact' | 'student' | null>(null);
  const [contact, setContact] = useState(() => ({ firstName: guardian.firstName, lastName: guardian.lastName,
    email: guardian.email ?? '', phone: guardian.phone ?? '' }));
  const [student, setStudent] = useState('');
  const [draft, setDraft] = useState(initialGuardianDraft);
  const [link, setLink] = useState('');
  const [invitationPreview, setInvitationPreview] = useState<{ url: string; recipient: string; subject: string }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const hasPending = guardian.links.some(item => ['INVITATION_PENDING', 'DELIVERY_FAILED', 'EXPIRED', 'INVITATION_REVOKED'].includes(item.status));

  async function action(work: () => Promise<unknown>, refresh = true) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await work();
      if (refresh) { setMode(null); setLink(''); setInvitationPreview(undefined); onChanged(); }
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (mode === 'contact') {
      await action(() => apiRequest('/families/' + guardian.id, { method: 'PATCH',
        ...jsonBody({ ...contact, email: contact.email.trim() || null, phone: contact.phone.trim() || null }) }));
    } else if (student) {
      await action(() => apiRequest('/students/' + student + '/guardians', {
        method: 'POST', ...jsonBody(guardianPayload({ ...draft, mode: 'existing', existing: guardian }))
      }));
    }
  }

  return <article className="family-card">
    <div className="identity-panel-heading">
      <div><h3>{name(guardian)}</h3><p>{[guardian.email, guardian.phone].filter(Boolean).join(' · ') || 'No contact details'}</p></div>
      <button className="secondary-button" onClick={() => {
        setContact({ firstName: guardian.firstName, lastName: guardian.lastName, email: guardian.email ?? '', phone: guardian.phone ?? '' });
        setMode(mode === 'contact' ? null : 'contact');
      }}>Edit contact</button>
    </div>
    <ul className="family-links">
      {guardian.links.map(item => <li key={item.id}>
        <div className="family-link-row">
          <div>{currentStudentId ? <strong>{name(item.student)}</strong> : <Link href={'/students/' + item.student.id}>{name(item.student)}</Link>}
            <p>{item.relationship}{item.primaryContact ? ' · Primary contact' : ''}</p></div>
          <span className={'status-pill ' + (item.status === 'CONNECTED' ? 'status-active' : 'status-inactive')}>{labels[item.status]}</span>
          <button className="secondary-button" onClick={() => { setLink(link === item.id ? '' : item.id); setDraft(old => ({
            ...old, relationship: item.relationship, primaryContact: item.primaryContact, loginEnabled: item.loginEnabled
          })); }}>Edit relationship</button>
        </div>
        {link === item.id && <form className="management-form family-editor" onSubmit={e => {
          e.preventDefault();
          void action(() => apiRequest('/guardian-relationships/' + item.id, { method: 'PATCH', ...jsonBody({
            relationship: draft.relationship, primaryContact: draft.primaryContact, loginEnabled: draft.loginEnabled
          }) }));
        }}>
          <GuardianRelationshipFields value={draft} onChange={patch => setDraft(old => ({ ...old, ...patch }))} />
          <div className="identity-actions">
            <button type="button" className="secondary-button" disabled={busy} onClick={() => {
              if (window.confirm('Unlink this guardian and revoke their access to this student?')) {
                void action(() => apiRequest('/guardian-relationships/' + item.id, { method: 'DELETE' }));
              }
            }}>Unlink guardian</button>
            <button className="primary-button" disabled={busy}>Save relationship</button>
          </div>
        </form>}
      </li>)}
    </ul>
    <div className="family-actions">
      {!currentStudentId && <button className="secondary-button" onClick={() => {
        setMode(mode === 'student' ? null : 'student'); setStudent(''); setDraft(initialGuardianDraft());
      }}>Link student</button>}
      {hasPending && <button className="secondary-button" disabled={busy} onClick={() =>
        void action(() => apiRequest('/families/' + guardian.id + '/invitation/resend', { method: 'POST' }))}>Resend invitation</button>}
      {guardian.links.some(item => ['INVITATION_PENDING', 'DELIVERY_FAILED'].includes(item.status)) &&
        <button className="secondary-button" disabled={busy} onClick={() =>
          void action(() => apiRequest('/families/' + guardian.id + '/invitation/revoke', { method: 'POST' }))}>Revoke invitation</button>}
      {preview && guardian.links.some(item => item.status === 'INVITATION_PENDING') &&
        <button className="secondary-button" disabled={busy} onClick={() => void action(async () => {
          const result = await apiRequest<{ url: string; recipient: string; subject: string }>('/families/' + guardian.id + '/invitation/preview');
          setInvitationPreview(result);
        }, false)}>Preview invitation</button>}
    </div>
    {invitationPreview && <div className="family-editor">
      <strong>{invitationPreview.subject}</strong><p>Recipient · {invitationPreview.recipient}</p>
      <a className="button-link" href={invitationPreview.url} target="_blank" rel="noreferrer">Open development invitation</a>
    </div>}
    {mode && <form className="management-form family-editor" onSubmit={save}>
      {mode === 'contact' ? <GuardianContactFields value={contact} onChange={patch => setContact(old => ({ ...old, ...patch }))} /> :
        <><LookupSelect<Student> endpoint="/students/lookup" label="Find student" value={student} onChange={setStudent} renderOption={name} required />
          <GuardianRelationshipFields value={draft} onChange={patch => setDraft(old => ({ ...old, ...patch }))} /></>}
      <div className="identity-actions"><button type="button" className="secondary-button" onClick={() => setMode(null)}>Cancel</button>
        <button className="primary-button" disabled={busy}>{mode === 'contact' ? 'Save contact' : 'Link student'}</button></div>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </article>;
}

export function StudentGuardians({ studentId }: { studentId: string }) {
  return <FamilyRecords key={studentId} studentId={studentId} />;
}

export function FamiliesManagement({invitation}: {invitation?: 'OPEN'} = {}) {
  return <ManagementShell active="families" title="Families">
    <div className="welcome-row"><div><h1>Families</h1><p>Manage guardian contacts and student portal access.</p></div><Link className="secondary-button" href="/payments?tab=accounts">Manage billing accounts</Link></div>
    <FamilyRecords key={invitation ?? 'all'} initialInvitation={invitation}/>
    <OrganizationGuardianPolicy />
  </ManagementShell>;
}

function OrganizationGuardianPolicy() {
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setStatus('');
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest('/organization/guardian-policy', { method: 'PUT', ...jsonBody({ url: form.get('url'), version: form.get('version') }) });
      setStatus('Parent policy saved.');
    } catch (err) { setError(message(err)); }
  }
  return <details className="panel absence-panel">
    <summary>Organization parent policy</summary>
    <p>New invitation acceptances include this policy when configured.</p>
    <form className="management-form" onSubmit={save}>
      <label>HTTPS policy URL<input name="url" type="url" required maxLength={2000} /></label>
      <label>Policy revision<input name="version" required maxLength={80} /></label>
      <button className="secondary-button">Save policy</button>
      {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
    </form>
  </details>;
}
