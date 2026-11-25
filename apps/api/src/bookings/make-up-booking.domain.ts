import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';

// Foundation commands only: caller must supply one interactive transaction and trusted
// organization context. API callers must establish their authorization boundary first.
export type BookingTransaction = Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw' | '$executeRawUnsafe'>;
export type ConfirmBooking = { creditId: string; sessionId: string; compatibilityId: string|null; idempotencyKey: string };
export type CancelBooking = { bookingId: string; kind: 'STUDENT' | 'PROVIDER'; reason: string; idempotencyKey: string };
type Receipt = { id: string; booking_id: string; event_type: string; occurred_at: Date; command_fingerprint: string; evidence: unknown };
const uuid = (value: string) => value.toLowerCase();
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function bookingLedgerKey(commandKey: string, operation: string) {
  const h = fingerprint({ commandKey: uuid(commandKey), operation });
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
async function replay(tx: BookingTransaction, org: string, key: string, hash: string) {
  const [event] = await tx.$queryRaw<Receipt[]>`SELECT id,booking_id,event_type,occurred_at,command_fingerprint,evidence FROM make_up_booking_events WHERE organization_id=${org}::uuid AND idempotency_key=${key}::uuid`;
  if (event && event.command_fingerprint !== hash) throw new ConflictException('Idempotency key belongs to a different booking command');
  return event;
}
async function post(tx: BookingTransaction, org: string, student: string, credit: string, booking: string, event: string, commandKey: string, type: string, reason: string | null, consumption: string | null = null) {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO credit_transactions(id,organization_id,student_id,credit_id,transaction_type,quantity,reason,idempotency_key,command_fingerprint,booking_id,booking_event_id,consumption_id)
    VALUES(${id}::uuid,${org}::uuid,${student}::uuid,${credit}::uuid,${type}::"CreditTransactionType",1,${reason},${bookingLedgerKey(commandKey,type)}::uuid,${fingerprint({org,student,credit,booking,event,type,reason})},${type==='REVOKE'?null:booking}::uuid,${type==='REVOKE'?null:event}::uuid,${consumption}::uuid)`;
}
async function receipt(tx: BookingTransaction, org: string, event: string, duplicate: boolean) {
  const [result] = await tx.$queryRaw<Receipt[]>`SELECT id,booking_id,event_type,occurred_at,command_fingerprint,evidence FROM make_up_booking_events WHERE id=${event}::uuid AND organization_id=${org}::uuid`;
  return { event: result, duplicate };
}
export async function confirmMakeUpBooking(tx: BookingTransaction, org: string, input: ConfirmBooking) {
  const command = { operation: 'CONFIRM', org: uuid(org), creditId: uuid(input.creditId), sessionId: uuid(input.sessionId), compatibilityId: input.compatibilityId?uuid(input.compatibilityId):null }, hash = fingerprint(command);
  await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org}::uuid FOR UPDATE`;
  const prior = await replay(tx,org,input.idempotencyKey,hash); if (prior) return { event: prior, duplicate: true };
  const [c] = await tx.$queryRaw<Array<{ student_id: string; class_group_id: string }>>`SELECT student_id,class_group_id FROM make_up_credits WHERE id=${input.creditId}::uuid AND organization_id=${org}::uuid`;
  const [s] = await tx.$queryRaw<Array<{ class_group_id: string }>>`SELECT class_group_id FROM class_sessions WHERE id=${input.sessionId}::uuid AND organization_id=${org}::uuid`;
  if (!c || !s) throw new NotFoundException('Credit or destination session not found');
  await tx.$queryRaw`SELECT lock_make_up_booking_subject(${org}::uuid,${c.student_id}::uuid,${c.class_group_id}::uuid,${s.class_group_id}::uuid,${input.sessionId}::uuid,${input.creditId}::uuid) IS NULL`;
  const [attendance] = await tx.$queryRaw<Array<{ submitted: boolean }>>`SELECT EXISTS(
    SELECT 1 FROM attendance_sheets a WHERE a.organization_id=${org}::uuid AND a.status='SUBMITTED'
    AND a.class_session_id=make_up_current_session(make_up_root_session(${input.sessionId}::uuid,${org}::uuid,${s.class_group_id}::uuid),${org}::uuid,${s.class_group_id}::uuid)
  ) submitted`;
  if (attendance.submitted) throw new ConflictException({ reasonCode: 'ATTENDANCE_SUBMITTED', message: 'New bookings cannot change a submitted attendance roster.' });
  const bid=randomUUID(), eid=randomUUID();
  await tx.$executeRaw`INSERT INTO make_up_bookings(id,organization_id,student_id,credit_id,source_class_group_id,destination_class_group_id,compatibility_id,confirmed_session_id,idempotency_key,command_fingerprint)
    VALUES(${bid}::uuid,${org}::uuid,${c.student_id}::uuid,${input.creditId}::uuid,${c.class_group_id}::uuid,${s.class_group_id}::uuid,${input.compatibilityId}::uuid,${input.sessionId}::uuid,${input.idempotencyKey}::uuid,${hash})`;
  await tx.$executeRaw`INSERT INTO make_up_booking_events(id,organization_id,booking_id,student_id,credit_id,event_type,idempotency_key,command_fingerprint)
    VALUES(${eid}::uuid,${org}::uuid,${bid}::uuid,${c.student_id}::uuid,${input.creditId}::uuid,'CONFIRMED',${input.idempotencyKey}::uuid,${hash})`;
  await post(tx,org,c.student_id,input.creditId,bid,eid,input.idempotencyKey,'CONSUME',null);
  await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
  return receipt(tx,org,eid,false);
}
export async function cancelMakeUpBooking(tx: BookingTransaction, org: string, input: CancelBooking) {
  const reason=input.reason.trim(); if (!reason || reason.length>1000 || !['STUDENT','PROVIDER'].includes(input.kind)) throw new ConflictException('Cancellation requires a valid kind and reason');
  const hash=fingerprint({operation:'CANCEL',org:uuid(org),bookingId:uuid(input.bookingId),kind:input.kind,reason});
  await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org}::uuid FOR UPDATE`;
  const prior=await replay(tx,org,input.idempotencyKey,hash);if(prior)return{event:prior,duplicate:true};
  const [b]=await tx.$queryRaw<Array<{student_id:string;credit_id:string;source_class_group_id:string;destination_class_group_id:string;confirmed_session_id:string}>>`SELECT student_id,credit_id,source_class_group_id,destination_class_group_id,confirmed_session_id FROM make_up_bookings WHERE id=${input.bookingId}::uuid AND organization_id=${org}::uuid`;
  if(!b)throw new NotFoundException('Booking not found');
  await tx.$queryRaw`SELECT lock_make_up_booking_subject(${org}::uuid,${b.student_id}::uuid,${b.source_class_group_id}::uuid,${b.destination_class_group_id}::uuid,${b.confirmed_session_id}::uuid,${b.credit_id}::uuid) IS NULL`;
  await tx.$queryRaw`SELECT id FROM make_up_bookings WHERE id=${input.bookingId}::uuid AND organization_id=${org}::uuid FOR UPDATE`;
  // The trigger evaluates the exact cutoff using one clock after all subject locks.
  const status=input.kind==='PROVIDER'?'PROVIDER_CANCELLED':'CANCELLED_RESTORED';
  await tx.$executeRaw`UPDATE make_up_bookings SET status=${status}::"MakeUpBookingStatus",cancellation_reason=${reason} WHERE id=${input.bookingId}::uuid AND organization_id=${org}::uuid`;
  const [current]=await tx.$queryRaw<Array<{status:string;expired:boolean}>>`SELECT b.status::text status,b.cancelled_at>=c.expires_at expired FROM make_up_bookings b JOIN make_up_credits c ON c.id=b.credit_id WHERE b.id=${input.bookingId}::uuid AND b.organization_id=${org}::uuid`;
  const [consume]=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM credit_transactions WHERE booking_id=${input.bookingId}::uuid AND organization_id=${org}::uuid AND transaction_type::text='CONSUME'`;
  const eventType=input.kind==='PROVIDER'?'PROVIDER_CANCELLED':current.status==='CANCELLED_RESTORED'?'STUDENT_CANCELLED_RESTORED':'STUDENT_CANCELLED_FORFEITED',eid=randomUUID();
  await tx.$executeRaw`INSERT INTO make_up_booking_events(id,organization_id,booking_id,student_id,credit_id,event_type,reason,idempotency_key,command_fingerprint) VALUES(${eid}::uuid,${org}::uuid,${input.bookingId}::uuid,${b.student_id}::uuid,${b.credit_id}::uuid,${eventType}::"MakeUpBookingEventType",${reason},${input.idempotencyKey}::uuid,${hash})`;
  const forfeited=current.status==='CANCELLED_FORFEITED';await post(tx,org,b.student_id,b.credit_id,input.bookingId,eid,input.idempotencyKey,forfeited?'FORFEIT':'RESTORE',reason,consume.id);
  if(!forfeited&&current.expired)await post(tx,org,b.student_id,b.credit_id,input.bookingId,eid,input.idempotencyKey,'EXPIRE',null);
  if(!forfeited&&!current.expired){const [source]=await tx.$queryRaw<Array<{invalid:boolean}>>`SELECT EXISTS(SELECT FROM credit_source_state WHERE credit_id=${b.credit_id}::uuid AND state='INVALIDATED') invalid`;if(source.invalid)await post(tx,org,b.student_id,b.credit_id,input.bookingId,eid,input.idempotencyKey,'REVOKE','Original absence invalidated; restoration is not spendable.');}
  await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');return receipt(tx,org,eid,false);
}
