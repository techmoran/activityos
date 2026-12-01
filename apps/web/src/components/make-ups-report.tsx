'use client';

import React, {useState} from 'react';
import Link from 'next/link';
import {useDirectoryQueryState} from '@/lib/directory-query-state';
import {useReport} from '@/lib/reporting-api';
import {BookingConfirmDialog} from './booking-confirm-dialog';
import {ReplacementBooking} from './replacement-booking';
import {ManagementShell} from './management-shell';
import {ReportingNavigation} from './reporting-navigation';
import {LookupSelect} from './lookup-select';
import {ReportStatus, ReportTable} from './reporting-panels';

const states = {AVAILABLE:'Available',BOOKED:'Booked',COMPLETED:'Completed',MISSED:'Missed',EXPIRED:'Expired',
  HOLD:'On hold',INVALIDATED:'Invalidated',REVIEW:'Review required',REVOKED:'Revoked',FORFEITED:'Forfeited',
  OFFSET:'Applied to credit debt',NOT_YET_AVAILABLE:'Not yet available',CONSUMED:'Consumed',UNAVAILABLE:'Unavailable'} as const;
type Status = keyof typeof states;
type Row = {
  id: string; absenceId: string; studentId: string; firstName: string; lastName: string; groupId: string; groupName: string;
  originalAt: string; originalZone: string; originalSessionId: string | null; expiresAt: string; bookingId: string | null;
  replacementId: string | null; replacementAt: string | null; replacementZone: string | null; replacementGroup: string | null;
  sourceState: string; status: Status;
};
type Data = {rows: Row[]; counts: {status: Status; count: number}[]; total: number; timezone: string; pageSize: number};
const displayDate = (value: string, zone: string) => new Intl.DateTimeFormat(undefined, {timeZone: zone, dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value));

export function MakeUpsReport({reporting = false}: {reporting?: boolean}) {
  const [query, update] = useDirectoryQueryState();
  const expires = query.expiresWithin === '7';
  const [selected, setSelected] = useState<Row>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const status = Object.hasOwn(states, query.status) ? query.status : '';
  const params = new URLSearchParams({page: String(query.page)});
  if (status) params.set('status', status);
  if (query.search) params.set('search', query.search);
  if (query.studentId) params.set('studentId', query.studentId);
  if (query.classGroupId) params.set('classGroupId', query.classGroupId);
  if (expires) params.set('expiresWithin', '7');
  const report = useReport<Data>('/reporting/make-ups?' + params);
  const data = report.data;
  return <ManagementShell active={reporting ? 'reporting' : 'make-ups'} title="Make-ups">
    {reporting && <ReportingNavigation active="make-ups"/>}
    <div className="welcome-row"><div><h1>Make-ups</h1><p>Issued entitlements and their replacement classes.</p></div>
      <Link className="secondary-button" href={'/attendance/history?' + new URLSearchParams({...(query.studentId ? {studentId:query.studentId} : {}), ...(query.classGroupId ? {classGroupId:query.classGroupId} : {})})}>Absence and replacement history</Link></div>
    <div className="panel attendance-workspace-filters">
      <label>Search<input type="search" maxLength={120} value={query.search} placeholder="Student or class group" onChange={event=>update({search:event.target.value},true)}/></label>
      <LookupSelect<{id:string;firstName:string;lastName:string}> label="Student" endpoint="/students/lookup" status="ALL" value={query.studentId}
        onChange={studentId=>update({studentId},true)} renderOption={student=>student.firstName+' '+student.lastName}/>
      <LookupSelect<{id:string;name:string}> label="Class group" endpoint="/class-groups/lookup" status="ALL" value={query.classGroupId}
        onChange={classGroupId=>update({classGroupId},true)} renderOption={group=>group.name}/>
      <label>Status<select value={status} onChange={event=>update({status:event.target.value},true)}>
        <option value="">All statuses</option>{Object.entries(states).map(([key,label])=><option value={key} key={key}>{label}</option>)}
      </select></label>
      <label className="scheduling-checkbox"><input type="checkbox" checked={expires} onChange={event=>{update({expiresWithin:event.target.checked?'7':''},true);}}/>Expires through the next 7 days</label>
      <button className="secondary-button" onClick={()=>{update({expiresWithin:'',search:'',classGroupId:'',studentId:'',status:''},true);}}>Clear filters</button>
    </div>
    {notice && <p role="status" className="success-message">{notice}</p>}
    <ReportStatus loading={report.loading} error={report.error} retry={report.reload}/>
    {data && <>
      <div className="detail-stats billing-stats">{(['AVAILABLE','BOOKED','COMPLETED','EXPIRED'] as const).map(state=><button key={state} className="stat-card" type="button"
        aria-pressed={status === state} onClick={()=>update({status:status===state?'':state},true)}><span className="stat-label">{states[state]}</span>
        <span className="stat-value small-value">{data.counts.find(item=>item.status===state)?.count??0}</span></button>)}</div>
      <section className="panel absence-panel">
        <p className="attendance-workspace-note">Expiry dates use {data.timezone}. Completed means the submitted replacement attendance was present or late.</p>
        <ReportTable label="Make-up entitlements" columns={['Student','Class group','Original missed class','Expires','Replacement class','Status','Action']}
          empty={!data.rows.length ? 'No make-up entitlements match these filters.' : undefined}>
          {data.rows.map(row=><tr key={row.id}><th scope="row"><Link href={'/students/'+row.studentId}>{row.firstName} {row.lastName}</Link></th>
            <td><Link href={'/class-groups/'+row.groupId}>{row.groupName}</Link></td>
            <td><Link href={row.originalSessionId ? '/class-sessions?sessionId='+row.originalSessionId : '/absences/'+row.absenceId}>{displayDate(row.originalAt,row.originalZone)}</Link></td>
            <td>{displayDate(row.expiresAt,data.timezone)}</td><td>{row.replacementId && row.replacementAt && row.replacementZone ?
              <Link href={'/class-sessions?sessionId='+row.replacementId}>{row.replacementGroup} · {displayDate(row.replacementAt,row.replacementZone)}</Link> : '—'}</td>
            <td><span className={'status-pill '+(row.status==='AVAILABLE'?'status-active':'status-inactive')}>{states[row.status]}</span></td>
            <td>{row.status==='AVAILABLE'?<button className="primary-button" onClick={()=>setSelected(row)}>Book Make-up</button>:
              row.status==='REVIEW'?<Link className="secondary-button" href={'/make-up-bookings?absenceId='+row.absenceId}>Review</Link>:
              row.bookingId?<Link className="secondary-button" href={'/make-up-bookings/'+row.bookingId}>{row.status==='BOOKED'?'Manage booking':'View booking'}</Link>:
              <Link className="secondary-button" href={'/make-up-credits/'+row.id}>View entitlement</Link>}</td>
          </tr>)}
        </ReportTable>
        <div className="directory-pagination"><span>{data.total} matching entitlements</span><div className="directory-page-controls">
          <button className="secondary-button" disabled={query.page <= 1} onClick={()=>update({page:query.page-1})}>Previous</button>
          <span>Page {query.page}</span><button className="secondary-button" disabled={query.page*data.pageSize>=data.total} onClick={()=>update({page:query.page+1})}>Next</button>
        </div></div>
      </section>
    </>}
    {selected && <BookingConfirmDialog title="Book Replacement Class" wide busy={busy} onClose={()=>setSelected(undefined)}>
      <ReplacementBooking item={{
        id:selected.absenceId, student:{id:selected.studentId,firstName:selected.firstName,lastName:selected.lastName},
        classGroup:{id:selected.groupId,name:selected.groupName}, original:{startsAt:selected.originalAt,timeZone:selected.originalZone},
        entitlement:{id:selected.id,expiresAt:selected.expiresAt,availableQuantity:1,sourceState:selected.sourceState}, decision:null, review:null, bookings:[]
      }} onBusyChange={setBusy} onBooked={()=>{setSelected(undefined);setNotice('Replacement class booked.');report.reload();}}/>
    </BookingConfirmDialog>}
  </ManagementShell>;
}
