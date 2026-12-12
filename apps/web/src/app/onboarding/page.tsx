'use client';

import Link from 'next/link';
import React, { useRef, useState, type FormEvent } from 'react';
import { ApiError, apiRequest, jsonBody } from '@/lib/management-api';
import { useWorkspace } from '@/components/workspace-session';

const currencies = Intl.supportedValuesOf('currency');
const zones = Intl.supportedValuesOf('timeZone');
const defaultTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function OrganizationOnboarding() {
  const workspace = useWorkspace();
  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const countryNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const countryCodes = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').flatMap(a =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(b => a + b)).filter(code => countryNames.of(code));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 1) { setStep(2); return; }
    if (locked.current || !workspace?.legal) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '').trim();
    const profile = {
      name: field('name'), organizationType: field('organizationType'), businessEmail: field('businessEmail'),
      businessPhone: field('businessPhone'), businessAddress: field('businessAddress'), country: field('country').toUpperCase(),
      currency: field('currency'), timezone: field('timezone'), acceptedTerms: form.has('terms'),
      acceptedPrivacy: form.has('privacy'), termsVersion: workspace.legal.terms.version, privacyVersion: workspace.legal.privacy.version
    };
    locked.current = true;
    setBusy(true);
    setError('');
    let storageKey: string | undefined;
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(profile)));
      const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      storageKey = `activityos.registration.${workspace.accountId}.${fingerprint}`;
      const commandKey = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
      sessionStorage.setItem(storageKey, commandKey);
      const result = await apiRequest<{ id: string }>('/workspaces', { method: 'POST', ...jsonBody({ ...profile, commandKey }) });
      sessionStorage.removeItem(storageKey);
      workspace.select(result.id,'/settings/setup');
    } catch (cause) {
      if (storageKey && cause instanceof ApiError && cause.status === 400) sessionStorage.removeItem(storageKey);
      setError(cause instanceof Error ? cause.message : 'Could not create organization.');
    } finally { locked.current = false; setBusy(false); }
  }

  return <main className="identity-screen"><section className="panel identity-panel organization-onboarding">
    <div className="eyebrow">STEP {step} OF 2</div>
    <h1>{step === 1 ? 'Create organization' : 'Basic preferences'}</h1>
    {!workspace?.legal ? <p role="alert">Organization registration is unavailable until the terms and privacy policy are configured.</p> :
      <form className="management-form" onSubmit={submit}>
        <fieldset hidden={step !== 1}>
          <label>Organization name<input name="name" required minLength={2} maxLength={120} /></label>
          <label>Organization type<input name="organizationType" placeholder="Dance school" required minLength={2} maxLength={80} /></label>
          <div className="form-grid">
            <label>Business email<input name="businessEmail" type="email" required maxLength={254} /></label>
            <label>Business phone<input name="businessPhone" type="tel" required minLength={7} maxLength={30} /></label>
          </div>
          <label>Business address<textarea name="businessAddress" required minLength={3} maxLength={500} /></label>
          <label>Country<input name="country" list="organization-countries" pattern="[A-Za-z]{2}" placeholder="Two-letter country code" required />
            <datalist id="organization-countries">{countryCodes.map(code => <option key={code} value={code}>{countryNames.of(code)}</option>)}</datalist>
          </label>
        </fieldset>
        <fieldset hidden={step !== 2}>
          <label>Currency<input name="currency" list="organization-currencies" pattern="[A-Z]{3}" placeholder="Three-letter currency code" required={step === 2} />
            <datalist id="organization-currencies">{currencies.map(currency => <option key={currency} value={currency} />)}</datalist>
          </label>
          <label>Timezone<input name="timezone" list="organization-timezones" defaultValue={defaultTimezone()} maxLength={64} required={step === 2} />
            <datalist id="organization-timezones">{zones.map(zone => <option key={zone} value={zone} />)}</datalist>
          </label>
          <label className="scheduling-checkbox"><input type="checkbox" name="terms" required={step === 2} />
            <span>I accept the <a href={workspace.legal.terms.url} target="_blank" rel="noreferrer">Terms of Service</a>.</span></label>
          <label className="scheduling-checkbox"><input type="checkbox" name="privacy" required={step === 2} />
            <span>I acknowledge the <a href={workspace.legal.privacy.url} target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="identity-actions">
          {step === 1 ? <Link className="secondary-button" href="/">Back</Link> :
            <button type="button" className="secondary-button" disabled={busy} onClick={() => setStep(1)}>Back</button>}
          <button className="primary-button" disabled={busy}>{step === 1 ? 'Continue' : busy ? 'Creating…' : 'Create organization'}</button>
        </div>
      </form>}
    {!workspace?.legal && <Link href="/">Back to workspaces</Link>}
  </section></main>;
}
