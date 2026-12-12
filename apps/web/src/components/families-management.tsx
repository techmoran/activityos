'use client';

import React, { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { apiRequest, jsonBody, type PaginationMetadata } from '@/lib/management-api';
import { ManagementShell } from './management-shell';
import { GuardianContactFields, GuardianFields, GuardianRelationshipFields, guardianPayload, initialGuardianDraft, type GuardianContact } from './guardian-fields';
import {FamilyNotifications} from './family-notifications';
import {DirectoryPagination} from './directory-pagination';
import {useDirectoryQueryState} from '@/lib/directory-query-state';
import {Search,Users,Mail,Phone} from 'lucide-react';
import { LookupSelect } from './lookup-select';

type Student = { id: string; firstName: string; lastName: string };
type GuardianLink = { id: string; student: Student; relationship: string; primaryContact: boolean; loginEnabled: boolean; status: string };
type Guardian = GuardianContact & { links: GuardianLink[] };
type FamiliesResult = { guardians: Guardian[]; preview: boolean; hasNext: boolean; pagination:PaginationMetadata };

const labels: Record<string, string> = {
  CONNECTED: 'Connected', INVITATION_PENDING: 'Invitation pending', EXPIRED: 'Expired',
  DELIVERY_FAILED: 'Delivery failed', LOGIN_DISABLED: 'Login disabled', INVITATION_REVOKED: 'Invitation revoked'
};
const message = (error: unknown) => error instanceof Error ? error.message : 'The change could not be saved.';
const name = (person: Student) => person.firstName + ' ' + person.lastName;

function FamilyRecords({ studentId, initialInvitation }: { studentId?: string; initialInvitation?: 'OPEN' }) {
  const [query,updateQuery]=useDirectoryQueryState();
  const [localPage,setLocalPage]=useState(1),[localSize,setLocalSize]=useState<10|25|50>(25);
  const search=studentId?'':query.search,invitation=studentId?'':query.invitation,page=studentId?localPage:query.page,pageSize=studentId?localSize:query.pageSize;
  const setPage=(value:number)=>studentId?setLocalPage(value):updateQuery({page:value});
  const setSize=(value:10|25|50)=>{if(studentId){setLocalPage(1);setLocalSize(value)}else updateQuery({pageSize:value},true)};
  const [loading,setLoading]=useState(true);
  useEffect(()=>{if(!studentId&&initialInvitation&&!new URLSearchParams(window.location.search).has('invitation'))updateQuery({invitation:initialInvitation},true)},[studentId,initialInvitation,updateQuery]);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<FamiliesResult>();
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(initialGuardianDraft);
  const [busy, setBusy] = useState(false);
  const reload = () => {setLoading(true);setRevision(value => value + 1)};

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);setError('');
    const query = new URLSearchParams({ search, page: String(page),pageSize:String(pageSize), ...(studentId ? { studentId } : {}), ...(invitation ? {invitation} : {}) });
    apiRequest<FamiliesResult>('/families?' + query, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setData(result); setError('');if(page>Math.max(1,result.pagination.totalPages))setPage(Math.max(1,result.pagination.totalPages)); } })
      .catch(err => { if (!controller.signal.aborted) setError(message(err)); }).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return () => controller.abort();
  }, [studentId, search, page, pageSize, revision, invitation]);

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

  return <section className={studentId?'panel absence-panel family-records':'family-directory'} aria-busy={loading}>
    {studentId ? <div className="identity-panel-heading"><h2>Parents &amp; Guardians</h2>
      <button className="secondary-button" type="button" onClick={() => setAdding(value => !value)}>{adding ? 'Cancel' : 'Add guardian'}</button></div> :
      <section className="panel family-directory-toolbar"><div className="identity-panel-heading"><div><h2>Family directory</h2><p>Find guardians and manage access for their linked students.</p></div><span className="family-directory-count"><Users size={16}/>{data?.pagination.totalRecords??'—'} contacts</span></div><div className="family-directory-filters"><label className="family-directory-search"><Search size={18}/><input aria-label="Search families" type="search" maxLength={150} value={search} placeholder="Student, guardian, email or phone" onChange={e=>updateQuery({search:e.target.value},true)}/></label><label className="family-invitation-filter">Invitation status<select value={invitation} onChange={e=>updateQuery({invitation:e.target.value},true)}><option value="">All families</option><option value="OPEN">Pending or failed</option></select></label></div></section>}
    {adding && <form className="management-form family-editor" onSubmit={save}>
      <GuardianFields toggles draft={draft} onChange={patch => setDraft(old => ({ ...old, ...patch }))} />
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save guardian'}</button>
    </form>}
    {error && <p className="form-error" role="alert">{error} <button type="button" className="secondary-button" onClick={reload}>Retry</button></p>}
    {loading && <p role="status">Loading families…</p>}
    {!loading&&!error&&data?.guardians.length === 0 && <div className="panel family-empty"><Users size={28}/><h3>{studentId?'No guardians linked yet':'No matching families'}</h3><p>{studentId?'Add a guardian to manage contact details and portal access.':'Try a student name, guardian name, email or phone number.'}</p>{!studentId&&(search||invitation)&&<button type="button" className="secondary-button" onClick={()=>updateQuery({search:'',invitation:'',page:1})}>Clear filters</button>}</div>}
    {!error&&data?.guardians.map(guardian => <GuardianCard key={guardian.id} guardian={guardian} preview={data.preview}
      currentStudentId={studentId} disabled={loading} onChanged={reload} />)}
    {data&&!error&&<DirectoryPagination pagination={data.pagination} onPageChange={setPage} onPageSizeChange={setSize}/>}

  </section>;
}

function GuardianCard({ guardian, preview, currentStudentId, onChanged,disabled=false }: {
  guardian: Guardian; preview: boolean; currentStudentId?: string; disabled?:boolean; onChanged: () => void;
}) {
  const [mode, setMode] = useState<'contact' | 'student' | null>(null);
  const [contact, setContact] = useState(() => ({ firstName: guardian.firstName, lastName: guardian.lastName,
    email: guardian.email ?? '', phone: guardian.phone ?? '' }));
  const [student, setStudent] = useState('');
  const [draft, setDraft] = useState(initialGuardianDraft);
  const [link, setLink] = useState('');
  const [invitationPreview, setInvitationPreview] = useState<{ url: string; recipient: string; subject: string }>();
  const [error, setError] = useState('');
  const [success,setSuccess]=useState('');
  const [busy, setBusy] = useState(false);
  const hasPending = guardian.links.some(item => ['INVITATION_PENDING', 'DELIVERY_FAILED', 'EXPIRED', 'INVITATION_REVOKED'].includes(item.status));

  async function action(work: () => Promise<unknown>, refresh = true) {
    if (busy||disabled) return;
    setBusy(true); setError('');setSuccess('');
    try {
      await work();
      if (refresh) { setSuccess('Changes saved.');setMode(null); setLink(''); setInvitationPreview(undefined); onChanged(); }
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

  return <article className="panel family-card" aria-label={name(guardian)}>
    <div className="identity-panel-heading">
      <div className="family-card-identity"><span className="family-avatar" aria-hidden="true">{(guardian.firstName[0]??'')+(guardian.lastName[0]??'')}</span><div><h3>{name(guardian)}</h3><div className="family-contact-details">{guardian.email&&<span><Mail size={14}/>{guardian.email}</span>}{guardian.phone&&<span><Phone size={14}/>{guardian.phone}</span>}{!guardian.email&&!guardian.phone&&<span>No contact details</span>}</div></div></div>
      <button className="secondary-button" disabled={busy||disabled} onClick={() => {
        setContact({ firstName: guardian.firstName, lastName: guardian.lastName, email: guardian.email ?? '', phone: guardian.phone ?? '' });
        setMode(mode === 'contact' ? null : 'contact');
      }}>Edit contact</button>
    </div>
    <div className="family-linked-heading">Linked students <span>{guardian.links.length}</span></div>
    <ul className="family-links">
      {guardian.links.map(item => <li key={item.id}>
        <div className="family-link-row">
          <div>{currentStudentId ? <strong>{name(item.student)}</strong> : <Link href={'/students/' + item.student.id}>{name(item.student)}</Link>}
            <p>{item.relationship}{item.primaryContact&&<span className="family-primary-label">Primary contact</span>}</p></div>
          <span className={'status-pill ' + (item.status === 'CONNECTED' ? 'status-active' : 'status-inactive')}>{labels[item.status]??item.status}</span>
          <div className="family-portal-toggle"><span>Parent Portal</span><button type="button" role="switch" className="notification-switch" aria-label={'Parent Portal access for '+name(item.student)} aria-checked={item.loginEnabled} disabled={busy||disabled||(!item.loginEnabled&&!guardian.email)} onClick={()=>{
            const prompt=item.loginEnabled?'Turn off portal access for '+name(item.student)+'? This guardian will lose access to this student.':'Turn on portal access for '+name(item.student)+'? An invitation may be emailed to this guardian.';
            if(window.confirm(prompt))void action(()=>apiRequest('/guardian-relationships/'+item.id,{method:'PATCH',...jsonBody({relationship:item.relationship,primaryContact:item.primaryContact,loginEnabled:!item.loginEnabled})}));
          }}><span/></button><small>{item.loginEnabled?'On':'Off'}</small></div>
          <button className="secondary-button" disabled={busy||disabled} onClick={() => { setLink(link === item.id ? '' : item.id); setDraft(old => ({
            ...old, relationship: item.relationship, primaryContact: item.primaryContact, loginEnabled: item.loginEnabled
          })); }}>Edit relationship</button>
        </div>
        {!guardian.email&&!item.loginEnabled&&<p className="family-access-hint">Add an email address to enable Parent Portal access.</p>}
        {link === item.id && <form className="management-form family-editor" onSubmit={e => {
          e.preventDefault();
          void action(() => apiRequest('/guardian-relationships/' + item.id, { method: 'PATCH', ...jsonBody({
            relationship: draft.relationship, primaryContact: draft.primaryContact, loginEnabled: draft.loginEnabled
          }) }));
        }}>
          <GuardianRelationshipFields toggles value={draft} onChange={patch => setDraft(old => ({ ...old, ...patch }))} />
          <div className="identity-actions">
            <button type="button" className="secondary-button" disabled={busy||disabled} onClick={() => {
              if (window.confirm('Unlink this guardian and revoke their access to this student?')) {
                void action(() => apiRequest('/guardian-relationships/' + item.id, { method: 'DELETE' }));
              }
            }}>Unlink guardian</button>
            <button className="primary-button" disabled={busy||disabled}>Save relationship</button>
          </div>
        </form>}
      </li>)}
    </ul>
    <div className="family-actions">
      {!currentStudentId && <button className="secondary-button" disabled={busy||disabled} onClick={() => {
        setMode(mode === 'student' ? null : 'student'); setStudent(''); setDraft(initialGuardianDraft());
      }}>Link student</button>}
      {hasPending && <button className="secondary-button" disabled={busy||disabled} onClick={() =>
        void action(() => apiRequest('/families/' + guardian.id + '/invitation/resend', { method: 'POST' }))}>Resend invitation</button>}
      {guardian.links.some(item => ['INVITATION_PENDING', 'DELIVERY_FAILED'].includes(item.status)) &&
        <button className="secondary-button" disabled={busy||disabled} onClick={() =>
          void action(() => apiRequest('/families/' + guardian.id + '/invitation/revoke', { method: 'POST' }))}>Revoke invitation</button>}
      {preview && guardian.links.some(item => item.status === 'INVITATION_PENDING') &&
        <button className="secondary-button" disabled={busy||disabled} onClick={() => void action(async () => {
          const result = await apiRequest<{ url: string; recipient: string; subject: string }>('/families/' + guardian.id + '/invitation/preview');
          setInvitationPreview(result);
        }, false)}>Preview invitation</button>}
    </div>
    <FamilyNotifications guardianId={guardian.id} guardianName={name(guardian)} revision={guardian.links.map(item=>item.id+item.status+item.loginEnabled).join('|')}/>
    {invitationPreview && <div className="family-editor">
      <strong>{invitationPreview.subject}</strong><p>Recipient · {invitationPreview.recipient}</p>
      <a className="button-link" href={invitationPreview.url} target="_blank" rel="noreferrer">Open development invitation</a>
    </div>}
    {mode && <form className="management-form family-editor" onSubmit={save}>
      {mode === 'contact' ? <GuardianContactFields value={contact} onChange={patch => setContact(old => ({ ...old, ...patch }))} /> :
        <><LookupSelect<Student> endpoint="/students/lookup" label="Find student" value={student} onChange={setStudent} renderOption={name} required />
          <GuardianRelationshipFields toggles value={draft} onChange={patch => setDraft(old => ({ ...old, ...patch }))} /></>}
      <div className="identity-actions"><button type="button" className="secondary-button" onClick={() => setMode(null)}>Cancel</button>
        <button className="primary-button" disabled={busy||disabled}>{mode === 'contact' ? 'Save contact' : 'Link student'}</button></div>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}{success&&<p className="success-message" role="status">{success}</p>}
  </article>;
}

export function StudentGuardians({ studentId }: { studentId: string }) {
  return <FamilyRecords key={studentId} studentId={studentId} />;
}

export function FamiliesManagement({invitation}: {invitation?: 'OPEN'} = {}) {
  return <ManagementShell active="families" title="Families">
    <div className="welcome-row"><div><h1>Families</h1><p>Guardian contacts, linked students and Parent Portal access in one place.</p></div><Link className="secondary-button" href="/payments?tab=accounts">Manage billing accounts</Link></div>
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
  return <details className="panel notification-details family-policy-panel">
    <summary>Organization parent policy</summary><div className="notification-details-body">
    <p>New invitation acceptances include this policy when configured.</p>
    <form className="management-form" onSubmit={save}>
      <label>HTTPS policy URL<input name="url" type="url" required maxLength={2000} /></label>
      <label>Policy revision<input name="version" required maxLength={80} /></label>
      <button className="secondary-button">Save policy</button>
      {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
    </form></div>
  </details>;
}
