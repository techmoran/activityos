'use client';

import React, {useState} from 'react';
import Link from 'next/link';
import {LoaderCircle} from 'lucide-react';
import {ManagementShell} from './management-shell';
import {ReportingNavigation} from './reporting-navigation';
import {field, formValues, money} from './billing-common';
import {useReport, type DateRange, type EnrollmentTrend, type Finance} from '@/lib/reporting-api';

export function ReportStatus({loading, error, retry}: {loading: boolean; error?: string; retry: () => void}) {
  if (error) return <div className="error-banner" role="alert"><span>{error}</span><button onClick={retry}>Try again</button></div>;
  if (loading) return <p className="management-state" role="status"><LoaderCircle size={17} className="spin"/> Loading report…</p>;
  return null;
}

export function ReportTable({label, columns, children, empty}: {label: string; columns: string[]; children: React.ReactNode; empty?: string}) {
  return <div className="student-table-wrap" tabIndex={0} role="region" aria-label={label + ' table'}>
    <table className="student-table" aria-label={label}>
      <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{empty ? <tr><td colSpan={columns.length} className="table-empty">{empty}</td></tr> : children}</tbody>
    </table>
  </div>;
}

function DateFilter({range, apply}: {range: DateRange; apply: (range: DateRange) => void}) {
  return <form className="panel attendance-workspace-filters" aria-label="Report dates" onSubmit={event => {
    const form = formValues(event); apply({from: field(form, 'from'), to: field(form, 'to')});
  }}>
    <label>From date<input name="from" type="date" defaultValue={range.from} required/></label>
    <label>Through date<input name="to" type="date" defaultValue={range.to} required/></label>
    <button className="secondary-button">Apply dates</button>
  </form>;
}

function SummaryCards({items}: {items: Array<[string, number | string]>}) {
  return <div className="detail-stats billing-stats">{items.map(([label, value]) => <article key={label} className="stat-card">
    <div className="stat-label">{label}</div><div className="stat-value small-value">{value}</div>
  </article>)}</div>;
}

export function EnrollmentTrends({rows}: {rows: EnrollmentTrend[]}) {
  return <ReportTable label="Enrollment trends" columns={['Month', 'New enrollments', 'Ended enrollments']} empty={!rows.length ? 'No enrollment changes were recorded in this period.' : undefined}>
    {rows.map(row => <tr key={row.month}><th scope="row">{row.month}</th><td>{row.entered}</td><td>{row.ended}</td></tr>)}
  </ReportTable>;
}

type EnrollmentReport = DateRange & {timezone: string; active: number; entered: number; ended: number; trends: EnrollmentTrend[];
  groups: Array<{id: string; name: string; status: string; active: number; capacity: number}>};
export function EnrollmentReporting() {
  const [range, setRange] = useState<DateRange>();
  const report = useReport<EnrollmentReport>('/reporting/enrollment' + (range ? '?' + new URLSearchParams(range) : ''));
  const data = report.data;
  return <ManagementShell active="reporting" title="Enrollment reporting">
    <ReportingNavigation active="enrollment"/>
    <div className="welcome-row"><div><h1>Enrollment</h1><p>Enrollment changes and current class capacity.</p></div></div>
    {(range || data) && <DateFilter range={range ?? data!} apply={setRange}/>}
    <ReportStatus loading={report.loading} error={report.error} retry={report.reload}/>
    {data && <>
      <p className="attendance-workspace-note">{data.from} through {data.to} · {data.timezone}. Starts and exits use recorded effective dates. Active counts and capacity show the current roster.</p>
      <SummaryCards items={[[ 'Active enrollments now',data.active],['New in period',data.entered],['Ended in period',data.ended]]}/>
      <section className="panel absence-panel"><h2>Enrollment by class group</h2>
        <ReportTable label="Enrollment by class group" columns={['Class group','Status','Active enrollments','Capacity','Utilization']} empty={!data.groups.length ? 'No class groups have been created.' : undefined}>
          {data.groups.map(group => <tr key={group.id}><th scope="row"><Link href={'/class-groups/' + group.id}>{group.name}</Link></th><td>{group.status.toLowerCase()}</td>
            <td>{group.active}</td><td>{group.capacity}</td><td>{group.capacity ? (group.active / group.capacity).toLocaleString(undefined,{style:'percent',maximumFractionDigits:1}) : '—'}</td></tr>)}
        </ReportTable>
      </section>
      <section className="panel absence-panel"><h2>Monthly enrollment changes</h2><EnrollmentTrends rows={data.trends}/></section>
    </>}
  </ManagementShell>;
}

export function FinancialReporting() {
  const [range, setRange] = useState<DateRange>();
  const report = useReport<Finance>('/reporting/financial' + (range ? '?' + new URLSearchParams(range) : ''));
  const data = report.data;
  return <ManagementShell active="reporting" title="Financial reports">
    <ReportingNavigation active="financial"/>
    <div className="welcome-row"><div><h1>Financial Reports</h1><p>Tuition, collections and account balances.</p></div><Link className="secondary-button" href="/payments">Open Payments</Link></div>
    {(range || data) && <DateFilter range={range ?? data!} apply={setRange}/>}
    <ReportStatus loading={report.loading} error={report.error} retry={report.reload}/>
    {data && <>
      <p className="attendance-workspace-note">Invoiced amounts use the earliest billing-period start on each issued, non-void invoice, or its run date for one-time charges. Collections use payment and reversal dates. Outstanding, overdue and unapplied amounts are current balances.</p>
      {data.groups.map(group => {
        const amount = (value: number) => money(value, group.currency);
        return <section key={group.currency} className="panel absence-panel">
          <h2>{group.currency}</h2>
          <SummaryCards items={[[ 'Invoiced',amount(group.billed)],['Collected',amount(group.collected)],['Outstanding',amount(group.outstanding)],['Overdue',amount(group.overdue)]]}/>
          <SummaryCards items={[[ 'Discounts',amount(group.discounts)],['Manual adjustments',amount(group.adjustments)],['Credit notes issued in period',amount(group.creditNotes)],['Unapplied payments',amount(group.unapplied)]]}/>
          <h3>Collections by period</h3>
          <ReportTable label="Collections by period" columns={['Payment month','Net cash collected']} empty={!group.trends.length ? 'No payments or reversals in this period.' : undefined}>
            {group.trends.map(row => <tr key={row.month}><th scope="row">{row.month}</th><td>{amount(row.amount)}</td></tr>)}
          </ReportTable>
          <h3>Outstanding by billing account</h3>
          <ReportTable label="Outstanding by billing account" columns={['Billing account','Outstanding','Overdue']} empty={!group.accounts.length ? 'No outstanding balances.' : undefined}>
            {group.accounts.map(account => <tr key={account.id}><th scope="row"><Link href={'/payments?tab=invoices&account=' + account.id}>{account.name}</Link></th><td>{amount(account.outstanding)}</td><td>{amount(account.overdue)}</td></tr>)}
          </ReportTable>
        </section>;
      })}
    </>}
  </ManagementShell>;
}
