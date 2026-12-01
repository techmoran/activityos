'use client';

import Link from 'next/link';
import {LoaderCircle, Search} from 'lucide-react';
import React, {useState} from 'react';
import {ManagementShell} from './management-shell';
import {BillingAccounts, type FamilyAccounts} from './billing-accounts';
import {InvoiceDocument, invoiceStatus, type Invoice, type ManualLine, type Payment} from './billing-invoice';
import {amountStep, BillingMessages, day, field, formValues, majorAmount, minorAmount, money, person, useBillingAction, useBillingData, writeBilling} from './billing-common';

import {paymentTabs} from '@/lib/payment-tabs';
type Tab = typeof paymentTabs[number][0];
type Report = {currency: string; billed: number; collected: number; outstanding: number; overdue: number; trends: {month: string; amount: number}[]};
type Workspace = {today: string; from: string; to: string; currency: string; groups: Report[]; invoices: Invoice[]; payments: Payment[]};
type RunPreview = {warnings: string[]; drafts: {accountId: string; runDate: string; dueDate: string; details: Invoice['details']; total: number; currency: string}[]};

export function PaymentsWorkspace({tab, student, status, account}: {tab: Tab; student?: string; status?: string; account?: string}) {
  const [range, setRange] = useState('');
  const data = useBillingData<Workspace>(tab === 'accounts' ? null : '/overview' + range);
  const directory = useBillingData<FamilyAccounts>(tab === 'overview' ? null : '/accounts');
  return <ManagementShell active="payments" title="Payments">
    <div className="welcome-row payments-action-header"><div><h1>Payments</h1><p>Manage tuition, invoices and recorded payments.</p></div><Link className="secondary-button payments-action-link" href="/settings/billing-settings">Billing settings</Link></div>
    <nav aria-label="Payments" className="attendance-section-navigation">{paymentTabs.map(([id, label]) =>
      <Link className={tab === id ? 'primary-button' : 'secondary-button'} aria-current={tab === id ? 'page' : undefined} key={id} href={id === 'overview' ? '/payments' : `/payments?tab=${id}`}>{label}</Link>)}</nav>
    {(data.error || directory.error) && <div className="error-banner" role="alert"><span>{data.error || directory.error}</span><button onClick={() => {data.reload(); directory.reload();}}>Try again</button></div>}
    {tab === 'accounts' && directory.data && <BillingAccounts directory={directory.data} student={student} reload={directory.reload}/>}
    {tab === 'overview' && data.data && <Overview data={data.data} onRange={(from, to) => setRange(`?from=${from}&to=${to}`)}/>}
    {tab === 'invoices' && data.data && directory.data && <Invoices key={(status ?? '') + (account ?? '')} data={data.data} directory={directory.data} reload={data.reload} initialStatus={status} initialAccount={account}/>}
    {tab === 'transactions' && data.data && directory.data && <Transactions data={data.data} directory={directory.data} reload={data.reload}/>}
    {!(data.error || directory.error) && (tab === 'accounts' ? !directory.data : !data.data || (tab !== 'overview' && !directory.data)) && <div className="panel management-state" role="status"><LoaderCircle className="spin" size={18}/> Loading payments…</div>}
  </ManagementShell>;
}

function Overview({data, onRange}: {data: Workspace; onRange: (from: string, to: string) => void}) {
  return <>
    <section className="panel absence-panel"><h2>Reporting period</h2>
      <form className="management-form" onSubmit={event => {const form = formValues(event); onRange(field(form, 'from'), field(form, 'to'));}}>
        <div className="form-grid"><label>From<input name="from" type="date" defaultValue={data.from} required/></label>
          <label>Through<input name="to" type="date" defaultValue={data.to} required/></label></div>
        <div><button className="secondary-button">Update reporting period</button></div>
      </form>
    </section>
    {data.groups.map(group => <section key={group.currency} className="absence-panel">
      <h2>{group.currency}</h2>
      <div className="detail-stats billing-stats">{([
        ['Total billed', group.billed, 'Issued invoice periods in range'],
        ['Total collected', group.collected, 'Payments less reversals by cash date'],
        ['Outstanding balance', group.outstanding, 'Current, across all periods'],
        ['Overdue balance', group.overdue, 'Current, past invoice due date']
      ] as const).map(([label, value, note]) => <div className="stat-card" key={label}><div className="stat-label">{label}</div>
        <div className="stat-value small-value">{money(value, group.currency)}</div><div className="stat-note">{note}</div></div>)}</div>
      <h3>Collections by payment month</h3>
      {group.trends.length ? <ul>{group.trends.map(row => <li key={row.month}>{row.month} · {money(row.amount, group.currency)}</li>)}</ul> : <p>No collections in this range.</p>}
    </section>)}
    <section className="panel absence-panel">
      <div className="panel-header payments-action-header"><h2>Recent invoices</h2><Link className="secondary-button payments-action-link" href="/payments?tab=invoices">View invoices</Link></div>
      <div className="student-table-wrap"><table className="student-table" aria-label="Recent invoices">
        <thead><tr><th>Family / Invoice</th><th>Status</th><th>Total</th></tr></thead>
        <tbody>{data.invoices.slice(0, 5).map(invoice => <tr key={invoice.id}><td>{invoice.details.family} · {invoice.number ? `#${invoice.number}` : 'Draft'}</td>
          <td>{invoiceStatus(invoice)}</td><td>{money(invoice.total, invoice.currency)}</td></tr>)}
          {!data.invoices.length && <tr><td className="table-empty" colSpan={3}>No invoices yet.</td></tr>}</tbody>
      </table></div>
    </section>
    <section className="panel absence-panel">
      <div className="panel-header payments-action-header"><h2>Recent payments</h2><Link className="secondary-button payments-action-link" href="/payments?tab=transactions">View transactions</Link></div>
      <div className="student-table-wrap"><table className="student-table" aria-label="Recent payments">
        <thead><tr><th>Date</th><th>Status</th><th>Amount</th></tr></thead>
        <tbody>{data.payments.slice(0, 5).map(payment => <tr key={payment.id}><td>{day(payment.paidOn)}</td><td>{payment.reversedOn ? 'Reversed' : 'Recorded'}</td>
          <td>{money(payment.amount, payment.currency)}</td></tr>)}
          {!data.payments.length && <tr><td className="table-empty" colSpan={3}>No payments recorded.</td></tr>}</tbody>
      </table></div>
    </section>
  </>;
}

function AccountSelect({accounts, name = 'account', optional = false, value, onChange}: {accounts: FamilyAccounts['accounts']; name?: string;
  optional?: boolean; value?: string; onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void}) {
  return <select name={name} required={!optional} defaultValue={onChange ? undefined : ''} value={value} onChange={onChange}>
    <option value="">{optional ? 'All billing accounts' : 'Select a billing account'}</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
  </select>;
}

function Invoices({data, directory, reload, initialStatus, initialAccount}: {data: Workspace; directory: FamilyAccounts; reload: () => void; initialStatus?: string; initialAccount?: string}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(initialStatus ?? '');
  const [billingAccount, setBillingAccount] = useState(initialAccount ?? '');
  const [period, setPeriod] = useState('');
  const [selected, setSelected] = useState('');
  const [manual, setManual] = useState(false);
  const [preview, setPreview] = useState<RunPreview>();
  const action = useBillingAction();
  const visible = data.invoices.filter(invoice => (!billingAccount || invoice.accountId === billingAccount) && (!status || (status === 'OVERDUE' ? invoice.overdue : status === invoice.status)) &&
    (!period || invoice.details.tuition.some(line => line.start.slice(0, 7) <= period && line.end.slice(0, 7) >= period) ||
      (!invoice.details.tuition.length && invoice.runDate?.startsWith(period))) &&
    [invoice.number, invoice.details.family, ...invoice.details.tuition.map(line => line.student)].join(' ').toLowerCase().includes(query.toLowerCase()));
  const invoice = data.invoices.find(item => item.id === selected);
  return <>
    <section id="generate-invoices" className="panel absence-panel"><h2>Generate invoice drafts</h2>
      <BillingMessages error={action.error} notice={action.notice}/>
      <form className="management-form" onSubmit={event => {
        const form = formValues(event);
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const accountId = field(form, 'account');
        const date = field(form, 'date');
        const payload = {date, ...(accountId ? {accountId} : {})};
        void action.run(async () => {
          if (submitter?.value === 'generate') {
            const outcome = await writeBilling<{invoiceIds: string[]}>('/runs', 'POST', payload);
            setPreview(undefined);
            if (!outcome.invoiceIds.length) {setPreview({drafts: [], warnings: []});}
            if (outcome.invoiceIds.length === 1) setSelected(outcome.invoiceIds[0]);
            reload();
          } else setPreview(await writeBilling<RunPreview>('/runs/preview', 'POST', payload));
        }, submitter?.value === 'generate' ? 'Billing run completed. Review any new drafts below.' : undefined);
      }}>
        <div className="form-grid"><label>Run date<input name="date" type="date" defaultValue={data.today} required/></label>
          <label>Family account<AccountSelect accounts={directory.accounts} optional/></label></div>
        <div className="billing-actions"><button className="secondary-button" disabled={action.busy}>Preview run</button>
          <button className="primary-button" value="generate" disabled={action.busy}>Generate drafts</button></div>
      </form>
      {preview && <div><h3>Draft preview</h3>
        {preview.warnings.map(warning => <p key={warning} role="alert">{warning}</p>)}
        {!preview.drafts.length && <p>No new charges for this run. Check the run date, effective class pricing and student enrollment on the selected billing account. Tuition already on an invoice is excluded.</p>}
        {preview.drafts.map(draft => <InvoiceDocument key={draft.accountId + draft.runDate}
          invoice={{...draft, id: draft.accountId, manual: [], number: null, issuedAt: null, outstanding: 0, paid: 0, overdue: false, status: 'DRAFT'}} admin/>)}
      </div>}
      <button className="secondary-button" onClick={() => setManual(value => !value)}>{manual ? 'Close one-time invoice form' : 'New one-time invoice'}</button>
      {manual && <ManualDraft data={data} directory={directory} onSaved={id => {setSelected(id); setManual(false); reload();}}/>}
    </section>
    <section className="panel">
      <div className="table-toolbar">
        <label className="search-box"><Search size={16}/><input aria-label="Search invoices" placeholder="Search family, student or invoice number" type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <label>Family <AccountSelect accounts={directory.accounts} optional value={billingAccount} onChange={event=>setBillingAccount(event.target.value)}/></label>
        <label>Billing month <input type="month" value={period} onChange={event => setPeriod(event.target.value)}/></label>
        <label>Payment status <select value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">All statuses</option>{['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID'].map(option => <option key={option} value={option}>{option.toLowerCase().replaceAll('_', ' ')}</option>)}</select></label>
      </div>
      <div className="student-table-wrap"><table className="student-table" aria-label="Invoices">
        <thead><tr><th>Family / Invoice</th><th>Status</th><th>Due date</th><th>Total</th><th>Actions</th></tr></thead>
        <tbody>{visible.map(item => <tr key={item.id}><td><strong>{item.details.family}</strong> · {item.number ? `Invoice #${item.number}` : 'Draft'}</td>
          <td><span className={`status-pill ${item.status === 'PAID' ? 'status-active' : 'status-inactive'}`}>{invoiceStatus(item)}</span></td>
          <td>{day(item.dueDate)}</td><td>{money(item.total, item.currency)}</td><td><button className="secondary-button" aria-expanded={selected === item.id} onClick={() => setSelected(selected === item.id ? '' : item.id)}>{selected === item.id ? 'Close' : 'View invoice'}</button></td></tr>)}
          {!visible.length && <tr><td className="table-empty" colSpan={5}>{data.invoices.length ? 'No invoices match these filters.' : 'No invoices yet. Preview a billing run to get started.'}</td></tr>}
        </tbody></table></div>
      {invoice && <div className="absence-panel"><InvoiceActions key={invoice.id} invoice={invoice} reload={reload} directory={directory}/></div>}
    </section>
  </>;
}

function ManualDraft({data, directory, onSaved}: {data: Workspace; directory: FamilyAccounts; onSaved: (id: string) => void}) {
  const action = useBillingAction();
  const [commandId] = useState(() => crypto.randomUUID());
  return <form className="management-form billing-form" onSubmit={event => {
    const form = formValues(event);
    void action.run(async () => {
      const result = await writeBilling<{id: string}>('/invoices', 'POST', {
        commandId, accountId: field(form, 'account'), ...(field(form, 'dueDate') ? {dueDate: field(form, 'dueDate')} : {}),
        lines: [{type: 'ONE_TIME', reason: field(form, 'reason'), amount: minorAmount(field(form, 'amount'), data.currency)}]
      });
      onSaved(result.id);
    });
  }}>
    <BillingMessages error={action.error}/>
    <div className="form-grid"><label>Billing account<AccountSelect accounts={directory.accounts}/></label>
      <label>Description<input name="reason" maxLength={500} required/></label>
      <label>Amount ({data.currency})<input name="amount" type="number" step={amountStep(data.currency)} min={amountStep(data.currency)} required/></label>
      <label>Due date (optional)<input name="dueDate" type="date"/></label></div>
    <div><button className="primary-button" disabled={action.busy}>Save one-time draft</button></div>
  </form>;
}

function InvoiceActions({invoice, reload, directory}: {invoice: Invoice; reload: () => void; directory: FamilyAccounts}) {
  const account = directory.accounts.find(item => item.id === invoice.accountId);
  const students = directory.students.filter(student => account?.students.some(item => item.studentId === student.id));
  const action = useBillingAction();
  const [entries, setEntries] = useState<{key: number; line: ManualLine; amountText?: string}[]>(() => invoice.manual.map((line, key) => ({key, line})));
  const [nextKey, setNextKey] = useState(entries.length);
  const [creditKey, setCreditKey] = useState(() => crypto.randomUUID());
  const path = '/invoices/' + invoice.id;
  function update(key: number, changes: Partial<ManualLine>) {
    setEntries(rows => rows.map(entry => entry.key === key ? {...entry, line: {...entry.line, ...changes}} : entry));
  }
  return <div className="billing-form"><InvoiceDocument invoice={invoice} admin/>
    <BillingMessages error={action.error} notice={action.notice}/>
    {invoice.status === 'DRAFT' && <>
      <form className="management-form" onSubmit={event => {
        const form = formValues(event);
        void action.run(async () => {
          await writeBilling(path, 'PATCH', {dueDate: field(form, 'dueDate'), reviewedMidPeriod: form.has('reviewed'), lines: entries.map(({line, amountText}) => ({type: line.type, reason: line.reason, amount: amountText === undefined ? line.amount : minorAmount(amountText, invoice.currency), studentId: line.studentId}))});
          reload();
        }, 'Draft saved.');
      }}>
        <h3>Draft adjustments</h3>
        {entries.map(({key, line, amountText}) => <div className="form-grid" key={key}>
          <label>Item type<select value={line.type} onChange={e => update(key, {type: e.target.value})}>
            <option value="ADJUSTMENT">Adjustment</option><option value="DISCOUNT">Discount</option><option value="ONE_TIME">One-time charge</option><option value="CREDIT">Credit</option>
          </select></label>
          <label>Student (optional)<select value={line.studentId ?? ''} onChange={e => update(key, {studentId: e.target.value || undefined})}>
            <option value="">Entire family</option>{students.map(student => <option key={student.id} value={student.id}>{person(student)}</option>)}
          </select></label>
          <label>Reason<input value={line.reason} required maxLength={500} onChange={e => update(key, {reason: e.target.value})}/></label>
          <label>Amount ({invoice.currency})<input type="number" step={amountStep(invoice.currency)} value={amountText ?? majorAmount(line.amount, invoice.currency)} required onChange={e => {const value = e.target.value; setEntries(rows => rows.map(row => row.key === key ? {...row, amountText: value} : row));}}/></label>
          <button type="button" className="secondary-button" onClick={() => setEntries(rows => rows.filter(entry => entry.key !== key))}>Remove line</button>
        </div>)}
        <div className="billing-actions"><button type="button" className="secondary-button" onClick={() => {
          setEntries(rows => [...rows, {key: nextKey, line: {type: 'ADJUSTMENT', reason: '', amount: 0}}]); setNextKey(value => value + 1);
        }}>Add adjustment</button></div>
        <label>Payment due date<input name="dueDate" type="date" defaultValue={day(invoice.dueDate)} required/></label>
        {invoice.details.tuition.some(line => line.midPeriod) && <label className="scheduling-checkbox" key={String(invoice.details.reviewedMidPeriod)}>
          <input type="checkbox" name="reviewed" defaultChecked={invoice.details.reviewedMidPeriod}/> I reviewed the proposed mid-period tuition.</label>}
        <div className="billing-actions"><button className="secondary-button" disabled={action.busy}>Save draft changes</button>
          <button type="button" className="secondary-button" disabled={action.busy} onClick={() => void action.run(async () => {
            await writeBilling(path + '/refresh', 'POST'); reload();
          }, 'Tuition recalculated.')}>Refresh tuition</button>
          <button type="button" className="primary-button" disabled={action.busy} onClick={() => {
            if (window.confirm('Issue the saved draft? Its financial snapshot will be locked.')) void action.run(async () => {
              await writeBilling(path + '/issue', 'POST'); reload();
            }, 'Invoice issued.');
          }}>Issue saved draft</button></div>
      </form>
    </>}
    {invoice.issuedAt && invoice.outstanding > 0 && <details><summary>Issue credit note</summary>
      <form key={creditKey} className="management-form" onSubmit={event => {
        const form = formValues(event);
        if (window.confirm('Issue this credit note?')) void action.run(async () => {
          await writeBilling(path + '/credits', 'POST', {commandId: creditKey, amount: minorAmount(field(form, 'amount'), invoice.currency), reason: field(form, 'reason')});
          setCreditKey(crypto.randomUUID()); reload();
        }, 'Credit note issued.');
      }}>
        <label>Credit amount ({invoice.currency})<input name="amount" type="number" step={amountStep(invoice.currency)} min={amountStep(invoice.currency)} max={majorAmount(invoice.outstanding, invoice.currency)} required/></label>
        <label>Credit reason<input name="reason" required maxLength={500}/></label>
        <div><button className="secondary-button" disabled={action.busy}>Issue credit note</button></div>
      </form></details>}
    {invoice.status !== 'VOID' && <details><summary>Void invoice</summary>
      <form className="management-form" onSubmit={event => {
        const form = formValues(event);
        if (window.confirm('Void this invoice?')) void action.run(async () => {
          await writeBilling(path + '/void', 'POST', {reason: field(form, 'reason')}); reload();
        }, 'Invoice voided.');
      }}>
        <label>Void reason<input name="reason" required maxLength={500}/></label><div><button className="secondary-button" disabled={action.busy}>Void invoice</button></div>
      </form></details>}
  </div>;
}

function AllocationFields({invoices, currency, payment}: {invoices: Invoice[]; currency: string; payment?: Payment}) {
  return <fieldset><legend>Invoice allocations ({currency})</legend>
    <p>Leave an amount blank to keep it unapplied.</p>
    {invoices.length ? invoices.map(invoice => {
      const current = payment?.allocations?.find(row => row.invoiceId === invoice.id)?.amount ?? 0;
      return <label key={invoice.id}>Invoice #{invoice.number} · {money(invoice.outstanding + current, currency)} available
        <input name={'allocation:' + invoice.id} type="number" step={amountStep(currency)} min="0" max={majorAmount((invoice.outstanding + current), currency)} defaultValue={current ? majorAmount(current, currency) : undefined}/></label>;
    }) : <p>No issued invoices have an allocatable balance.</p>}
  </fieldset>;
}
const allocationsFrom = (form: FormData, currency: string) => [...form.entries()].flatMap(([key, value]) =>
  key.startsWith('allocation:') && Number(value) > 0 ? [{invoiceId: key.slice(11), amount: minorAmount(String(value), currency)}] : []);

function Transactions({data, directory, reload}: {data: Workspace; directory: FamilyAccounts; reload: () => void}) {
  const [account, setAccount] = useState('');
  const [selected, setSelected] = useState('');
  const [nonce, setNonce] = useState(0);
  const action = useBillingAction();
  const eligible = (accountId: string | undefined, payment?: Payment) => data.invoices.filter(invoice =>
    invoice.accountId === accountId && invoice.currency === (payment?.currency ?? 'USD') &&
    invoice.issuedAt && invoice.status !== 'VOID' && (invoice.outstanding > 0 || payment?.allocations?.some(a => a.invoiceId === invoice.id)));
  return <>
    <section className="panel absence-panel"><h2>Record an external Zelle payment</h2>
      <BillingMessages error={action.error} notice={action.notice}/>
      <form key={nonce} className="management-form" onSubmit={event => {
        const form = formValues(event);
        void action.run(async () => {
          await writeBilling('/payments', 'POST', {accountId: account, amount: minorAmount(field(form, 'amount'), 'USD'), paidOn: field(form, 'paidOn'),
            currency: 'USD', method: 'ZELLE', reference: field(form, 'reference'), notes: field(form, 'notes'), allocations: allocationsFrom(form, 'USD')});
          setNonce(value => value + 1); setAccount(''); reload();
        }, 'Payment recorded.');
      }}>
        <div className="form-grid">
          <label>Family billing account<AccountSelect accounts={directory.accounts} value={account} onChange={event => setAccount(event.target.value)}/></label>
          <label>Payment amount (USD)<input name="amount" type="number" step="0.01" min="0.01" required/></label>
          <label>Payment date<input name="paidOn" type="date" defaultValue={data.today} max={data.today} required/></label>
          <label>Zelle transaction reference<input name="reference" maxLength={180} required/></label>
        </div>
        <label>Notes<textarea name="notes" maxLength={500}/></label>
        {account && <AllocationFields key={account} invoices={eligible(account)} currency="USD"/>}
        <div><button className="primary-button" disabled={action.busy}>Record payment</button></div>
      </form>
    </section>
    <section className="panel">
      <div className="student-table-wrap"><table className="student-table" aria-label="Transactions">
      <thead><tr><th>Family</th><th>Date</th><th>Reference</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{data.payments.map(payment => <tr key={payment.id}>
        <td><strong>{directory.accounts.find(row => row.id === payment.accountId)?.name}</strong></td>
        <td>{day(payment.paidOn)}</td><td>{payment.reference}</td><td>{money(payment.amount, payment.currency)}</td>
        <td>{payment.reversedOn ? `Reversed ${day(payment.reversedOn)}` : `${money(payment.amount - (payment.allocations ?? []).reduce((sum, row) => sum + row.amount, 0), payment.currency)} unapplied`}</td>
        <td><button type="button" className="secondary-button" aria-expanded={selected === payment.id} onClick={() => setSelected(selected === payment.id ? '' : payment.id)}>Payment details</button></td>
      </tr>)}
      {!data.payments.length && <tr><td className="table-empty" colSpan={6}>No payments recorded.</td></tr>}</tbody></table></div>
      {data.payments.filter(payment => payment.id === selected).map(payment => <article className="absence-panel" key={payment.id}>
        {selected === payment.id && <><p>{payment.notes}</p>
          {!payment.reversedOn && <>
            <form className="management-form" onSubmit={event => {
              const form = formValues(event);
              void action.run(async () => {
                await writeBilling('/payments/' + payment.id + '/allocations', 'PUT', {allocations: allocationsFrom(form, payment.currency)}); reload();
              }, 'Allocations saved.');
            }}>
              <AllocationFields invoices={eligible(payment.accountId, payment)} currency={payment.currency} payment={payment}/>
              <div><button className="secondary-button" disabled={action.busy}>Save allocations</button></div>
            </form>
            <form className="management-form" onSubmit={event => {
              const form = formValues(event);
              if (window.confirm('Reverse this recorded payment?')) void action.run(async () => {
                await writeBilling('/payments/' + payment.id + '/reverse', 'POST', {reason: field(form, 'reason')}); reload();
              }, 'Payment reversed.');
            }}>
              <label>Reversal reason<input name="reason" required maxLength={500}/></label>
              <div><button className="secondary-button" disabled={action.busy}>Reverse payment</button></div>
            </form>
          </>}
        </>}
      </article>)}
    </section>
  </>;
}
