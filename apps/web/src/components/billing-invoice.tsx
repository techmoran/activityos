'use client';

import React from 'react';
import {day, money} from './billing-common';

export type ManualLine = {type: string; reason: string; amount: number; studentId?: string; student?: string};
export type Invoice = {
  id: string; accountId?: string; runDate?: string; number: number | null; dueDate: string; issuedAt: string | null;
  total: number; outstanding: number; paid: number; currency: string; status: string; overdue: boolean; manual: ManualLine[];
  credits?: {id: string; amount: number; effectiveOn: string; reason: string}[];
  details: {
    organization: string; family: string; responsible: string; reviewedMidPeriod?: boolean; zelleRecipient: string; zelleMemo: string;
    tuition: {studentId?: string; groupId?: string; student: string; group: string; start: string; end: string; amount: number; billableCount: number;
      midPeriod?: boolean; dates: {date: string; excluded?: string; amount?: number}[]}[];
    discounts: {student?: string; reason: string; amount: number}[];
  };
};
export type Payment = {
  id: string; accountId?: string; currency: string; amount: number; paidOn: string; reversedOn: string | null; method: string;
  notes?: string; reference?: string; recordedBy?: string; unapplied?: number; allocations?: {invoiceId: string; amount: number}[];
};
export const invoiceStatus = (invoice: Invoice) => invoice.overdue ? 'Overdue' : invoice.status.toLowerCase().replaceAll('_', ' ');

export function InvoiceDocument({invoice, admin = false}: {invoice: Invoice; admin?: boolean}) {
  const {details, currency} = invoice;
  const format = (amount: number) => money(amount, currency);
  function print(event: React.MouseEvent<HTMLButtonElement>) {
    const article = event.currentTarget.closest('article');
    article?.classList.add('billing-print-selected');
    try {window.print();} finally {article?.classList.remove('billing-print-selected');}
  }
  return <article className="billing-document">
    <div className="panel-header">
      <div><h2>{invoice.number === null ? 'Draft invoice' : `Invoice #${invoice.number}`}</h2>
        <p>{details.organization} · {details.family}</p><p>Responsible contact · {details.responsible}</p></div>
      <button type="button" className="secondary-button billing-no-print" onClick={print}>Print invoice</button>
    </div>
    <p className="billing-status">{invoiceStatus(invoice)} · {invoice.issuedAt && `Issued ${day(invoice.issuedAt)} · `}Due {day(invoice.dueDate)}</p>
    <div className="billing-table-wrap"><table className="billing-table">
      <thead><tr><th scope="col">Item</th><th scope="col">Billing period</th><th scope="col">Amount</th></tr></thead>
      <tbody>
        {details.tuition.map((line, index) => <tr key={line.student + line.group + index}>
          <td><strong>{line.student}</strong> · {line.group}<br/>{line.billableCount} billable classes
            {admin && line.midPeriod && <p>Mid-period enrollment</p>}
            {line.dates.length > 0 && <details className="billing-no-print"><summary>Calculation dates</summary><ul>{line.dates.map((slot, i) =>
              <li key={slot.date + i}>{slot.date}{slot.excluded ? ' · ' + slot.excluded : slot.amount === undefined ? '' : ' · ' + format(slot.amount)}</li>)}</ul></details>}
          </td><td>{line.start} through {line.end}</td><td>{format(line.amount)}</td>
        </tr>)}
        {[...details.discounts, ...invoice.manual].map((line, index) => <tr key={index}>
          <td>{'student' in line && line.student ? line.student + ' · ' : ''}{line.reason}</td><td>—</td><td>{format(line.amount)}</td>
        </tr>)}
        {(invoice.credits ?? []).map(credit => <tr key={credit.id}><td>Credit note · {credit.reason}</td><td>{day(credit.effectiveOn)}</td><td>{format(-credit.amount)}</td></tr>)}
      </tbody>
    </table></div>
    <dl className="billing-totals"><dt>Invoice total</dt><dd>{format(invoice.total)}</dd>
      {invoice.issuedAt && <><dt>Payments applied</dt><dd>{format(invoice.paid)}</dd><dt>Outstanding</dt><dd>{format(invoice.outstanding)}</dd></>}</dl>
    {details.zelleRecipient && <p>Pay by Zelle to <strong>{details.zelleRecipient}</strong>{details.zelleMemo && <><br/>{details.zelleMemo}</>}</p>}
  </article>;
}

type ParentBilling = {account: {name: string}; upcoming: {group: string | null; start: string; end: string}[]; currency: string;
  zelleRecipient: string; zelleMemo: string; invoices: Invoice[]; payments: Payment[]};
export function ParentBillingView({data}: {data: ParentBilling | null}) {
  const [selected, setSelected] = React.useState('');
  if (!data) return <section className="panel absence-panel"><h2>Family billing</h2><p>Billing access has not been granted for this family account. Contact your organization for help.</p></section>;
  const invoice = data.invoices.find(item => item.id === selected);
  const balances = new Map([[data.currency, 0]]);
  for (const item of data.invoices) if (item.outstanding) balances.set(item.currency, (balances.get(item.currency) ?? 0) + item.outstanding);
  return <>
    <section className="panel absence-panel"><h2>{data.account.name}</h2>
      <p><strong>Current amount due</strong> · {[...balances.entries()].map(([currency, balance]) => money(balance, currency)).join(' · ')}</p>
      <h3>Upcoming billing periods</h3>
      <ul>{data.upcoming.map((period, index) => <li key={period.group + period.start + index}>
        {period.group && period.group + ' · '}{period.start} through {period.end}
      </li>)}</ul>
      {data.zelleRecipient && <p>Pay by Zelle to <strong>{data.zelleRecipient}</strong>{data.zelleMemo && <><br/>{data.zelleMemo}</>}</p>}
    </section>
    <section className="panel absence-panel"><h2>Family invoices</h2>
      {data.invoices.length === 0 && <p>No invoices have been issued.</p>}
      <div className="management-list">{data.invoices.map(item => <div className="management-row" key={item.id}>
        <div className="management-main"><strong>Invoice #{item.number} · {invoiceStatus(item)}</strong><small>Due {day(item.dueDate)} · {money(item.outstanding, item.currency)} outstanding</small></div>
        <button className="secondary-button" aria-expanded={selected === item.id} onClick={() => setSelected(selected === item.id ? '' : item.id)}>{selected === item.id ? 'Close invoice' : 'View invoice'}</button>
      </div>)}</div>{invoice && <InvoiceDocument invoice={invoice}/>}
    </section>
    <section className="panel absence-panel"><h2>Payment history</h2>
      {data.payments.length ? <ul>{data.payments.map(p => <li key={p.id}>{day(p.paidOn)} · Zelle · {money(p.amount, p.currency)}
        {p.reversedOn ? ' · Reversed ' + day(p.reversedOn) : p.unapplied ? ' · ' + money(p.unapplied, p.currency) + ' unapplied' : ''}</li>)}</ul> : <p>No payments recorded.</p>}
    </section>
  </>;
}
export type {ParentBilling};
