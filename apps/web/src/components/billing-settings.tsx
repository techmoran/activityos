'use client';

import {apiRequest} from '@/lib/management-api';
import Link from 'next/link';
import React, {useState} from 'react';
import { ManagementShell } from './management-shell';
import { BillingMessages, day, field, formValues, Frequency, useBillingAction, useBillingData, writeBilling } from './billing-common';

type Closure = {id: string; name: string; startsOn: string; endsOn: string; enabled: boolean; nominalDate?: string | null};
type Impact = {id: string; group: string; day: string; bookings: string[]};
type ClosureData = {timezone: string; closures: Closure[]};

export function HolidayCalendar() {
  const org = useBillingData<{today: string}>('/settings');
  const [selectedYear, setYear] = useState('');
  const year = selectedYear || org.data?.today.slice(0, 4);
  const resource = useBillingData<ClosureData>(year ? '/holidays?year=' + year : null);
  const action = useBillingAction();
  const [edit, setEdit] = useState<Closure | null | undefined>();
  const [impacts, setImpacts] = useState<Impact[]>([]);
  function save(event: React.FormEvent<HTMLFormElement>) {
    const form = formValues(event);
    const data = {name: field(form, 'name'), startsOn: field(form, 'startsOn'), endsOn: field(form, 'endsOn') || field(form, 'startsOn'), enabled: form.has('enabled')};
    void action.run(async () => {
      const result = await writeBilling<{saved: boolean; impacts?: Impact[]}>('/holidays' + (edit ? '/' + edit.id : ''), edit ? 'PUT' : 'POST', data);
      setImpacts(result.impacts ?? []);
      if (result.saved) {setEdit(undefined); resource.reload();}
    });
  }
  return <ManagementShell active="settings" title="Holiday Calendar">
    <div className="welcome-row"><div><h1>Holiday Calendar</h1><p>{resource.data?.timezone ?? 'Organization calendar'} · Closed dates are excluded from recurring scheduling and future scheduled-class tuition.</p></div>
      <button className="primary-button" onClick={() => {setEdit(null); setImpacts([]);}}>Add closure</button></div>
    <BillingMessages error={action.error || resource.error || org.error} notice={action.notice}/>
    <section className="panel absence-panel">
      <form className="management-form" onSubmit={event => {const form = formValues(event); setYear(field(form, 'year')); setEdit(undefined); setImpacts([]);}}>
        <label>Calendar year<input key={year} name="year" type="number" min="1986" max="2199" required defaultValue={year}/></label>
        <div className="billing-actions"><button className="secondary-button">View year</button>
          <button type="button" className="secondary-button" disabled={action.busy || !year} onClick={() => void action.run(async () => {
            await writeBilling('/holidays/import', 'POST', {year: Number(year)}); resource.reload();
          }, 'Federal holidays imported. Review each date before enabling the closure.')}>Import US federal holidays</button></div>
      </form>
    </section>
    {edit !== undefined && <section className="panel absence-panel"><h2>{edit ? 'Edit closure' : 'Add closure'}</h2>
      <form key={edit?.id ?? 'new'} className="management-form" onSubmit={save}>
        <div className="form-grid">
          <label>Name<input name="name" required maxLength={120} defaultValue={edit?.name}/></label>
          <label>Start date<input name="startsOn" type="date" required defaultValue={edit ? day(edit.startsOn) : undefined}/></label>
          <label>End date (optional)<input name="endsOn" type="date" defaultValue={edit ? day(edit.endsOn) : undefined}/></label>
        </div>
        <label className="scheduling-checkbox"><input name="enabled" type="checkbox" defaultChecked={edit?.enabled ?? true}/> Close the organization on these dates</label>
        <div className="billing-actions"><button className="primary-button" disabled={action.busy}>Save closure</button>
          <button type="button" className="secondary-button" onClick={() => {setEdit(undefined); setImpacts([]);}}>Cancel</button></div>
      </form>
      {impacts.length > 0 && <div role="alert"><h3>Resolve scheduled sessions before saving</h3>
        <p>Cancel or reschedule each session in the Provider Calendar. Review its make-up bookings as part of the session workflow, then retry Save closure.</p>
        <ul>{impacts.map(item => <li key={item.id}><Link href={`/class-sessions?sessionId=${item.id}&date=${item.day}`}>{item.day} · {item.group}</Link>
          {item.bookings.length ? <ul>{item.bookings.map((booking, index) => <li key={booking}><Link href={`/make-up-bookings/${booking}`}>Make-up booking {index + 1}</Link></li>)}</ul> : ' · No confirmed make-up bookings'}</li>)}</ul>
      </div>}
    </section>}
    <section className="panel absence-panel"><h2>{year} closures</h2>
      {!resource.data && !resource.error && <p role="status">Loading closures…</p>}
      {resource.data?.closures.length === 0 && <p>No closures for this year.</p>}
      <div className="management-list">{resource.data?.closures.map(closure => <article className="management-row" key={closure.id}>
        <div className="management-main"><strong>{closure.name} · {closure.enabled ? 'Closed' : 'Open'}</strong>
          <small>{day(closure.startsOn)}{closure.startsOn !== closure.endsOn && ` through ${day(closure.endsOn)}`}
          {closure.nominalDate && day(closure.nominalDate) !== day(closure.startsOn) ? ` observed · actual date ${day(closure.nominalDate)}` : ''}</small></div>
        <div className="billing-actions"><button className="secondary-button" onClick={() => {setEdit(closure); setImpacts([]);}}>Edit</button>
          <button className="secondary-button" disabled={action.busy} onClick={() => {if (window.confirm(`Remove ${closure.name}?`)) void action.run(async () => {
            await writeBilling('/holidays/' + closure.id, 'DELETE'); setEdit(undefined); setImpacts([]); resource.reload();
          }, 'Closure removed.');}}>Remove</button></div>
      </article>)}</div>
    </section>
  </ManagementShell>;
}

type Settings = {frequency: number; currency: string; leadDays: number; dueDays: number; siblingBasisPoints: number; siblingPolicy: string;
  zelleRecipient: string; zelleMemo: string; automaticFrom: string | null};
export function OrganizationBillingSettings() {
  const resource = useBillingData<{settings: Settings}>('/settings');
  const action = useBillingAction();
  const settings = resource.data?.settings;
  return <ManagementShell active="settings" title="Billing Settings">
    <div className="welcome-row"><div><h1>Billing Settings</h1><p>Set tuition periods, payment terms and instructions for families.</p></div></div>
    <BillingMessages error={resource.error || action.error} notice={action.notice}/>
    <div className="management-back"><Link href="/settings">← Settings</Link></div>
    {settings ? <section className="panel absence-panel organization-profile-panel"><div className="panel-header"><h2>Billing preferences</h2></div><form className="management-form" onSubmit={event => {
      const form = formValues(event);
      void action.run(async () => {
        const desired = {
          frequency: Number(field(form, 'frequency')), currency: field(form, 'currency').toUpperCase().trim(),
          leadDays: Number(field(form, 'leadDays')), dueDays: Number(field(form, 'dueDays')),
          siblingBasisPoints: Math.round(Number(field(form, 'discount')) * 100), siblingPolicy: field(form, 'siblingPolicy'),
          zelleRecipient: field(form, 'recipient'), zelleMemo: field(form, 'memo').trim(), automatic: form.has('automatic')
        };
        desired.zelleRecipient = desired.zelleRecipient.trim();
        await writeBilling('/settings', 'PUT', desired);
        const {settings: saved} = await apiRequest<{settings: Settings}>('/billing/settings');
        if (Object.entries(desired).some(([key, value]) => key === 'automatic' ? value !== Boolean(saved.automaticFrom) : value !== saved[key as keyof Settings])) {
          throw new Error('The saved settings could not be verified. Reload and review them before retrying.');
        }
        resource.reload();
      }, 'Billing settings saved.');
    }}>
      <div className="form-grid">
        <label>Billing frequency<Frequency value={settings.frequency}/></label>
        <label>Currency (ISO code)<input name="currency" required pattern="[A-Za-z]{3}" minLength={3} maxLength={3} defaultValue={settings.currency}/></label>
        <label>Generate drafts days before period starts<input name="leadDays" type="number" min="0" max="60" required defaultValue={settings.leadDays}/></label>
        <label>Payment due days after period starts<input name="dueDays" type="number" min="0" max="365" required defaultValue={settings.dueDays}/></label>
        <label>Sibling discount (%)<input name="discount" type="number" min="0" max="100" step="0.01" required defaultValue={settings.siblingBasisPoints / 100}/></label>
        <label>Eligible siblings<select name="siblingPolicy" defaultValue={settings.siblingPolicy}><option value="ADDITIONAL">Additional students (highest tuition at full price)</option><option value="ALL">All billed siblings</option></select></label>
      </div>
      <label>Zelle recipient<input name="recipient" defaultValue={settings.zelleRecipient} maxLength={180}/></label>
      <label>Zelle payment memo guidance<textarea name="memo" defaultValue={settings.zelleMemo} maxLength={500}/></label>
      <label className="scheduling-checkbox"><input name="automatic" type="checkbox" defaultChecked={!!settings.automaticFrom}/> Automatically generate draft invoices for administrator review</label>
      <p>Review mid-period enrollment proposals in invoice drafts. Add a manual adjustment if needed before issuing.</p>
      <div><button className="primary-button" disabled={action.busy}>Save billing settings</button></div>
    </form></section> : !resource.error && <p role="status">Loading billing settings…</p>}
  </ManagementShell>;
}
