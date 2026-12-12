import {Injectable,Logger,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {ResendMailTransport,resendMailReady} from './resend-mail';
export type SessionMailSnapshot={version:1;organization:string;students:string[];studentIds:string[];className:string;instructor:string;oldStartsAt:string;oldEndsAt:string;oldTimeZone:string;startsAt:string;endsAt:string;timeZone:string;location:string|null;reason:string|null;sessionId:string};
export function renderSessionMail(kind:string,p:SessionMailSnapshot){
 const format=(value:string,zone:string)=>new Intl.DateTimeFormat('en-US',{timeZone:zone,dateStyle:'full',timeStyle:'short'}).format(new Date(value));
 const cancelled=kind==='CANCELLATION';
 return{subject:cancelled?'ActivityOS — class cancelled':'ActivityOS — class rescheduled',text:[p.organization,'',cancelled?'Your class has been cancelled.':'Your class has been rescheduled.',`Student(s): ${p.students.join(', ')}`,`Class: ${p.className}`,`Original start: ${format(p.oldStartsAt,p.oldTimeZone)}`,`Original end: ${format(p.oldEndsAt,p.oldTimeZone)}`,`Original timezone: ${p.oldTimeZone}`,...(cancelled?[`Reason: ${p.reason==='Replaced by future recurring schedule change'?'This occurrence was replaced by an updated recurring schedule. Check My Family for the new classes.':p.reason||'Please contact the school for details.'}`]:[`New start: ${format(p.startsAt,p.timeZone)}`,`New end: ${format(p.endsAt,p.timeZone)}`,`Timezone: ${p.timeZone}`,`Instructor: ${p.instructor}`,`Location: ${p.location||'Not specified'}`]),'','Check the latest schedule in ActivityOS My Family. Manage class-change emails in My Family → Settings.'].join('\n')};
}
@Injectable()
export class SessionMailWorker implements OnModuleInit,OnModuleDestroy {
 private timer?:ReturnType<typeof setInterval>;private running=false;private readonly log=new Logger(SessionMailWorker.name);
 constructor(private db:PrismaService,private mail:ResendMailTransport){}
 onModuleInit(){if(process.env.NODE_ENV==='test'||process.env.GUARDIAN_MAIL_MODE!=='resend')return;this.timer=setInterval(()=>void this.drain().catch(()=>this.log.warn('Class change email processing failed; queued messages remain available for retry.')),15000);this.timer.unref()}
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
 async drain(){
  const fixture=process.env.NODE_ENV==='test'&&process.env.GUARDIAN_MAIL_MODE==='fixture';
  if(this.running||(!fixture&&(process.env.GUARDIAN_MAIL_MODE!=='resend'||!resendMailReady())))return;this.running=true;
  try{
   await this.db.$executeRaw`UPDATE session_notifications n SET suppressed_at=clock_timestamp(),lease_until=NULL,last_error='RECIPIENT_ACCESS_OR_PREFERENCE_CHANGED' WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND (n.lease_until IS NULL OR n.lease_until<=now()) AND NOT session_notification_recipient_allowed(n)`;
   await this.db.$executeRaw`UPDATE session_notifications n SET suppressed_at=clock_timestamp(),lease_until=NULL,last_error='CLASS_CHANGED_AGAIN' WHERE n.kind='RESCHEDULE' AND n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND (n.lease_until IS NULL OR n.lease_until<=now()) AND NOT EXISTS(SELECT FROM class_sessions s WHERE s.id=(n.payload->>'sessionId')::uuid AND s.organization_id=n.organization_id AND s.status='SCHEDULED' AND s.starts_at=(n.payload->>'startsAt')::timestamptz AND s.ends_at=(n.payload->>'endsAt')::timestamptz)`;
   await this.db.$executeRaw`UPDATE session_notifications n SET failed_at=clock_timestamp(),lease_until=NULL,last_error='IDEMPOTENCY_WINDOW_EXPIRED' FROM organizations o WHERE o.id=n.organization_id AND ((n.kind='RESCHEDULE' AND o.session_reschedule_emails_enabled) OR (n.kind='CANCELLATION' AND o.session_cancellation_emails_enabled)) AND n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND n.first_attempt_at<now()-interval '23 hours' AND (n.lease_until IS NULL OR n.lease_until<=now())`;
   for(let i=0;i<10;i++){
    const [item]=await this.db.$queryRaw<Array<{id:string;attempts:number}>>`WITH candidate AS(SELECT n.id FROM session_notifications n JOIN organizations o ON o.id=n.organization_id WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND n.next_attempt_at<=now() AND (n.lease_until IS NULL OR n.lease_until<=now()) AND ((n.kind='RESCHEDULE' AND o.session_reschedule_emails_enabled) OR (n.kind='CANCELLATION' AND o.session_cancellation_emails_enabled)) ORDER BY n.next_attempt_at,n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED) UPDATE session_notifications n SET attempts=n.attempts+1,first_attempt_at=COALESCE(n.first_attempt_at,clock_timestamp()),lease_until=now()+interval '60 seconds' FROM candidate WHERE n.id=candidate.id RETURNING n.id,n.attempts`;
    if(!item)break;
    const n=await this.db.sessionNotification.findUniqueOrThrow({where:{id:item.id}});
    const [live]=await this.db.$queryRaw<Array<{allowed:boolean}>>`SELECT session_notification_recipient_allowed(n) allowed FROM session_notifications n WHERE n.id=${n.id}::uuid`;
    if(!live?.allowed){await this.db.sessionNotification.updateMany({where:{id:n.id,attempts:item.attempts},data:{suppressedAt:new Date(),leaseUntil:null,lastError:'RECIPIENT_ACCESS_OR_PREFERENCE_CHANGED'}});continue;}
    try{
     const message=renderSessionMail(n.kind,n.payload as unknown as SessionMailSnapshot);const result=await this.mail.send({...message,to:n.recipient,key:'class-change/'+n.id});
     await this.db.sessionNotification.updateMany({where:{id:n.id,attempts:item.attempts},data:{processedAt:new Date(),leaseUntil:null,providerMessageId:result.id,lastError:null}});
     this.log.log(`Class change email ${n.id} accepted by Resend: ${result.id}`);
    }catch{await this.db.sessionNotification.updateMany({where:{id:n.id,attempts:item.attempts},data:{leaseUntil:null,nextAttemptAt:new Date(Date.now()+Math.min(3600,30*2**(item.attempts-1))*1000),lastError:'DELIVERY_FAILED',...(item.attempts>=5?{failedAt:new Date()}:{} )}})}
   }
  }finally{this.running=false}
 }
}
