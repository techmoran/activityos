'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ApiError, apiRequest, apiRequestPaginated, jsonBody, type PaginatedResult } from '@/lib/management-api';
import { bookingError, clearCommand, pendingCommand, personName, retainedCommand, sessionLabel, type Booking, type BookingPerson, type BookingReceipt } from '@/lib/booking-api';
import { creditChanged, creditDate } from '@/lib/credit-api';
import { useDirectoryQueryState } from '@/lib/directory-query-state';
import { ManagementShell } from './management-shell';
import { LookupSelect } from './lookup-select';
import { DirectoryPagination } from './directory-pagination';
import { StudentCreditBalance } from './student-credit-balance';
import { MakeUpBookingForm } from './make-up-booking-form';
import { BookingConfirmDialog } from './booking-confirm-dialog';

export function MakeUpBookingsPage() {
  const [query, update] = useDirectoryQueryState();
  const [result, setResult] = useState<PaginatedResult<Booking> | null>(null), [student, setStudent] = useState<BookingPerson | null>(null), [group, setGroup] = useState<{id:string;name:string}|null>(null);
  const [refresh, setRefresh] = useState(0), [loading, setLoading] = useState(true), [error, setError] = useState(''), [studentError, setStudentError] = useState('');
  useEffect(()=>{
    const abort=new AbortController();
    if(query.studentId) apiRequest<BookingPerson>(`/students/${query.studentId}`,{signal:abort.signal}).then(s=>{if(!abort.signal.aborted){setStudent(s);setStudentError('');}}).catch(e=>{if(!abort.signal.aborted)setStudentError(bookingError(e));});
    return ()=>abort.abort();
  },[query.studentId,refresh]);
  useEffect(()=>{
    const abort=new AbortController();const timer=window.setTimeout(()=>{
      setLoading(true);setError('');const params=new URLSearchParams({page:String(query.page),pageSize:String(query.pageSize),sortOrder:'desc'});
      if(query.studentId)params.set('studentId',query.studentId);if(query.classGroupId)params.set('classGroupId',query.classGroupId);
      if(query.destinationSessionId)params.set('destinationSessionId',query.destinationSessionId);if(query.status && query.status!=='ALL')params.set('status',query.status);
      apiRequestPaginated<Booking>(`/make-up-bookings?${params}`,{signal:abort.signal}).then(r=>{if(!abort.signal.aborted){setResult(r);if(r.pagination.page!==query.page)update({page:r.pagination.page});}}).catch(e=>{if(!abort.signal.aborted)setError(bookingError(e));}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    },0);return()=>{window.clearTimeout(timer);abort.abort();};
  },[query.page,query.pageSize,query.studentId,query.status,query.classGroupId,query.destinationSessionId,refresh,update]);
  return <ManagementShell active="bookings" title="Make-up bookings"><section className="welcome-row"><div><div className="eyebrow">PROVIDER OPERATIONS</div><h1>Make-up bookings</h1><p>Use an available credit to book a class. Review confirmed and cancelled bookings.</p></div><Link className="secondary-button" href="/make-up-credits">Credit history</Link></section>
    <section className="panel absence-panel"><div className="absence-filters"><LookupSelect<BookingPerson> endpoint="/students/lookup" label="Booking student" value={query.studentId} selectedOption={student?.id===query.studentId?student:null} onChange={(id,s)=>{setStudent(s);setStudentError('');update({studentId:id},true);}} renderOption={personName}/>
    <LookupSelect<{id:string;name:string}> endpoint="/class-groups/lookup" label="Booking class group" value={query.classGroupId} selectedOption={group?.id===query.classGroupId?group:result?.data.find(b=>b.classGroup.id===query.classGroupId)?.classGroup ?? null} onChange={(id,g)=>{setGroup(g);update({classGroupId:id},true);}} renderOption={g=>g.name}/>
    <label>Booking status<select aria-label="Booking status" value={query.status} onChange={e=>update({status:e.target.value},true)}><option value="">All statuses</option>{['CONFIRMED','CANCELLED_RESTORED','CANCELLED_FORFEITED','PROVIDER_CANCELLED','SOURCE_INVALIDATED'].map(s=><option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</select></label>
    <label>Session ID (optional)<input aria-label="Booking session ID" value={query.destinationSessionId} placeholder="Session UUID" onChange={e=>update({destinationSessionId:e.target.value},true)}/></label>
    <button className="secondary-button" onClick={()=>update({studentId:'',classGroupId:'',destinationSessionId:'',status:''},true)}>Clear booking filters</button><button className="secondary-button" onClick={()=>setRefresh(n=>n+1)}>Refresh bookings</button></div>
    {loading && <p role="status">Loading booking history…</p>}{error && <p role="alert">{error}</p>}
    {!loading && !error && result && <>{result.data.length===0?<p>No make-up bookings match these filters.</p>:<ul className="booking-cards">{result.data.map(b=><li key={b.id}><div><strong>{personName(b.student)} · {b.classGroup.name}</strong><p>{sessionLabel(b.currentSession)}</p><p>{b.status==='CONFIRMED' && result.asOf && Date.parse(b.currentSession.startsAt)>Date.parse(result.asOf) ? 'Upcoming confirmed' : b.status.replaceAll('_',' ')} · Booked {creditDate(b.confirmedAt)}</p><p>Original credit expiration: {creditDate(b.credit.expiresAt)}</p></div><Link className="secondary-button" href={`/make-up-bookings/${b.id}`}>View booking</Link></li>)}</ul>}<DirectoryPagination pagination={result.pagination} onPageChange={page=>update({page})} onPageSizeChange={pageSize=>update({pageSize},true)}/></>}
    </section>
    {query.studentId && <>{studentError && <p role="alert">{studentError}</p>}{student?.id===query.studentId && !studentError && <><section className="panel absence-panel"><h2>{personName(student)}</h2><Link href={`/students/${student.id}`}>Student profile</Link></section><StudentCreditBalance studentId={student.id}/><MakeUpBookingForm key={student.id} student={student} onBooked={()=>setRefresh(n=>n+1)}/></>}</>}
    {!query.studentId && <p>Select a student to view their credit balance and book a make-up class.</p>}
  </ManagementShell>;
}
export function MakeUpBookingDetailsPage(){const {id}=useParams<{id:string}>();return <MakeUpBookingDetails key={id} id={id}/>;}
export function MakeUpBookingDetails({id}:{id:string}){
  const [booking,setBooking]=useState<Booking|null>(null),[error,setError]=useState(''),[writeError,setWriteError]=useState(''),[refresh,setRefresh]=useState(0),[receipt,setReceipt]=useState<BookingReceipt|null>(null);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[blocked,setBlocked]=useState(false),[reason,setReason]=useState(''),[attempted,setAttempted]=useState(false);
  const alive=useRef(true);
  const lock=useRef(false),write=useRef<AbortController|null>(null);const identity=`cancel:${id}`;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;write.current?.abort();};},[]);
  useEffect(()=>{const abort=new AbortController();apiRequest<Booking>(`/make-up-bookings/${id}`,{signal:abort.signal}).then(b=>{if(!abort.signal.aborted){setBooking(b);setError('');}}).catch(e=>{if(!abort.signal.aborted)setError(bookingError(e));});return()=>abort.abort();},[id,refresh]);
  function startCancel(){const prior=pendingCommand(identity);setReason(prior?.reason??'');setAttempted(!!prior);setWriteError('');setOpen(true);}
  async function cancel(){
    if(lock.current || !booking || blocked)return;
    const text=reason.trim();if(!text || text.length>1000){setWriteError('Enter a cancellation reason (1–1000 characters).');return;}
    lock.current=true;setBusy(true);setAttempted(true);setWriteError('');const abort=new AbortController();write.current=abort;const timeout=window.setTimeout(()=>abort.abort(),15000);
    try{const command=retainedCommand(identity,text);const result=await apiRequest<BookingReceipt>(`/make-up-bookings/${id}/cancel`,{method:'POST',signal:abort.signal,...jsonBody({cancellationSource:'STUDENT_REQUEST',cancellationReason:command.reason,idempotencyKey:command.key})});clearCommand(identity);if(!alive.current)return;setBooking(result.booking);setReceipt(result);setOpen(false);creditChanged();setRefresh(n=>n+1);}
    catch(e){if(!alive.current)return;setWriteError(bookingError(e));if(e instanceof ApiError && [403,503].includes(e.status??0))setBlocked(true);}
    finally{window.clearTimeout(timeout);lock.current=false;if(alive.current)setBusy(false);}
  }
  return <ManagementShell active="bookings" title="Booking details"><Link href={booking?`/make-up-bookings?studentId=${booking.student.id}`:'/make-up-bookings'}>← Booking history</Link><h1>Make-up booking</h1>
    {!booking && !error && <p role="status">Loading booking details…</p>}{error && <p role="alert">{error}</p>}<button className="secondary-button" onClick={()=>setRefresh(n=>n+1)}>Refresh booking</button>
    {receipt?.cancellationOutcome && <div role="status" className="success-message">{receipt.cancellationOutcome.forfeited?booking?.source?.issuanceBasis==='NOTICE_REPORTED'?'Booking cancelled. Credit forfeited under its recorded policy.':'Booking cancelled. Credit forfeited under the 24-hour rule.':receipt.cancellationOutcome.expiredOnRestore?'Booking cancelled. Credit restored and expired; no available credit was returned.':receipt.cancellationOutcome.debtOffset?'Booking cancelled. Restored credit offset an outstanding negative balance.':receipt.cancellationOutcome.sourceUnavailable?'Booking cancelled. The original absence prevents entitlement reuse.':'Booking cancelled. Credit restored with its original expiration.'}</div>}
    {booking && !error && <><section className="panel absence-panel booking-section"><h2>{personName(booking.student)} · {booking.classGroup.name}</h2><p>{booking.status.replaceAll('_',' ')}</p><p>Booking: {booking.id}</p>{booking.source&&<section aria-label="Original absence"><h3>Original absence</h3><p>{new Date(booking.source.startsAt).toLocaleString(undefined,{timeZone:booking.source.timeZone})} · {booking.source.timeZone}</p><Link href={`/absences/${booking.source.absenceId}`}>View source absence</Link><p>Source: {booking.source.state}{booking.source.reviewStatus==='REQUIRED'?' · Administrator review required':''}</p></section>}<p>{sessionLabel(booking.currentSession)}</p><p>Booked {creditDate(booking.confirmedAt)} · Original credit expiration: {creditDate(booking.credit.expiresAt)}</p><div className="credit-links"><Link href={`/students/${booking.student.id}`}>Student profile</Link><Link href={`/make-up-credits/${booking.credit.id}`}>Source credit</Link><Link href={`/class-sessions?sessionId=${booking.currentSession.id}`}>Class in Calendar</Link><Link href={`/class-sessions/${booking.currentSession.id}/attendance`}>Session attendance</Link></div>
    <p>{booking.source?.issuanceBasis==='NOTICE_REPORTED'?'Student-request cancellations before the displayed policy cutoff restore credit.':'Student-request cancellations at least 24 hours before class restore credit.'} Later cancellations forfeit it. Cancellation never extends the original credit expiration. Any outcome is rechecked by the server.</p>
    <p>Credit and booking timestamps are shown in your browser timezone.</p><p>Cancellation eligibility evaluated {creditDate(booking.cancellation.evaluatedAt)}. Cutoff: {creditDate(booking.cancellation.studentCutoffAt)}.</p>
    {booking.cancellation.cancelledAt && <p>Cancelled {creditDate(booking.cancellation.cancelledAt)} · {booking.cancellation.reason}</p>}
    {!booking.cancellation.studentCancellationAllowed && <p>This booking cannot be cancelled through the ordinary student-request workflow{booking.cancellation.blockedReason ? ` (${booking.cancellation.blockedReason.replaceAll('_',' ').toLowerCase()})`:''}.</p>}
    {booking.cancellation.studentCancellationAllowed && !blocked && <button className="secondary-button" onClick={startCancel}>Cancel booking</button>}
    {blocked && <p role="alert">Booking administration is unavailable or not authorized in this environment.</p>}
    </section><section className="panel absence-panel"><h2>Immutable booking history</h2><ol>{booking.events?.map(e=><li key={e.id}>{e.type.replaceAll('_',' ')} · {creditDate(e.occurredAt)}{e.reason && <p>{e.reason}</p>}</li>)}</ol><h3>Booking ledger</h3><ol>{booking.ledger?.map(e=><li key={e.id}>{e.transactionType} · {e.transactionType==='ACCOUNT_DEBIT'?'−1 account adjustment':e.transactionType==='DEBT_OFFSET'?'−1 earned credit · +1 debt settlement':`Quantity ${e.quantity}`} · {creditDate(e.occurredAt)}</li>)}</ol></section><StudentCreditBalance studentId={booking.student.id}/>
    {open && <BookingConfirmDialog title="Confirm student-request cancellation" busy={busy} onClose={()=>setOpen(false)}><p>{personName(booking.student)} · {booking.classGroup.name}</p><p>{sessionLabel(booking.currentSession)}</p><p>{booking.cancellation.studentRefundEligible ? booking.cancellation.restorationWouldExpire ? 'Credit is expected to be restored and immediately expire. No usable credit will be returned.' : 'Credit is expected to be restored.' : booking.source?.issuanceBasis==='NOTICE_REPORTED'?'Late cancellation: credit is expected to be forfeited under the recorded policy.':'Late cancellation: credit is expected to be forfeited under the 24-hour rule.'}</p><p>Original credit expiration: {creditDate(booking.credit.expiresAt)}. It will not be extended.</p><label className="booking-field">Cancellation reason<textarea aria-label="Cancellation reason" value={reason} disabled={busy || attempted} onChange={e=>setReason(e.target.value)}/></label>{writeError && <p role="alert">{writeError}</p>}<div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={()=>setOpen(false)}>Keep booking</button><button className="primary-button" disabled={busy || blocked} onClick={()=>void cancel()}>{busy?'Cancelling…':attempted?'Retry cancellation safely':'Confirm cancellation'}</button></div></BookingConfirmDialog>}
    </>}
  </ManagementShell>;
}
