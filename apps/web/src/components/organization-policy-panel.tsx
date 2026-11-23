'use client';
import React, { useEffect, useRef, useState } from 'react';
import { apiRequest, ApiError, jsonBody, type PaginationMetadata } from '@/lib/management-api';
import { policyDate, type PolicyRule, type PolicyVersion } from '@/lib/policy-api';
import type { PolicyInstantResult } from '@/lib/organization-policy';
import { PolicySummary } from './policy-summary';
import { BookingConfirmDialog } from './booking-confirm-dialog';
import { DirectoryPagination } from './directory-pagination';

type Page = {items:PolicyVersion[];pagination:PaginationMetadata};
type View = {asOf:string;current:PolicyRule|null;upcoming?:PolicyVersion[];scheduled:Page;history:Page};
function errorText(error:unknown){return error instanceof ApiError ? [error.message,...Object.values(error.fields??{})].filter((v,i,a)=>a.indexOf(v)===i).join(' ') : error instanceof Error ? error.message : 'Could not complete the policy request. Please retry.';}
export function OrganizationPolicyPanel(){
  const [view,setView]=useState<View|null>(null),[zone,setZone]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[success,setSuccess]=useState(''),[refresh,setRefresh]=useState(0);
  const [historyPage,setHistoryPage]=useState(1),[scheduledPage,setScheduledPage]=useState(1),[pageSize,setPageSize]=useState<10|25|50>(25);
  const [creating,setCreating]=useState(false),[date,setDate]=useState(''),[time,setTime]=useState('09:00'),[notice,setNotice]=useState('24'),[enabled,setEnabled]=useState(false),[resolution,setResolution]=useState('');
  const [formError,setFormError]=useState(''),[busy,setBusy]=useState(false),[ambiguous,setAmbiguous]=useState<Extract<PolicyInstantResult,{kind:'AMBIGUOUS'}>|null>(null);
  const [savedPolicy,setSavedPolicy]=useState<(PolicyVersion & PolicyRule)|null>(null);
  const formErrorRef=useRef<HTMLParagraphElement|null>(null);
  useEffect(()=>{if(formError)formErrorRef.current?.focus();},[formError]);
  const command=useRef<AbortController|null>(null),lock=useRef(false);
  const [legacy,setLegacy]=useState<PolicyVersion|null>(null),[reason,setReason]=useState('');
  useEffect(()=>()=>command.current?.abort(),[]);
  useEffect(()=>{
    const abort=new AbortController();
    Promise.all([apiRequest<View>(`/organization/credit-policy?${new URLSearchParams({historyPage:String(historyPage),scheduledPage:String(scheduledPage),pageSize:String(pageSize)})}`,{signal:abort.signal}),apiRequest<{timezone:string}>('/organization',{signal:abort.signal})])
      .then(([data,org])=>{if(abort.signal.aborted)return;if(!data.scheduled?.pagination||!data.history?.pagination)throw Error('A compatible organization policy API is required.');setView(data);setZone(org.timezone);setError('');if(data.history.pagination.page!==historyPage)setHistoryPage(data.history.pagination.page);if(data.scheduled.pagination.page!==scheduledPage)setScheduledPage(data.scheduled.pagination.page);})
      .catch(cause=>{if(!abort.signal.aborted)setError(errorText(cause));}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return()=>abort.abort();
  },[historyPage,scheduledPage,pageSize,refresh]);
  // Refresh at the next effective boundary and on return to the tab. No history writes.
  useEffect(()=>{
    if(!view)return;
    const boundary=view.current?.effectiveTo ?? view.upcoming?.[0]?.effectiveFrom ?? view.scheduled.items[0]?.effectiveFrom;
    const delay=boundary?Math.max(100,Math.min(60000,Date.parse(boundary)-Date.parse(view.asOf)+100)):60000;
    const timer=window.setTimeout(()=>setRefresh(n=>n+1),delay);
    const visible=()=>{if(document.visibilityState==='visible')setRefresh(n=>n+1);};
    document.addEventListener('visibilitychange',visible);
    return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
  },[view]);
  function open(){setCreating(true);setDate('');setTime('09:00');setNotice('24');setEnabled(false);setResolution('');setAmbiguous(null);setFormError('');setSuccess('');}
  function changed(){setResolution('');setAmbiguous(null);setFormError('');}
  async function create(){
    if(lock.current)return;
    if(!date||!/^\d{4}-\d\d-\d\d$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||notice.trim()===''||!Number.isInteger(Number(notice))||Number(notice)<0||Number(notice)>8760){setFormError('Choose an effective date and time, and whole notice hours from 0 to 8760.');return;}
    lock.current=true;setBusy(true);setFormError('');const abort=new AbortController();command.current=abort;let accepted=false;
    try{
      const params=new URLSearchParams({date,time,...(resolution?{resolution}:{})});
      const instant=await apiRequest<PolicyInstantResult>(`/organization/credit-policy/effective-instant?${params}`,{signal:abort.signal});
      if(abort.signal.aborted)return;
      if(instant.kind==='NONEXISTENT'){setFormError('This local time does not exist because the clocks move forward. Choose another time.');return;}
      if(instant.kind==='AMBIGUOUS'){setAmbiguous(instant);setFormError('This time occurs twice. Choose the earlier or later occurrence.');return;}
      if(Date.parse(instant.instant)<=Date.parse(instant.asOf)){setFormError('Effective From must be in the future in the organization timezone.');return;}
      const saved=await apiRequest<PolicyVersion>('/organization/credit-policy-versions',{method:'POST',...jsonBody({effectiveFrom:instant.instant,minimumNoticeHours:Number(notice),creditsEnabled:enabled,eligibleAbsenceStatuses:['ABSENT','EXCUSED'],creditQuantity:1,creditLifetimeDays:30}),signal:abort.signal});
      if(abort.signal.aborted)return;accepted=true;setCreating(false);
      const readBack=await apiRequest<Page>('/organization/credit-policy-versions?page=1&pageSize=25',{signal:abort.signal});
      const persisted=readBack.items.find(p=>p.id===saved.id);
      if(!persisted||Date.parse(persisted.effectiveFrom)!==Date.parse(instant.instant)||persisted.minimumNoticeHours!==Number(notice)||persisted.creditsEnabled!==enabled)throw Error('The save response was received, but the persisted policy could not be verified. Refresh policies before retrying; do not create a duplicate.');
      if(!abort.signal.aborted){setSavedPolicy({...persisted,minimumNoticeHours:Number(notice)});setScheduledPage(1);setSuccess('Policy created and verified. It stays Scheduled until its effective time.');setRefresh(n=>n+1);}
    }catch(cause){if(!abort.signal.aborted){if(accepted)setError(errorText(cause));else setFormError(errorText(cause));}}
    finally{lock.current=false;if(!abort.signal.aborted)setBusy(false);}
  }
  async function approveLegacy(){
    if(!legacy||lock.current)return;if(!reason.trim()){setFormError('Enter a reason for approving this exact legacy version.');return;}
    lock.current=true;setBusy(true);setFormError('');const abort=new AbortController();command.current=abort;
    try{await apiRequest(`/organization/credit-policy-versions/${legacy.id}/legacy-approval`,{method:'POST',...jsonBody({reason:reason.trim()}),signal:abort.signal});if(!abort.signal.aborted){setLegacy(null);setSuccess('Legacy policy approval recorded.');setRefresh(n=>n+1);}}catch(cause){if(!abort.signal.aborted)setFormError(errorText(cause));}finally{lock.current=false;if(!abort.signal.aborted)setBusy(false);}
  }
  const legacyVersions=view?[...view.history.items,...(view.current?[view.current as PolicyVersion]:[])].filter(p=>p.creditsEnabled===null&&!p.legacyCreditApproval):[];
  function table(page:Page,kind:'Scheduled'|'Historical'){
    return <>{page.items.length===0?<p>{kind==='Scheduled'?'No scheduled policies.':'No previous policy versions.'}</p>:<div className="attendance-report-table"><table><caption>{kind} policy versions · {zone}</caption><thead><tr>{['Version','Effective period','Make-up credits','Minimum notice','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{page.items.map(p=><tr key={p.id}><td>Version {p.version}</td><td>{policyDate(p.effectiveFrom,zone)}{kind==='Historical'&&<> – {policyDate(p.effectiveTo,zone)} (exclusive)</>}</td><td>{p.creditsEnabled===null?'Legacy rules unconfirmed':p.creditsEnabled?'Enabled':'Disabled'}</td><td>{p.minimumNoticeHours} hours</td><td><span className="status-pill status-inactive">{kind}</span></td></tr>)}</tbody></table></div>}<DirectoryPagination pagination={page.pagination} onPageChange={kind==='Scheduled'?setScheduledPage:setHistoryPage} onPageSizeChange={size=>{setPageSize(size);setHistoryPage(1);setScheduledPage(1);}}/></>;
  }
  return <div className="organization-policy-page"><section className="welcome-row"><div><div className="eyebrow">ORGANIZATION DEFAULT</div><h1>Absence &amp; Make-up Policy</h1><p>Inherited by class groups unless they have an explicit override. Existing absences and credits retain their recorded policy.</p></div><button className="primary-button" disabled={loading||!!error||!view} onClick={open}>+ New Policy</button></section>
    {loading&&<p role="status">Loading organization policy…</p>}{error&&<p role="alert">{error}</p>}{success&&<p role="status" className="success-message">{success}</p>}
    <p>Organization timezone: {zone||'Loading…'}</p><button className="secondary-button" onClick={()=>setRefresh(n=>n+1)}>Refresh policies</button>
    {savedPolicy&&<section className="panel absence-panel" aria-label="Saved policy confirmation"><h2>Saved policy · Version {savedPolicy.version}</h2><p>Persisted configuration verified · {Date.parse(savedPolicy.effectiveFrom)>Date.parse(view?.asOf??new Date().toISOString())?'Scheduled':'Effective'}</p><PolicySummary policy={savedPolicy} source="ORGANIZATION" timeZone={zone}/></section>}
    {view&&<><section className="panel absence-panel" aria-labelledby="active-policy-title"><h2 id="active-policy-title">Active Policy</h2>{view.current?<><span className="status-pill status-active">Active</span><p>Effective now</p><PolicySummary policy={view.current} source="ORGANIZATION" timeZone={zone}/></>:<p>{view.scheduled.pagination.totalRecords?'No policy is effective now. A scheduled version becomes effective only at its configured time.':'No policy has been configured. Create a future policy to get started.'}</p>}<small>As of {policyDate(view.asOf,zone)}. Effective policies apply from their configured boundary; creating a policy does not activate it immediately.</small></section>
      <section className="panel absence-panel" aria-labelledby="scheduled-title"><h2 id="scheduled-title">Scheduled Policies</h2>{table(view.scheduled,'Scheduled')}</section>
      <section className="panel absence-panel" aria-labelledby="history-title"><h2 id="history-title">Policy History</h2>{table(view.history,'Historical')}</section>
      {!!legacyVersions.length&&<details className="panel absence-panel"><summary>Legacy policy approvals</summary><p>Explicit approvals affect only the selected unconfirmed legacy version. They do not edit its rules.</p>{legacyVersions.map(p=><button key={p.id} className="secondary-button" onClick={()=>{setLegacy(p);setReason('');setFormError('');}}>Approve legacy policy version {p.version}</button>)}</details>}
    </>}
    {creating&&<BookingConfirmDialog title="New Organization Policy" busy={busy} onClose={()=>setCreating(false)}><form className="management-form policy-create-form" onSubmit={e=>{e.preventDefault();void create();}} noValidate>
      <p>Draft · unsaved. No policy record exists until Save succeeds. Drafts are local to this open form; cancelling discards them.</p><p>Effective From uses {zone}. New versions never reassign historical absences. One credit · 720 elapsed hours · ABSENT or EXCUSED.</p>
      <label>Effective From date<input type="date" value={date} disabled={busy} onChange={e=>{setDate(e.target.value);changed();}}/></label><label>Effective From time<input type="time" step={60} value={time} disabled={busy} onChange={e=>{setTime(e.target.value);changed();}}/></label>
      <label>Minimum Notice (Hours)<input type="number" min={0} max={8760} step={1} value={notice} disabled={busy} onChange={e=>setNotice(e.target.value)}/></label><label className="policy-enable-row"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>Enable Make-up Credits</label>
      {ambiguous&&<fieldset><legend>Daylight-saving time occurrence</legend><label><input type="radio" name="dst-resolution" value="EARLIER" checked={resolution==='EARLIER'} disabled={busy} onChange={()=>setResolution('EARLIER')}/>Earlier · {policyDate(ambiguous.earlier,zone)}</label><label><input type="radio" name="dst-resolution" value="LATER" checked={resolution==='LATER'} disabled={busy} onChange={()=>setResolution('LATER')}/>Later · {policyDate(ambiguous.later,zone)}</label></fieldset>}
      {formError&&<p role="alert" tabIndex={-1} ref={formErrorRef}>{formError}</p>}<div className="modal-actions"><button type="submit" className="primary-button" disabled={busy}>{busy?'Saving…':'Create Policy'}</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setCreating(false)}>Cancel</button></div>
    </form></BookingConfirmDialog>}
    {legacy&&<BookingConfirmDialog title={`Approve legacy policy version ${legacy.version}`} busy={busy} onClose={()=>setLegacy(null)}><p>This is explicit approval for the attached legacy version, not a replacement of historical policy rules.</p><label>Legacy approval reason<textarea value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>{formError&&<p role="alert" tabIndex={-1} ref={formErrorRef}>{formError}</p>}<div className="modal-actions"><button className="primary-button" disabled={busy} onClick={()=>void approveLegacy()}>Confirm legacy approval</button><button className="secondary-button" disabled={busy} onClick={()=>setLegacy(null)}>Cancel</button></div></BookingConfirmDialog>}
  </div>;
}
