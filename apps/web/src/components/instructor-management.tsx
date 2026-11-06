'use client';

import React from 'react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Check, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { validateStudentInput } from '@activityos/student-validation';
import { ApiError, apiRequest, apiRequestPaginated, Instructor, jsonBody, PaginationMetadata } from '@/lib/management-api';
import { ManagementShell } from './management-shell';
import { useDirectoryQueryState } from '@/lib/directory-query-state';
import { DirectoryPagination } from './directory-pagination';

function errorText(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.'; }

export function InstructorDirectory() {
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [query, updateQuery] = useDirectoryQueryState({ status: 'ACTIVE', sortBy: 'lastName' });
  const { search, status, page, pageSize, sortBy, sortOrder } = query;
  const [pagination, setPagination] = useState<PaginationMetadata>({ page, pageSize, totalRecords: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Instructor | null | undefined>(undefined);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ status });
      if (search.trim()) params.set('search', search.trim());
      params.set('page', String(page)); params.set('pageSize', String(pageSize)); params.set('sortBy', sortBy || 'lastName'); params.set('sortOrder', sortOrder);
      const result = await apiRequestPaginated<Instructor>(`/instructors?${params}`);
      setInstructors(result.data); setPagination(result.pagination);
      if (page > Math.max(1, result.pagination.totalPages)) updateQuery({ page: Math.max(1, result.pagination.totalPages) });
    } catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }, [search, status, page, pageSize, sortBy, sortOrder, updateQuery]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ status });
    if (search.trim()) params.set('search', search.trim());
    params.set('page', String(page)); params.set('pageSize', String(pageSize)); params.set('sortBy', sortBy || 'lastName'); params.set('sortOrder', sortOrder);
    const timer = window.setTimeout(() => apiRequestPaginated<Instructor>(`/instructors?${params}`).then((result) => {
      if (active) { setInstructors(result.data); setPagination(result.pagination); setError(''); if (page > Math.max(1, result.pagination.totalPages)) updateQuery({ page: Math.max(1, result.pagination.totalPages) }); }
    }).catch((err: unknown) => {
      if (active) setError(errorText(err));
    }).finally(() => { if (active) setLoading(false); }), 120);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search, status, page, pageSize, sortBy, sortOrder, updateQuery]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') !== 'create') return;
    const task = window.setTimeout(() => setEditing(null), 0);
    return () => window.clearTimeout(task);
  }, []);

  function clearCreateAction() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') !== 'create') return;
    params.delete('action');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  }

  async function toggle(instructor: Instructor) {
    setBusyId(instructor.id); setError('');
    try {
      await apiRequest(`/instructors/${instructor.id}`, { method: 'PATCH', ...jsonBody({ status: instructor.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }) });
      await load();
    } catch (err) { setError(errorText(err)); }
    finally { setBusyId(''); }
  }

  return <ManagementShell active="instructors" title="Instructors">
    <section className="welcome-row"><div><div className="eyebrow">TEAM MANAGEMENT</div><h1>Instructors</h1><p>Manage your teaching team and their class groups.</p></div><button className="primary-button" onClick={() => setEditing(null)}><Plus size={17} /> Add instructor</button></section>
    {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => void load()}>Try again</button></div>}
    <section className="panel management-panel">
      <div className="table-toolbar"><div className="search-box"><Search size={15} /><input aria-label="Search instructors" placeholder="Search name or email" value={search} onChange={(event) => { setLoading(true); updateQuery({ search: event.target.value }, true); }} /></div><select aria-label="Filter instructors by status" value={status} onChange={(event) => { setLoading(true); updateQuery({ status: event.target.value }, true); }}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="ALL">All statuses</option></select></div>
      <div className="management-list">
        {loading && <div className="management-state"><LoaderCircle className="spin" size={18} /> Loading instructors…</div>}
        {!loading && !error && instructors.map((instructor) => <article className="management-row" key={instructor.id}>
          <div className="management-avatar">{instructor.firstName.slice(0, 1)}{instructor.lastName.slice(0, 1)}</div>
          <div className="management-main"><Link href={`/instructors/${instructor.id}`}><strong>{instructor.firstName} {instructor.lastName}</strong></Link><small>{instructor.email ?? 'No email'}{instructor.phone ? ` · ${instructor.phone}` : ''}</small><span className="management-subline">{instructor.classGroups.length} assigned class group{instructor.classGroups.length === 1 ? '' : 's'}{instructor.classGroups.length ? ` · ${instructor.classGroups.map((group) => group.name).join(', ')}` : ''}</span></div>
          <span className={`status-pill ${instructor.status === 'ACTIVE' ? 'status-active' : 'status-inactive'}`}>{instructor.status === 'ACTIVE' ? 'Active' : 'Inactive'}</span>
          <div className="management-actions"><button className="secondary-button" onClick={() => setEditing(instructor)}>Edit</button><button className="secondary-button" disabled={busyId === instructor.id} onClick={() => void toggle(instructor)}>{busyId === instructor.id ? 'Saving…' : instructor.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</button></div>
        </article>)}
        {!loading && !error && instructors.length === 0 && <div className="management-state">No instructors match these filters.</div>}
        {!loading && error && <div className="management-state">Instructor data is unavailable.</div>}
      </div>
      <DirectoryPagination pagination={pagination} onPageChange={(next) => { setLoading(true); updateQuery({ page: next }); }} onPageSizeChange={(next) => { setLoading(true); updateQuery({ pageSize: next }, true); }} />
    </section>
    {editing !== undefined && <InstructorForm instructor={editing} onClose={() => { clearCreateAction(); setEditing(undefined); }} onSaved={() => { clearCreateAction(); setEditing(undefined); void load(); }} />}
  </ManagementShell>;
}

export function InstructorDetails() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [instructor, setInstructor] = useState<Instructor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setInstructor(await apiRequest<Instructor>(`/instructors/${params.id}`)); }
    catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }, [params.id]);
  useEffect(() => {
    let active = true;
    apiRequest<Instructor>(`/instructors/${params.id}`).then((data) => {
      if (active) { setInstructor(data); setError(''); }
    }).catch((err: unknown) => {
      if (active) setError(errorText(err));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params.id]);
  return <ManagementShell active="instructors" title="Instructor details">
    <div className="management-back"><Link href="/instructors">← All instructors</Link></div>
    {loading && <div className="management-state"><LoaderCircle className="spin" size={18} /> Loading instructor…</div>}
    {error && <div className="error-banner" role="alert">{error}<button onClick={() => router.push('/instructors')}>Back to instructors</button></div>}
    {!loading && !error && instructor && <>
      <section className="welcome-row"><div><div className="eyebrow">INSTRUCTOR PROFILE</div><h1>{instructor.firstName} {instructor.lastName}</h1><p>{instructor.email ?? 'No email added'}{instructor.phone ? ` · ${instructor.phone}` : ''}</p></div><button className="primary-button" onClick={() => setEditing(true)}>Edit instructor</button></section>
      <section className="panel management-panel"><div className="panel-header"><div><h2>Assigned class groups</h2><p>Groups currently assigned to this instructor</p></div><span className={`status-pill ${instructor.status === 'ACTIVE' ? 'status-active' : 'status-inactive'}`}>{instructor.status}</span></div>
        <div className="management-list">{instructor.classGroups.map((group) => <Link className="management-row management-row-link" key={group.id} href={`/class-groups/${group.id}`}><div className="class-color"><CalendarDaysIcon /></div><div className="management-main"><strong>{group.name}</strong><small>{group.activeEnrollmentCount ?? 0} active enrollments · capacity {group.capacity ?? '—'}</small></div><span className="status-pill status-active">{group.status ?? 'ACTIVE'}</span></Link>)}{instructor.classGroups.length === 0 && <div className="management-state">No class groups are assigned yet.</div>}</div>
      </section>
    </>}
    {editing && instructor && <InstructorForm instructor={instructor} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void load(); }} />}
  </ManagementShell>;
}

function CalendarDaysIcon() { return <span aria-hidden="true">▦</span>; }

function InstructorForm({ instructor, onClose, onSaved }: { instructor: Instructor | null; onClose: () => void; onSaved: () => void }) {
  const [firstName, setFirstName] = useState(instructor?.firstName ?? '');
  const [lastName, setLastName] = useState(instructor?.lastName ?? '');
  const [email, setEmail] = useState(instructor?.email ?? '');
  const [phone, setPhone] = useState(instructor?.phone ?? '');
  const [status, setStatus] = useState(instructor?.status ?? 'ACTIVE');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  function validate() {
    const fields = validateStudentInput({ firstName, lastName, email, phone });
    setErrors(fields);
    return fields;
  }
  function validateField(field: 'firstName' | 'lastName' | 'email' | 'phone') {
    const message = validateStudentInput({ firstName, lastName, email, phone })[field];
    setErrors((current) => ({ ...current, [field]: message || '' }));
  }
  function changeField(field: 'firstName' | 'lastName' | 'email' | 'phone', value: string, setter: (value: string) => void) {
    setter(value);
    if (errors[field]) {
      const next = { firstName, lastName, email, phone, [field]: value };
      setErrors((current) => ({ ...current, [field]: validateStudentInput(next)[field] ?? '' }));
    }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const fields = validate();
    if (Object.keys(fields).length) return;
    lock.current = true; setSubmitting(true); setFormError('');
    try {
      const body = { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim() || null, phone: phone.trim() || null, ...(instructor ? { status } : {}) };
      await apiRequest(instructor ? `/instructors/${instructor.id}` : '/instructors', { method: instructor ? 'PATCH' : 'POST', ...jsonBody(body) });
      setSuccess(true); window.setTimeout(onSaved, 450);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(errorText(err));
    } finally { setSubmitting(false); lock.current = false; }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="student-modal management-form" role="dialog" aria-modal="true" aria-labelledby="instructor-form-title">
    <div className="modal-heading"><div className="modal-icon">✦</div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="modal-intro"><h2 id="instructor-form-title">{instructor ? 'Edit instructor' : 'Add instructor'}</h2><p>{instructor ? 'Update this instructor profile.' : 'Add a teaching team member.'}</p></div>
    {success ? <div className="success-message" role="status"><span><Check size={18} /></span><div><strong>Instructor {instructor ? 'updated' : 'added'}</strong><p>Your instructor list is refreshing.</p></div></div> : <form noValidate onSubmit={submit}>
      <div className="form-grid"><ManagementInput label="First name" value={firstName} onChange={(value) => changeField('firstName', value, setFirstName)} onBlur={() => validateField('firstName')} error={errors.firstName} /><ManagementInput label="Last name" value={lastName} onChange={(value) => changeField('lastName', value, setLastName)} onBlur={() => validateField('lastName')} error={errors.lastName} /></div>
      <ManagementInput label="Email address" value={email} onChange={(value) => changeField('email', value, setEmail)} onBlur={() => validateField('email')} error={errors.email} type="email" optional />
      <ManagementInput label="Phone number" value={phone} onChange={(value) => changeField('phone', value, setPhone)} onBlur={() => validateField('phone')} error={errors.phone} type="tel" optional />
      {instructor && <label>Status<select aria-label="Instructor status" value={status} onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>}
      {formError && <div className="form-error" role="alert">{formError}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>Cancel</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? 'Saving…' : instructor ? 'Save changes' : 'Add instructor'}</button></div>
    </form>}
  </section></div>;
}

function ManagementInput({ label, value, onChange, onBlur, error, type = 'text', optional = false }: { label: string; value: string; onChange: (value: string) => void; onBlur: () => void; error?: string; type?: string; optional?: boolean }) {
  const id = `instructor-${label.toLowerCase().replaceAll(' ', '-')}-error`;
  return <label>{label}{optional && <small>OPTIONAL</small>}<input aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? id : undefined} type={type} value={value} onChange={(event) => onChange(event.target.value)} onBlur={onBlur} />{error && <small id={id} className="field-error" role="alert">{error}</small>}</label>;
}
