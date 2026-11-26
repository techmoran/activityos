'use client';

import { UserButton, useAuth } from '@clerk/nextjs';
import Link from 'next/link';
import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { accountApiRequest, jsonBody } from '@/lib/management-api';

type Student = { id: string; firstName: string; lastName: string };
type FamilyStudent = Student & { organization: { id: string; name: string } };
type Policy = { url: string; version: string };
type InvitationReview = {
  guardian: { firstName: string; lastName: string; email: string; phone: string | null };
  organization: { id: string; name: string };
  students: { id: string; student: Student; relationship: string }[];
  legal: { terms: Policy; privacy: Policy };
  organizationPolicy: Policy | null;
};

const invitationSessionKey = 'activityos.guardian-invitation';
const invitePath = '/family/invite';
const fullName = (student: Student) => student.firstName + ' ' + student.lastName;
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.';

export function ParentLanding() {
  const { isLoaded, userId, getToken } = useAuth();
  if (!isLoaded || !userId) return <main className="identity-screen"><p role="status">Checking your session…</p></main>;
  return <FamilyStudents key={userId} getToken={getToken} />;
}

function FamilyStudents({ getToken }: { getToken: () => Promise<string | null> }) {
  const [students, setStudents] = useState<FamilyStudent[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void accountApiRequest<FamilyStudent[]>(getToken, '/family', { signal: request.signal })
        .then(data => { if (!request.signal.aborted) { setStudents(data); setError(''); } })
        .catch(err => { if (!request.signal.aborted) { setStudents(undefined); setError(errorText(err)); } });
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => { request.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [getToken]);
  return <main className="identity-screen"><section className="panel identity-panel family-portal">
    <div className="identity-panel-heading"><h1>My Family</h1><UserButton /></div>
    {!students && !error && <p role="status">Loading linked students…</p>}
    {error && <p role="alert">{error}</p>}
    {students?.length === 0 && <p>No students are linked to your account. Open the invitation from your organization to request access.</p>}
    <ul className="family-links">{students?.map(student => <li key={student.id} className="family-card">
      <strong>{fullName(student)}</strong><p>{student.organization.name}</p>
    </li>)}</ul>
    <button type="button" className="secondary-button" onClick={() => window.location.assign('/')}>
      Back to workspaces
    </button>
  </section></main>;
}

export function ParentInvitation() {
  const auth = useAuth();
  const [token, setToken] = useState<string | null>();

  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(fragment)) {
      window.sessionStorage.setItem(invitationSessionKey, fragment);
      window.history.replaceState(window.history.state, '', invitePath);
    }
    setToken(window.sessionStorage.getItem(invitationSessionKey));
  }, []);

  if (token === undefined) return <main className="identity-screen"><p role="status">Loading invitation…</p></main>;
  if (!token) return <main className="identity-screen"><section className="panel identity-panel">
    <h1>Parent invitation</h1><p>Open the invitation sent by your organization.</p><Link href="/family">Go to My Family</Link>
  </section></main>;
  if (!auth.isLoaded || !auth.userId) return <main className="identity-screen"><section className="panel identity-panel">
    <h1>Parent invitation</h1><p>Use the verified email address that received the invitation.</p>
    <div className="family-actions">
      <Link className="primary-button" href="/sign-in?next=family-invite">Sign in</Link>
      <Link className="secondary-button" href="/sign-up?next=family-invite">Create an ActivityOS account</Link>
    </div>
  </section></main>;
  return <InvitationAcceptance key={auth.userId} token={token} getToken={auth.getToken} />;
}

function InvitationAcceptance({ token, getToken }: { token: string; getToken: () => Promise<string | null> }) {
  const [review, setReview] = useState<InvitationReview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    accountApiRequest<InvitationReview>(getToken, '/family/invitation/review', {
      method: 'POST', ...jsonBody({ token }), signal: controller.signal
    }).then(data => { if (!controller.signal.aborted) setReview(data); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [getToken, token]);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review || locked.current) return;
    locked.current = true; setBusy(true); setError('');
    const values = new FormData(event.currentTarget);
    try {
      await accountApiRequest(getToken, '/family/invitation/accept', { method: 'POST', ...jsonBody({
        token, firstName: values.get('firstName'), lastName: values.get('lastName'), phone: values.get('phone') || null,
        relationshipIds: review.students.map(item => item.id), termsVersion: review.legal.terms.version,
        privacyVersion: review.legal.privacy.version, organizationPolicyVersion: review.organizationPolicy?.version ?? null,
        acceptedTerms: values.has('terms'), acceptedPrivacy: values.has('privacy'),
        acceptedOrganizationPolicy: values.has('organizationPolicy')
      }) });
      window.sessionStorage.removeItem(invitationSessionKey);
      window.location.assign('/family');
    } catch (err) { setError(errorText(err)); }
    finally { locked.current = false; setBusy(false); }
  }

  return <main className="identity-screen"><section className="panel identity-panel family-portal">
    <div className="identity-panel-heading"><h1>{review ? 'Accept parent invitation' : 'Parent invitation'}</h1><UserButton /></div>
    {!review && !error && <p role="status">Verifying invitation…</p>}
    {review && <form className="management-form family-policy-ack" onSubmit={accept}>
      <p>{review.organization.name} invited you to access the students listed below.</p>
      <div className="form-grid">
        <label>First name<input name="firstName" defaultValue={review.guardian.firstName} required maxLength={100} /></label>
        <label>Last name<input name="lastName" defaultValue={review.guardian.lastName} required maxLength={100} /></label>
      </div>
      <label>Verified email<input type="email" value={review.guardian.email} readOnly /></label>
      <label>Phone<input name="phone" type="tel" defaultValue={review.guardian.phone ?? ''} maxLength={30} /></label>
      <ul className="family-links">{review.students.map(item => <li key={item.id} className="family-card">
        <strong>{fullName(item.student)}</strong><p>{item.relationship}</p>
      </li>)}</ul>
      <PolicyAcknowledgment name="terms" label="Terms of Service" policy={review.legal.terms} />
      <PolicyAcknowledgment name="privacy" label="Privacy Policy" policy={review.legal.privacy} />
      {review.organizationPolicy && <PolicyAcknowledgment name="organizationPolicy" label="Organization parent policy" policy={review.organizationPolicy} />}
      <button className="primary-button" disabled={busy}>{busy ? 'Accepting…' : 'Accept invitation'}</button>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <Link href="/family">Go to My Family</Link>
  </section></main>;
}

function PolicyAcknowledgment({ name, label, policy }: { name: string; label: string; policy: Policy }) {
  return <label className="scheduling-checkbox"><input type="checkbox" name={name} required />
    <span>I acknowledge the <a href={policy.url} target="_blank" rel="noreferrer">{label}</a> ({policy.version}).</span>
  </label>;
}
