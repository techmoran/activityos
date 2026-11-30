'use client';

import {apiRequest} from '@/lib/management-api';
import React, {useState} from 'react';
import {amountStep, BillingMessages, day, field, formValues, Frequency, frequencies, majorAmount, minorAmount, money, person, useBillingAction, useBillingData, writeBilling} from './billing-common';

type Price = {id: string; effectiveFrom: string; mode: string; frequency: number | null; amount: number};
type Rate = {id: string; enrollmentId: string; effectiveFrom: string; amount: number; reason: string};
type GroupBilling = {today: string; upcoming: string; currency: string; prices: Price[]; rates: Rate[];
  history: {id: string; action: string; createdAt: string; actorId: string | null;
    evidence: {before: Price | Rate | null; after: Price | Rate}}[];
  enrollments: {id: string; endedAt: string | null; student: {firstName: string; lastName: string}}[]};
type Preview = {pricing: Price[]; start: string; end: string; currency: string; slots: {key: string; date: string; excluded?: string; exclusion?: string}[];
  warnings: string[]; lines: {studentId: string; student: string; billableCount: number; amount: number; midPeriod: boolean}[]};

export function ClassGroupBilling({groupId, hasRecurringSchedule}: {groupId: string; hasRecurringSchedule: boolean}) {
  const [date, setDate] = useState('');
  const [editPrice, setEditPrice] = useState<Price>();
  const [editRate, setEditRate] = useState<Rate>();
  const path = '/groups/' + groupId;
  const resource = useBillingData<GroupBilling>(path);
  const data = Array.isArray(resource.data?.prices) ? resource.data : undefined;
  const loadError = resource.error || (resource.data && !data ? 'Billing information is unavailable. Try loading it again.' : '');
  const preview = useBillingData<Preview>(date ? path + '/preview?date=' + date : null);
  const action = useBillingAction();
  function refresh() {resource.reload(); preview.reload();}
  return <section id="class-group-billing" className="panel workspace-section absence-panel" aria-labelledby="class-group-billing-title">
    <h2 id="class-group-billing-title">Billing &amp; tuition</h2>
    <div className="workspace-section-content">
      <BillingMessages error={action.error || preview.error} notice={action.notice}/>
      {loadError && <div className="error-banner" role="alert"><span>{loadError}</span><button onClick={resource.reload}>Try again</button></div>}
      {!data && !loadError && <p role="status">Loading class group billing…</p>}
      {data && <>
        <section className="absence-panel"><h3>Effective pricing</h3>
          {!data.prices.length && <p>No pricing is configured. Set a rate or fee and save it to calculate tuition.</p>}
          {!hasRecurringSchedule && <p>No recurring schedule is configured. <a href="#recurring-schedules">Add a schedule</a> to project recurring classes. Saved one-time sessions can still be previewed.</p>}
          <ul>{data.prices.map(price => <li key={price.id}>{day(price.effectiveFrom)} · {money(price.amount, data.currency)} {price.mode === 'FIXED' ? 'per period' : 'per class'} · {frequencies.find(([n]) => n === price.frequency)?.[1] ?? 'Organization default'} <button type="button" className="secondary-button" onClick={() => setEditPrice(price)}>Edit price</button></li>)}</ul>
          <form key={editPrice?.id ?? 'new-price'} className="management-form" onSubmit={event => {
            const form = formValues(event);
            const frequency = field(form, 'frequency');
            void action.run(async () => {
              const saved = await writeBilling<Price>(path + '/prices', 'POST', {effectiveFrom: field(form, 'effectiveFrom'), mode: field(form, 'mode'),
                amount: minorAmount(field(form, 'amount'), data.currency), frequency: frequency ? Number(frequency) : null});
              const readback = await apiRequest<GroupBilling>('/billing' + path);
              const persisted = readback.prices.find(price => price.id === saved.id);
              if (!persisted || persisted.amount !== saved.amount || persisted.frequency !== saved.frequency || persisted.mode !== saved.mode) {
                throw new Error('The saved price could not be verified. Reload and review it before retrying.');
              }
              setEditPrice(undefined); refresh();
            }, 'Price saved.');
          }}>
            <div className="form-grid">
              <label>Effective date<input name="effectiveFrom" type="date" required readOnly={!!editPrice} defaultValue={editPrice ? day(editPrice.effectiveFrom) : data.today}/></label>
              <label>Pricing method<select name="mode" defaultValue={editPrice?.mode}><option value="PER_CLASS">Rate per scheduled class</option><option value="FIXED">Fixed fee per period</option></select></label>
              <label>Billing frequency<Frequency inherit value={editPrice?.frequency ?? null}/></label>
              <label>Amount ({data.currency})<input name="amount" type="number" step={amountStep(data.currency)} required min="0" defaultValue={editPrice ? majorAmount(editPrice.amount, data.currency) : undefined}/></label>
            </div><p>Use the first day of a billing period when changing a fixed fee or billing frequency.</p><div className="billing-actions"><button className="primary-button" disabled={action.busy}>Save price</button>
              {editPrice && <button type="button" className="secondary-button" onClick={() => setEditPrice(undefined)}>New price</button>}</div>
          </form>
        </section>
        {data.enrollments.length > 0 && <section className="absence-panel"><h2>Enrollment pricing adjustments</h2>
          <ul>{data.rates.map(rate => <li key={rate.id}>{data.enrollments.find(e => e.id === rate.enrollmentId) ? person(data.enrollments.find(e => e.id === rate.enrollmentId)!.student) : 'Enrollment'} · {day(rate.effectiveFrom)} · {money(rate.amount, data.currency)} · {rate.reason} <button type="button" className="secondary-button" onClick={() => setEditRate(rate)}>Edit adjustment</button></li>)}</ul>
          <form key={editRate?.id ?? 'new-rate'} className="management-form" onSubmit={event => {
            const form = formValues(event);
            void action.run(async () => {
              await writeBilling(path + '/rates', 'POST', {enrollmentId: field(form, 'enrollmentId'), effectiveFrom: field(form, 'effectiveFrom'),
                amount: minorAmount(field(form, 'amount'), data.currency), reason: field(form, 'reason')});
              setEditRate(undefined); refresh();
            }, 'Enrollment pricing adjustment saved.');
          }}>
            <div className="form-grid">
              <label>Enrollment<select name="enrollmentId" defaultValue={editRate?.enrollmentId} required>{data.enrollments.map(row => <option key={row.id} value={row.id}>{person(row.student)}{row.endedAt ? ` · Ended ${day(row.endedAt)}` : ''}</option>)}</select></label>
              <label>Effective date<input name="effectiveFrom" type="date" required defaultValue={editRate ? day(editRate.effectiveFrom) : data.upcoming}/></label>
              <label>Rate adjustment ({data.currency})<input name="amount" type="number" step={amountStep(data.currency)} required defaultValue={editRate ? majorAmount(editRate.amount, data.currency) : undefined}/></label>
              <label>Reason<input name="reason" required maxLength={500} defaultValue={editRate?.reason}/></label>
            </div><div className="billing-actions"><button className="primary-button" disabled={action.busy}>Save adjustment</button>
              {editRate && <button type="button" className="secondary-button" onClick={() => setEditRate(undefined)}>New adjustment</button>}</div>
          </form>
        </section>}
        {data.history.length > 0 && <details className="absence-panel"><summary>Pricing audit history</summary>
          <ul>{data.history.map(item => <li key={item.id}>{day(item.createdAt)} · {item.action === 'PRICE_CHANGED' ? 'Group pricing' : 'Enrollment adjustment'} ·
            {item.evidence.before ? ` ${money(item.evidence.before.amount, data.currency)} →` : ' Set to'} {money(item.evidence.after.amount, data.currency)} ·
            Effective {day(item.evidence.after.effectiveFrom)}{'reason' in item.evidence.after && ` · ${item.evidence.after.reason}`}
            {item.actorId && <small> · Staff ID {item.actorId}</small>}</li>)}</ul></details>}
        <section className="absence-panel"><h3>Tuition preview</h3>
          <form className="management-form" onSubmit={event => {const selected = field(formValues(event), 'date'); if (date === selected) preview.reload(); else setDate(selected);}}>
            <label>Date in billing period<input name="date" type="date" defaultValue={date || data.today} required/></label>
            <div><button className="secondary-button">Preview tuition</button></div>
          </form>
          {date && !preview.data && !preview.error && <p className="management-state" role="status">Calculating tuition…</p>}
          {preview.data && <><p><strong>Billing period</strong> {preview.data.start} through {preview.data.end}</p>
            {!preview.data.pricing.length && <p>No pricing applies to this period. Save an effective price or choose another period.</p>}
            {preview.data.pricing.map(price => <p key={price.id}>{money(price.amount, data.currency)} {price.mode === 'FIXED' ? 'per period' : 'per scheduled class'} · Effective {day(price.effectiveFrom)}</p>)}
            {preview.data.warnings.map(warning => <p className="error-banner" key={warning}>{warning}</p>)}
            <p>{preview.data.slots.filter(slot => !slot.excluded).length} scheduled regular classes</p>
            <div className="student-table-wrap"><table className="student-table"><thead><tr><th>Class date</th><th>Billing status</th></tr></thead><tbody>
              {preview.data.slots.map(slot => <tr key={slot.key}><td>{slot.date}</td><td>{slot.exclusion === 'HOLIDAY' ? 'Holiday · ' : ''}{slot.excluded ?? 'Regular class'}</td></tr>)}
              {!preview.data.slots.length && <tr><td className="table-empty" colSpan={2}>No projected or saved classes in this period.</td></tr>}
            </tbody></table></div>
            <div className="student-table-wrap"><table className="student-table"><thead><tr><th>Student</th><th>Billable classes</th><th>Projected tuition</th></tr></thead><tbody>
              {preview.data.lines.map(line => <tr key={line.studentId}><td>{line.student}{line.midPeriod && <small> · Review mid-period enrollment</small>}</td><td>{line.billableCount}</td><td>{money(line.amount, data.currency)}</td></tr>)}
              {!preview.data.lines.length && <tr><td className="table-empty" colSpan={3}>No billable enrollment was found for this period.</td></tr>}
            </tbody></table></div>
          </>}
        </section>
      </>}
    </div>
  </section>;
}
