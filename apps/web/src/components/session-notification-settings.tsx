'use client';
import React,{useEffect,useState} from 'react';
import {apiRequest,apiRequestPaginated,jsonBody,type PaginatedResult} from '@/lib/management-api';
import {DirectoryPagination} from './directory-pagination';
import {NotificationToggleCard} from './notification-toggle-card';
export type SessionEmailPreferences={sessionReschedulesEnabled?:boolean;sessionCancellationsEnabled?:boolean;sessionQueue?:{pending:number;failed:number};delivery:{mode:string;ready:boolean;bookingReady?:boolean}};
type Entry={id:string;recipient:string;className:string;students:string[];type:string;createdAt:string;status:string};
export function SessionNotificationSettings<T extends SessionEmailPreferences>({settings,onSaved,disabled=false,onBusyChange}:{settings:T;onSaved:(saved:T)=>void;disabled?:boolean;onBusyChange:(busy:boolean)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[history,setHistory]=useState<PaginatedResult<Entry>|null>(null),[page,setPage]=useState(1),[size,setSize]=useState<10|25|50>(25),[refresh,setRefresh]=useState(0),[historyError,setHistoryError]=useState('');
 useEffect(()=>{const a=new AbortController();setHistoryError('');apiRequestPaginated<Entry>(`/organization/notifications/session-history?page=${page}&pageSize=${size}`,{signal:a.signal}).then(h=>{if(!a.signal.aborted)setHistory(h)}).catch(e=>{if(!a.signal.aborted)setHistoryError(e.message)});return()=>a.abort()},[page,size,refresh]);
 async function save(field:'sessionReschedulesEnabled'|'sessionCancellationsEnabled'){
  if(disabled||busy)return;const next=!(settings[field]??false),pending=settings.sessionQueue?.pending??0;
  if(next&&pending&&!window.confirm(`Resume class-change emails? Up to ${pending} queued messages may be sent. Past class changes will not generate new emails.`))return;
  setBusy(true);onBusyChange(true);setError('');setMessage('');
  try{await apiRequest('/organization/notifications',{method:'PATCH',...jsonBody({[field]:next,...(next&&pending?{resumeQueuedEmails:true}:{})})});const saved=await apiRequest<T>('/organization/notifications');if(saved[field]!==next)throw Error('The saved preference could not be verified. Refresh before retrying.');onSaved(saved);setMessage('Class-change email preference saved.');setRefresh(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Could not save class-change emails.')}finally{setBusy(false);onBusyChange(false)}
 }
 const ready=settings.delivery.bookingReady??(settings.delivery.mode==='resend'&&settings.delivery.ready);
 return <>
 <NotificationToggleCard title="Class reschedules" description="Let guardians know when their class moves to a new date or time." enabled={settings.sessionReschedulesEnabled??false} disabled={disabled||busy} onToggle={()=>void save('sessionReschedulesEnabled')} notice={!ready?'Class-change emails require configured Resend delivery.':undefined}/>
 <NotificationToggleCard title="Class cancellations" description="Let guardians know when their class is cancelled and why." enabled={settings.sessionCancellationsEnabled??false} disabled={disabled||busy} onToggle={()=>void save('sessionCancellationsEnabled')}/>
 <p className="notification-settings-hint">Sent only to connected guardians who enable Class reschedules and cancellations in My Family. Only new changes generate emails.</p>
 {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="success-message">{message}</p>}
 <details className="panel notification-details"><summary>Class-change email activity</summary><div className="notification-details-body"><p>{settings.sessionQueue?.pending??0} queued · {settings.sessionQueue?.failed??0} failed. Processed means accepted by the email provider, not confirmed inbox delivery.</p>
 {historyError&&<p role="alert">{historyError} <button className="secondary-button" onClick={()=>setRefresh(n=>n+1)}>Retry class-change activity</button></p>}
 {!history&&!historyError&&<p role="status">Loading class-change activity…</p>}{history&&!history.data.length&&<p>No class-change emails yet.</p>}
 {history&&history.data.length>0&&<><div className="student-table-wrap"><table className="student-table notification-table" aria-label="Class-change email activity"><thead><tr>{['Recipient','Students / Class','Change','Created','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{history.data.map(r=><tr key={r.id}><td>{r.recipient}</td><td>{r.students.join(', ')}<br/>{r.className}</td><td>{r.type}</td><td>{new Date(r.createdAt).toLocaleString()}</td><td><span className={'status-pill '+(r.status==='Processed'?'status-active':'status-inactive')}>{r.status}</span></td></tr>)}</tbody></table></div><DirectoryPagination pagination={history.pagination} onPageChange={setPage} onPageSizeChange={n=>{setPage(1);setSize(n)}}/></>}
 </div></details></>;
}
