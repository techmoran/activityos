'use client';
import React from 'react';
import Link from 'next/link';
import type {BookingPerson} from '@/lib/booking-api';

export type MakeUpCreditRowData = {
 id:string; student:BookingPerson; classGroup:{id:string;name:string};
 original:{startsAt:string;timeZone:string};
 entitlement:{id:string;expiresAt:string;availableQuantity:number;sourceState:string}|null;
 decision:{eligible:boolean}|null; review:{status:string}|null;
 bookings:Array<{id:string;status:string}>;
};
export function canBookMakeUp(item:MakeUpCreditRowData){
 return item.entitlement?.availableQuantity===1 && Date.parse(item.entitlement.expiresAt)>Date.now() && item.decision?.eligible!==false && item.review?.status!=='REQUIRED' && !['HOLD','INVALIDATED'].includes(item.entitlement.sourceState);
}
export function makeUpCreditStatus(item:MakeUpCreditRowData){
 const credit=item.entitlement;
 if(item.review?.status==='REQUIRED')return 'Review required';
 if(credit?.sourceState==='INVALIDATED')return 'Invalidated';
 if(credit?.sourceState==='HOLD')return 'On hold';
 if(item.bookings.some(b=>b.status==='CONFIRMED'))return 'Booked';
 if(credit&&Date.parse(credit.expiresAt)<=Date.now())return 'Expired';
 if(canBookMakeUp(item))return 'Available';
 if(!credit)return item.decision?.eligible===false?'Ineligible':'No credit';
 return ['PENDING','VERIFIED'].includes(credit.sourceState)?'Unavailable':credit.sourceState.toLowerCase().replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
}
export function MakeUpCreditHeaders({actions=true}:{actions?:boolean}){return <thead><tr>{['Student','Class Group','Original Missed Session','Credit Expiry','Status',...(actions?['Actions']:[])].map(label=><th key={label}>{label}</th>)}</tr></thead>}
export function MakeUpCreditRow({item,onBook,actions=true}:{item:MakeUpCreditRowData;onBook?:(id:string)=>void;actions?:boolean}){
 const status=makeUpCreditStatus(item),date=(value:string)=>new Date(value).toLocaleString(undefined,{timeZone:item.original.timeZone,dateStyle:'medium',timeStyle:'short'});
 return <tr><td><Link className="student-cell student-detail-link" href={`/students/${item.student.id}`}><strong>{item.student.firstName} {item.student.lastName}</strong></Link></td><td><span className="class-tag">{item.classGroup.name}</span></td><td>{date(item.original.startsAt)}<small>{item.original.timeZone}</small></td><td>{item.entitlement?date(item.entitlement.expiresAt):'—'}</td><td><span className={`status-pill ${status==='Available'?'status-active':'status-inactive'}`}>{status}</span></td>{actions&&<td><div className="make-up-row-actions"><button type="button" className="primary-button" disabled={!canBookMakeUp(item)} aria-haspopup="dialog" onClick={()=>onBook?.(item.id)}>Book Make-up</button></div></td>}</tr>;
}
