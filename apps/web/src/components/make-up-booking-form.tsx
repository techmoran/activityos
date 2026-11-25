'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ApiError, apiRequest, apiRequestPaginated, jsonBody, type PaginatedResult } from '@/lib/management-api';
import { creditChanged, creditDate, type CreditEntry } from '@/lib/credit-api';
import { bookingError, clearCommand, personName, retainedCommand, sessionLabel, type BookingPerson, type BookingReceipt, type EligibleBookingSession } from '@/lib/booking-api';
import { DirectoryPagination } from './directory-pagination';
import { BookingConfirmDialog } from './booking-confirm-dialog';

export function MakeUpBookingForm({ student, onBooked, creditId, original, onBusyChange }: { student: BookingPerson; onBooked: (receipt?:BookingReceipt) => void; creditId?:string;onBusyChange?:(busy:boolean)=>void;original?:{startsAt:string;timeZone:string;name:string;policy?:{sameInstructor:boolean;levelMode:string;advanceAllowed:boolean}} }) {
  const [credits, setCredits] = useState<PaginatedResult<CreditEntry> | null>(null), [creditPage, setCreditPage] = useState(1), [credit, setCredit] = useState<CreditEntry | null>(null);
  const [eligible, setEligible] = useState<PaginatedResult<EligibleBookingSession> | null>(null), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<10|25|50>(25);
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [refresh, setRefresh] = useState(0);
  const [error, setError] = useState(''), [creditError, setCreditError] = useState(''), [loading, setLoading] = useState(false), [blocked, setBlocked] = useState(false);
  const [selection, setSelection] = useState<EligibleBookingSession | null>(null), [busy, setBusy] = useState(false), [attempted, setAttempted] = useState(false), [writeError, setWriteError] = useState(''), [receipt, setReceipt] = useState<BookingReceipt | null>(null);
  useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false);},[busy,onBusyChange]);
  const alive = useRef(true);
  const lock = useRef(false), request = useRef<AbortController | null>(null);
  useEffect(() => { alive.current=true; return () => { alive.current=false; request.current?.abort(); }; }, []);
  useEffect(() => {
    const abort = new AbortController();
    apiRequestPaginated<CreditEntry>(`/make-up-credits?studentId=${student.id}&page=${creditPage}&pageSize=25`, { signal: abort.signal }).then(r => { if (!abort.signal.aborted) { setCredits(r); setCreditError(''); } }).catch(e => { if (!abort.signal.aborted) setCreditError(bookingError(e)); });
    return () => abort.abort();
  }, [student.id, creditPage, refresh]);
  useEffect(()=>{if(!creditId)return;const abort=new AbortController();apiRequest<CreditEntry>(`/make-up-credits/${creditId}`,{signal:abort.signal}).then(c=>{if(abort.signal.aborted)return;if(c.studentId!==student.id)throw new Error('Entitlement does not belong to this student.');setCredit(c);}).catch(e=>{if(!abort.signal.aborted)setCreditError(bookingError(e));});return()=>abort.abort();},[creditId,student.id,refresh]);
  useEffect(() => {
    if (!credit) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setError(''); setLoading(true); setEligible(null);
      if (from && to && (from > to || (Date.parse(to) - Date.parse(from)) / 86400000 > 55)) { setError('Choose dates in order spanning no more than 56 calendar days.'); setLoading(false); return; }
      const params = new URLSearchParams({ studentId: student.id, creditId: credit.id, page: String(page), pageSize: String(pageSize) });
      if (from) params.set('fromDate', from); if (to) params.set('toDate', to);
      apiRequestPaginated<EligibleBookingSession>(`/make-up-bookings/eligible-sessions?${params}`, { signal: abort.signal }).then(r => { if (!abort.signal.aborted) { setEligible(r); if (r.pagination.page !== page) setPage(r.pagination.page); } }).catch(e => { if (!abort.signal.aborted) setError(bookingError(e)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    }, 0);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [student.id, credit, page, pageSize, from, to, refresh]);
  async function confirm() {
    if (lock.current || !selection || !credit || blocked) return;
    const identity = `confirm:${student.id}:${credit.id}:${selection.session.id}`;
    lock.current = true; setBusy(true); setAttempted(true); setWriteError('');
    const abort = new AbortController(); request.current = abort; const timeout = window.setTimeout(() => abort.abort(), 15000);
    try {
      const command = retainedCommand(identity);
      const result = await apiRequest<BookingReceipt>('/make-up-bookings', { method: 'POST', signal: abort.signal, ...jsonBody({ studentId: student.id, creditId: credit.id, destinationSessionId: selection.session.id, idempotencyKey: command.key }) });
      clearCommand(identity); if (!alive.current) return; setReceipt(result); setSelection(null); setCredit(null); setEligible(null); setRefresh(n => n+1); creditChanged(); onBooked(result);
    } catch(e) { if (!alive.current) return; setWriteError(bookingError(e)); if (e instanceof ApiError && [403,503].includes(e.status ?? 0)) setBlocked(true); }
    finally { window.clearTimeout(timeout); lock.current = false; if (alive.current) setBusy(false); }
  }
  return <section className="panel absence-panel booking-section" aria-label="Book a make-up class">{!creditId&&<h2>Book a make-up class</h2>}<p>{creditId?'This entitlement belongs to the selected original absence.':'Choose an available credit.'} Its original expiration never changes.</p>{original?.policy&&<p>Replacement must end by entitlement expiry. {original.policy.sameInstructor?'Same instructor required. ':''}{original.policy.levelMode==='SAME'?'Same class level required. ':''}{original.policy.advanceAllowed?'Earlier replacements are allowed.':'Replacement must follow the original class.'}</p>}
    {receipt && <div role="status" className="success-message"><div><strong>{receipt.booking.status==='CONFIRMED'?'Make-up booking confirmed':'Booking receipt recovered'}</strong><p>Current status: {receipt.booking.status.replaceAll('_',' ')}</p><p>{receipt.booking.classGroup.name} · {sessionLabel(receipt.booking.currentSession)}</p><Link href={`/make-up-bookings/${receipt.booking.id}`}>View confirmed receipt</Link></div></div>}
    {blocked && <p role="alert">Booking administration is unavailable or not authorized in this environment.</p>}
    {creditError && <p role="alert">{creditError} <button className="secondary-button" onClick={() => setRefresh(n=>n+1)}>Retry credits</button></p>}
    {!credits && !creditError && <p role="status">Loading student credits…</p>}
    {credits && !creditId && <><label className="booking-field">Available credit<select aria-label="Available credit" value={credit?.id ?? ''} disabled={!!selection || blocked} onChange={e => { setCredit(credits.data.find(c=>c.id===e.target.value) ?? null); setPage(1); setEligible(null); setError(''); }}><option value="">Choose a credit…</option>{credit && !credits.data.some(c=>c.id===credit.id) && <option value={credit.id}>Credit {credit.id} · Expires {creditDate(credit.expiresAt)}</option>}{credits.data.map(c=><option key={c.id} value={c.id} disabled={c.availableQuantity < 1 || c.status !== 'AVAILABLE'}>Credit {c.id} · {c.status.replaceAll('_',' ')} · Expires {creditDate(c.expiresAt)}</option>)}</select></label>
    {credits.data.length===0 && <p>No credits have been issued to this student.</p>}<p>Expired, consumed, forfeited and revoked credits cannot be used. Availability is verified again on confirmation.</p>
    <nav className="credit-links" aria-label="Credit selection pages"><button className="secondary-button" disabled={creditPage<=1} onClick={()=>setCreditPage(n=>n-1)}>Previous credits</button><span>Credit page {credits.pagination.page} of {Math.max(1,credits.pagination.totalPages)}</span><button className="secondary-button" disabled={creditPage>=credits.pagination.totalPages} onClick={()=>setCreditPage(n=>n+1)}>Next credits</button></nav></>}
    {credit && <><p>Original credit expiration: {creditDate(credit.expiresAt)} (browser timezone)</p><div className="absence-filters"><label>From date<input type="date" aria-label="Eligible from date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}} /></label><label>To date<input type="date" aria-label="Eligible to date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}} /></label><button className="secondary-button" onClick={()=>setRefresh(n=>n+1)}>Refresh eligible classes</button></div><p>Maximum 56 calendar days. Blank dates use the organization-local default range.</p>
    {loading && <p role="status">Loading eligible classes…</p>}{error && <p role="alert">{error}</p>}
    <p>Classes where this student already has a regular seat are excluded. Same-group make-ups require explicit compatibility and a different occurrence.</p>{!loading && !error && eligible && <>{eligible.data.length===0 ? <div role="status"><p>No eligible classes match this credit and date range.</p><p>{eligible.emptyReason??'Check that a compatible destination Class Group has a future session with space before this credit expires. The recorded instructor, level and regular-enrollment restrictions still apply. You can change the date range or refresh after scheduling an eligible class.'}</p></div> : <div className="student-table-wrap"><table className="student-table make-up-table" aria-label="Eligible replacement sessions"><thead><tr><th>Class Group</th><th>Date and Time</th><th>Instructor</th><th>Location</th><th>Available Capacity</th><th>Action</th></tr></thead><tbody>{eligible.data.map(item=><tr key={item.session.id} data-session-id={item.session.id}><td><strong>{item.session.classGroup.name}{item.attendanceSectionName&&` · ${item.attendanceSectionName}`}</strong><small>Level: {item.session.level??'No level configured'}</small></td><td>{sessionLabel(item.session)}</td><td>{item.session.instructor?<span>Instructor: {personName(item.session.instructor)}</span>:'Not specified'}</td><td>{item.session.location||'Not specified'}</td><td>{item.capacity.remaining} places remaining<small>Capacity rechecked on confirmation</small></td><td><button type="button" className="primary-button" disabled={blocked} onClick={()=>{setSelection(item);setAttempted(false);setWriteError('');}}>Choose class</button></td></tr>)}</tbody></table></div>}<DirectoryPagination pagination={eligible.pagination} onPageChange={setPage} onPageSizeChange={size=>{setPageSize(size);setPage(1);}} /></>}
    </>}
    {selection && credit && <BookingConfirmDialog title="Confirm make-up booking" busy={busy} onClose={()=>{setSelection(null);setWriteError('');}}>{original&&<p>Original: {original.name} · {new Date(original.startsAt).toLocaleString(undefined,{timeZone:original.timeZone})} · {original.timeZone}</p>}<p>Replacement: {personName(student)} · {selection.session.classGroup.name}</p><p>{sessionLabel(selection.session)}</p><p>{creditId?'Uses the entitlement for this original absence.':`Consumes credit ${credit.id}.`} Original expiration: {creditDate(credit.expiresAt)} (browser timezone).</p>{writeError && <p role="alert">{writeError}</p>}<div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={()=>setSelection(null)}>Back</button><button className="primary-button" disabled={busy || blocked} onClick={()=>void confirm()}>{busy?'Confirming…':attempted?'Retry booking safely':'Confirm booking'}</button></div></BookingConfirmDialog>}
  </section>;
}
