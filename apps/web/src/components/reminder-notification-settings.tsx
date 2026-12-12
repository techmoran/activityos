'use client';
import React,{useEffect,useState} from 'react';
import {apiRequest,apiRequestPaginated,jsonBody,type PaginatedResult} from '@/lib/management-api';
import {DirectoryPagination} from './directory-pagination';
import {NotificationToggleCard} from './notification-toggle-card';
export type ReminderEmailPreferences={classRemindersEnabled?:boolean;classReminderHours?:number;reminderQueue?:{pending:number;failed:number};delivery:{mode:string;ready:boolean;bookingReady?:boolean}};
type Entry={id:string;recipient:string;className:string;students:string[];createdAt:string;status:string};
export function ReminderNotificationSettings<T extends ReminderEmailPreferences>({settings,onSaved,disabled=false,onBusyChange}:{settings:T;onSaved:(saved:T)=>void;disabled?:boolean;onBusyChange:(busy:boolean)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[history,setHistory]=useState<PaginatedResult<Entry>|null>(null),[page,setPage]=useState(1),[size,setSize]=useState<10|25|50>(25),[refresh,setRefresh]=useState(0),[historyError,setHistoryError]=useState('');
 useEffect(()=>{const a=new AbortController();setHistoryError('');apiRequestPaginated<Entry>(`/organization/notifications/reminder-history?page=${page}&pageSize=${size}`,{signal:a.signal}).then(h=>{if(!a.signal.aborted)setHistory(h)}).catch(e=>{if(!a.signal.aborted)setHistoryError(e.message)});return()=>a.abort()},[page,size,refresh]);
 async function save(field:'classRemindersEnabled'|'classReminderHours',value:boolean|number){
  if(disabled||busy)return;setBusy(true);onBusyChange(true);setError('');setMessage('');
  try{await apiRequest('/organization/notifications',{method:'PATCH',...jsonBody({[field]:value})});const saved=await apiRequest<T>('/organization/notifications');if(saved[field]!==value)throw Error('The saved preference could not be verified. Refresh before retrying.');onSaved(saved);setMessage('Class reminder preference saved.');setRefresh(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Could not save class reminders.')}finally{setBusy(false);onBusyChange(false)}
 }

 const ready=settings.delivery.bookingReady??(settings.delivery.mode==='resend'&&settings.delivery.ready);
 return <>
 <NotificationToggleCard title="Class reminders" description="Remind guardians before upcoming regular and make-up classes." enabled={settings.classRemindersEnabled??false} disabled={disabled||busy} onToggle={()=>void save('classRemindersEnabled',!(settings.classRemindersEnabled??false))} notice={!ready?'Class reminders require configured Resend delivery.':undefined}>
 <label className="notification-reminder-timing">Send before class <select aria-label="Reminder timing" value={settings.classReminderHours??24} disabled={disabled||busy} onChange={e=>void save('classReminderHours',Number(e.target.value))}>{Array.from(new Set([1,2,6,12,24,48,72,168,settings.classReminderHours??24])).sort((a,b)=>a-b).map(h=><option key={h} value={h}>{h} {h===1?'hour':'hours'}</option>)}</select></label>
 </NotificationToggleCard>
 <p className="notification-settings-hint">Only guardians with Class reminders enabled in My Family receive emails. Turning on or changing timing starts with future reminder times; paused reminders are not replayed. Reminders more than one hour late are skipped.</p>
 {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="success-message">{message}</p>}
 <details className="panel notification-details"><summary>Reminder email activity</summary><div className="notification-details-body"><p>{settings.reminderQueue?.pending??0} queued · {settings.reminderQueue?.failed??0} failed. Processed means accepted by the email provider, not confirmed inbox delivery.</p>
 {historyError&&<p role="alert">{historyError} <button className="secondary-button" onClick={()=>setRefresh(n=>n+1)}>Retry reminder activity</button></p>}
 {!history&&!historyError&&<p role="status">Loading reminder activity…</p>}{history&&!history.data.length&&<p>No class reminders yet.</p>}
 {history&&history.data.length>0&&<><div className="student-table-wrap"><table className="student-table notification-table" aria-label="Reminder email activity"><thead><tr>{['Recipient','Students / Class','Reminder','Created','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{history.data.map(r=><tr key={r.id}><td>{r.recipient}</td><td>{r.students.join(', ')}<br/>{r.className}</td><td>Class reminder</td><td>{new Date(r.createdAt).toLocaleString()}</td><td><span className={'status-pill '+(r.status==='Processed'?'status-active':'status-inactive')}>{r.status}</span></td></tr>)}</tbody></table></div><DirectoryPagination pagination={history.pagination} onPageChange={setPage} onPageSizeChange={n=>{setPage(1);setSize(n)}}/></>}
 </div></details></>;
}
