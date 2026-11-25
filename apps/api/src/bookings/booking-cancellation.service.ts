import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { bookingLedgerKey, cancelMakeUpBooking } from './make-up-booking.domain';

type Tx=Prisma.TransactionClient;
type Subject={id:string;student_id:string;credit_id:string;source_class_group_id:string;destination_class_group_id:string;confirmed_session_id:string;occurrence_root_session_id:string;status:string};
export type ProviderCancellationReceipt={idempotencyKey:string;reason:string;sessionId:string;bookingIds:string[];eventIds:string[]};
const conflict=(reasonCode:string,message:string)=>new ConflictException({reasonCode,message});
const ids=(values:string[])=>Prisma.join([...new Set(values)].sort().map(id=>Prisma.sql`${id}::uuid`));

@Injectable()
export class BookingCancellationService {
  // Caller owns the organization lock. Prelock the entire batch, not one booking
  // at a time: all students -> all groups -> all sessions -> all credits -> bookings.
  private async lock(tx:Tx,org:string,bookings:Subject[],session?:{id:string;group:string}){
    const students=bookings.map(b=>b.student_id),groups=bookings.flatMap(b=>[b.source_class_group_id,b.destination_class_group_id]);
    if(students.length)await tx.$queryRaw(Prisma.sql`SELECT id FROM students WHERE organization_id=${org}::uuid AND id IN (${ids(students)}) ORDER BY id FOR UPDATE`);
    if(session)groups.push(session.group);
    for(const group of [...new Set(groups)].sort()){
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${org}),hashtext(${'class-group:'+group})) IS NULL`;
      await tx.$queryRaw`SELECT id FROM class_groups WHERE organization_id=${org}::uuid AND id=${group}::uuid FOR UPDATE`;
    }
    const sessions=bookings.flatMap(b=>[b.confirmed_session_id,b.occurrence_root_session_id]);
    for(const b of bookings){const [leaf]=await tx.$queryRaw<Array<{id:string}>>`SELECT make_up_current_session(${b.occurrence_root_session_id}::uuid,${org}::uuid,${b.destination_class_group_id}::uuid) id`;sessions.push(leaf.id);}
    if(session)sessions.push(session.id);
    if(sessions.length)await tx.$queryRaw(Prisma.sql`SELECT id FROM class_sessions WHERE organization_id=${org}::uuid AND id IN (${ids(sessions)}) ORDER BY id FOR UPDATE`);
    if(bookings.length){
      await tx.$queryRaw(Prisma.sql`SELECT id FROM make_up_credits WHERE organization_id=${org}::uuid AND id IN (${ids(bookings.map(b=>b.credit_id))}) ORDER BY id FOR UPDATE`);
      await tx.$queryRaw(Prisma.sql`SELECT id FROM make_up_bookings WHERE organization_id=${org}::uuid AND id IN (${ids(bookings.map(b=>b.id))}) ORDER BY id FOR UPDATE`);
    }
  }
  async student(tx:Tx,org:string,id:string,reason:string,key:string){
    const [prior]=await tx.$queryRaw<Array<{booking_id:string;event_type:string;reason:string}>>`SELECT booking_id,event_type,reason FROM make_up_booking_events WHERE organization_id=${org}::uuid AND idempotency_key=${key}::uuid`;
    if(prior){
      if(prior.booking_id!==id.toLowerCase()||!['STUDENT_CANCELLED_RESTORED','STUDENT_CANCELLED_FORFEITED'].includes(prior.event_type)||prior.reason!==reason)throw conflict('IDEMPOTENCY_KEY_REUSED','This command key belongs to different cancellation semantics.');
      return cancelMakeUpBooking(tx,org,{bookingId:id,kind:'STUDENT',reason,idempotencyKey:key});
    }
    const [booking]=await tx.$queryRaw<Subject[]>`SELECT * FROM make_up_bookings WHERE organization_id=${org}::uuid AND id=${id}::uuid`;
    if(!booking)throw new NotFoundException('Booking not found');
    if(booking.status!=='CONFIRMED')throw conflict('BOOKING_ALREADY_CANCELLED','This booking has already been cancelled.');
    await this.lock(tx,org,[booking]);
    const [state]=await tx.$queryRaw<Array<{status:string;submitted:boolean}>>`SELECT s.status::text status,EXISTS(SELECT 1 FROM attendance_sheets a WHERE a.organization_id=${org}::uuid AND a.class_session_id=s.id AND a.status='SUBMITTED') submitted FROM class_sessions s WHERE s.organization_id=${org}::uuid AND s.id=make_up_current_session(${booking.occurrence_root_session_id}::uuid,${org}::uuid,${booking.destination_class_group_id}::uuid)`;
    if(state.status==='COMPLETED')throw conflict('COMPLETED_SESSION_CANCELLATION_FORBIDDEN','Completed sessions require an audited correction workflow.');
    const [usage]=await tx.$queryRaw<Array<{used:boolean}>>`SELECT make_up_booking_consumed(${id}::uuid,${org}::uuid) used`;
    if(usage.used)throw conflict('ATTENDANCE_RECORDED','Replacement attendance is already recorded. Use the audited correction workflow.');
    if(state.submitted)throw conflict('ATTENDANCE_SUBMITTED','Submitted attendance requires an audited correction workflow.');
    if(state.status!=='SCHEDULED')throw conflict('DESTINATION_UNAVAILABLE','This destination cannot accept a new student cancellation.');
    return cancelMakeUpBooking(tx,org,{bookingId:id,kind:'STUDENT',reason,idempotencyKey:key});
  }
  async prepareProvider(tx:Tx,org:string,sessionId:string,group:string,reason:string,key:string|undefined,authorized:boolean){
    const [schema]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT to_regclass('public.make_up_bookings') IS NOT NULL AS ready`;
    if(!schema.ready){
      if(key)throw new ServiceUnavailableException({reasonCode:'BOOKING_FOUNDATION_PENDING',message:'Idempotent provider cancellation requires its approved booking foundation.'});
      return null;
    }
    const commandKey=(key??bookingLedgerKey(sessionId,'PROVIDER_SESSION_CANCEL:'+org+':'+reason)).toLowerCase();
    const [prior]=await tx.$queryRaw<Array<{session_id:string;receipt:ProviderCancellationReceipt}>>`SELECT class_session_id session_id,new_values->'makeUpProviderCancellation' receipt FROM class_session_history WHERE organization_id=${org}::uuid AND change_type='CANCELLED' AND new_values->'makeUpProviderCancellation'->>'idempotencyKey'=${commandKey} ORDER BY changed_at,id LIMIT 1`;
    if(prior){
      if(!authorized)throw new ForbiddenException({reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED',message:'Provider refunds require enabled local administration.'});
      if(prior.session_id!==sessionId.toLowerCase()||prior.receipt.reason!==reason)throw conflict('IDEMPOTENCY_KEY_REUSED','This session cancellation key belongs to a different request.');
      return {duplicate:true,receipt:prior.receipt,bookings:[] as Subject[]};
    }
    const bookings=await tx.$queryRaw<Subject[]>`SELECT * FROM make_up_bookings WHERE organization_id=${org}::uuid AND status='CONFIRMED' AND occurrence_root_session_id=make_up_root_session(${sessionId}::uuid,${org}::uuid,${group}::uuid) ORDER BY id`;
    if(!bookings.length&&!key&&!authorized)return null;
    if(!authorized)throw new ForbiddenException({reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED',message:'Provider refunds require enabled local administration.'});
    await this.lock(tx,org,bookings,{id:sessionId,group});
    return {duplicate:false,bookings,receipt:{idempotencyKey:commandKey,reason,sessionId:sessionId.toLowerCase(),bookingIds:bookings.map(b=>b.id),eventIds:[] as string[]}};
  }
  async cancelProviderBatch(tx:Tx,org:string,prepared:{bookings:Subject[];receipt:ProviderCancellationReceipt}){
    for(const booking of prepared.bookings){
      // The primitive validates its completed item with ALL IMMEDIATE. Restore
      // deferred mode for the next item's update/event/ledger prefix, never disable checks.
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL DEFERRED');
      const result=await cancelMakeUpBooking(tx,org,{bookingId:booking.id,kind:'PROVIDER',reason:prepared.receipt.reason,idempotencyKey:bookingLedgerKey(prepared.receipt.idempotencyKey,'PROVIDER_SESSION_CANCEL:'+prepared.receipt.sessionId+':'+booking.id)});
      prepared.receipt.eventIds.push(result.event.id);
    }
    return prepared.receipt;
  }
}
