import {Injectable,Logger,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {ResendMailTransport,resendMailReady} from './resend-mail';
type Snapshot={version:1;organization:string;student:string;className:string;instructor:string;startsAt:string;endsAt:string;timeZone:string;location:string|null;reason:string|null;creditOutcome:string;bookingId:string};
/** Version 1 rendering is kept stable for retries of immutable event snapshots. */
export function renderBookingMail(kind:string,p:Snapshot){
 const format=(value:string)=>new Intl.DateTimeFormat('en-US',{timeZone:p.timeZone,dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
 const cancelled=kind==='CANCELLATION';
 return{subject:cancelled?'ActivityOS — make-up booking cancelled':'ActivityOS — make-up booking confirmed',text:[p.organization,'',cancelled?`The make-up booking for ${p.student} was cancelled.`:`The make-up booking for ${p.student} is confirmed.`,`Class: ${p.className}`,`Instructor: ${p.instructor}`,`Start: ${format(p.startsAt)}`,`End: ${format(p.endsAt)}`,`Timezone: ${p.timeZone}`,`Location: ${p.location||'Not specified'}`,...(cancelled?[`Reason: ${p.reason||'Not specified'}`]:[]),`Credit: ${p.creditOutcome}`,'','Manage your booking and email preferences in ActivityOS My Family.'].join('\n')};
}
@Injectable()
export class BookingMailWorker implements OnModuleInit,OnModuleDestroy {
 private timer?:ReturnType<typeof setInterval>;private running=false;private readonly log=new Logger(BookingMailWorker.name);
 constructor(private db:PrismaService,private mail:ResendMailTransport){}
 onModuleInit(){if(process.env.NODE_ENV==='test'||process.env.GUARDIAN_MAIL_MODE!=='resend')return;this.timer=setInterval(()=>void this.drain().catch(()=>this.log.warn('Booking email processing failed; queued messages remain available for retry.')),15000);this.timer.unref()}
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
 async drain(){
  const fixture=process.env.NODE_ENV==='test'&&process.env.GUARDIAN_MAIL_MODE==='fixture';
  if(this.running||(!fixture&&(process.env.GUARDIAN_MAIL_MODE!=='resend'||!resendMailReady())))return;this.running=true;
  try{
   await this.db.$executeRaw`UPDATE booking_notifications n SET suppressed_at=clock_timestamp(),lease_until=NULL,last_error='RECIPIENT_ACCESS_OR_PREFERENCE_CHANGED' WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND (n.lease_until IS NULL OR n.lease_until<=now()) AND NOT EXISTS(SELECT FROM guardian_students gs JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=gs.organization_id JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=gs.organization_id JOIN parent_preferences p ON p.account_id=gr.account_id AND p.booking_notifications WHERE gs.organization_id=n.organization_id AND gs.student_id=n.student_id AND gs.guardian_id=n.guardian_id AND gs.login_enabled AND gr.account_id=n.account_id AND lower(g.email)=n.recipient AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.guardian_id=g.id AND gi.organization_id=g.organization_id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email))`;
   await this.db.$executeRaw`UPDATE booking_notifications n SET suppressed_at=clock_timestamp(),lease_until=NULL,last_error='BOOKING_ALREADY_CANCELLED' FROM make_up_bookings b WHERE b.id=n.booking_id AND n.kind='CONFIRMATION' AND b.status<>'CONFIRMED' AND n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND (n.lease_until IS NULL OR n.lease_until<=now())`;
   await this.db.$executeRaw`UPDATE booking_notifications n SET failed_at=clock_timestamp(),lease_until=NULL,last_error='IDEMPOTENCY_WINDOW_EXPIRED' FROM organizations o WHERE o.id=n.organization_id AND ((n.kind='CONFIRMATION' AND o.make_up_booking_confirmation_emails_enabled) OR (n.kind='CANCELLATION' AND o.make_up_booking_cancellation_emails_enabled)) AND n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND n.first_attempt_at<now()-interval '23 hours' AND (n.lease_until IS NULL OR n.lease_until<=now())`;
   for(let i=0;i<10;i++){
    const [item]=await this.db.$queryRaw<Array<{id:string;attempts:number}>>`WITH candidate AS(SELECT n.id FROM booking_notifications n JOIN organizations o ON o.id=n.organization_id WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND n.next_attempt_at<=now() AND (n.lease_until IS NULL OR n.lease_until<=now()) AND ((n.kind='CONFIRMATION' AND o.make_up_booking_confirmation_emails_enabled) OR (n.kind='CANCELLATION' AND o.make_up_booking_cancellation_emails_enabled)) ORDER BY n.next_attempt_at,n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED) UPDATE booking_notifications n SET attempts=n.attempts+1,first_attempt_at=COALESCE(n.first_attempt_at,clock_timestamp()),lease_until=now()+interval '60 seconds' FROM candidate WHERE n.id=candidate.id RETURNING n.id,n.attempts`;
    if(!item)break;
    const n=await this.db.bookingNotification.findUniqueOrThrow({where:{id:item.id}});
    const live=await this.db.guardianStudentGrant.findFirst({where:{accountId:n.accountId,organizationId:n.organizationId,account:{parentPreferences:{bookingNotifications:true}},relationship:{organizationId:n.organizationId,guardianId:n.guardianId,studentId:n.studentId,loginEnabled:true,guardian:{email:n.recipient}}},select:{relationshipId:true}});
    if(!live){await this.db.bookingNotification.updateMany({where:{id:n.id,attempts:item.attempts},data:{suppressedAt:new Date(),leaseUntil:null,lastError:'RECIPIENT_ACCESS_OR_PREFERENCE_CHANGED'}});continue;}
    try{
     const message=renderBookingMail(n.kind,n.payload as unknown as Snapshot);const result=await this.mail.send({...message,to:n.recipient,key:'make-up-booking/'+n.id});
     await this.db.bookingNotification.updateMany({where:{id:n.id,attempts:item.attempts},data:{processedAt:new Date(),leaseUntil:null,providerMessageId:result.id,lastError:null}});
     this.log.log(`Booking email ${n.id} accepted by Resend: ${result.id}`);
    }catch{await this.db.bookingNotification.updateMany({where:{id:n.id,attempts:item.attempts},data:{leaseUntil:null,nextAttemptAt:new Date(Date.now()+Math.min(3600,30*2**(item.attempts-1))*1000),lastError:'DELIVERY_FAILED',...(item.attempts>=5?{failedAt:new Date()}:{} )}})}
   }
  }finally{this.running=false}
 }
}
