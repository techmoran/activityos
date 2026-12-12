import {Injectable,Logger,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {ResendMailTransport,resendMailReady} from './resend-mail';
export type ReminderSnapshot={version:1;organization:string;students:string[];studentIds:string[];makeUpStudents:string[];className:string;instructor:string;startsAt:string;endsAt:string;timeZone:string;location:string|null;sessionId:string};
export function renderReminderMail(p:ReminderSnapshot){
 const format=(value:string)=>new Intl.DateTimeFormat('en-US',{timeZone:p.timeZone,dateStyle:'full',timeStyle:'short'}).format(new Date(value));
 return{subject:'ActivityOS — upcoming class reminder',text:[p.organization,'','A reminder about your upcoming class.',`Student(s): ${p.students.join(', ')}`,`Class: ${p.className}`,...(p.makeUpStudents.length?[`Make-up participant(s): ${p.makeUpStudents.join(', ')}`]:[]),`Start: ${format(p.startsAt)}`,`End: ${format(p.endsAt)}`,`Timezone: ${p.timeZone}`,`Instructor: ${p.instructor}`,`Location: ${p.location||'Not specified'}`,'','Check the latest schedule in ActivityOS My Family. Manage class reminders in My Family → Settings.'].join('\n')};
}
@Injectable()
export class ClassReminderWorker implements OnModuleInit,OnModuleDestroy {
 private timer?:ReturnType<typeof setInterval>;private running=false;private readonly log=new Logger(ClassReminderWorker.name);
 constructor(private db:PrismaService,private mail:ResendMailTransport){}
 onModuleInit(){if(process.env.NODE_ENV==='test'||process.env.GUARDIAN_MAIL_MODE!=='resend')return;this.timer=setInterval(()=>void this.drain().catch(()=>this.log.warn('Class reminder processing failed; queued messages remain available for retry.')),15000);this.timer.unref()}
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
 async drain(){
  const fixture=process.env.NODE_ENV==='test'&&process.env.GUARDIAN_MAIL_MODE==='fixture';
  if(this.running||(!fixture&&(process.env.GUARDIAN_MAIL_MODE!=='resend'||!resendMailReady())))return;this.running=true;
  try{
   const organizations=await this.db.$queryRaw<Array<{id:string}>>`SELECT id FROM organizations WHERE class_reminder_emails_enabled ORDER BY id`;
   for(const organization of organizations)await this.db.$executeRaw`SELECT queue_class_reminders(${organization.id}::uuid)`;
   await this.db.$executeRaw`UPDATE class_reminders n SET suppressed_at=clock_timestamp(),lease_until=NULL,last_error='REMINDER_NO_LONGER_ELIGIBLE' WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND (n.lease_until IS NULL OR n.lease_until<=now()) AND NOT class_reminder_allowed(n)`;
   await this.db.$executeRaw`UPDATE class_reminders n SET failed_at=clock_timestamp(),lease_until=NULL,last_error='IDEMPOTENCY_WINDOW_EXPIRED' WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND n.first_attempt_at<now()-interval '23 hours' AND (n.lease_until IS NULL OR n.lease_until<=now())`;
   for(let i=0;i<10;i++){
    const [item]=await this.db.$queryRaw<Array<{id:string;attempts:number}>>`WITH candidate AS(SELECT n.id FROM class_reminders n JOIN organizations o ON o.id=n.organization_id WHERE n.processed_at IS NULL AND n.failed_at IS NULL AND n.suppressed_at IS NULL AND n.next_attempt_at<=now() AND (n.lease_until IS NULL OR n.lease_until<=now()) AND o.class_reminder_emails_enabled AND class_reminder_allowed(n) ORDER BY n.next_attempt_at,n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED) UPDATE class_reminders n SET attempts=n.attempts+1,first_attempt_at=COALESCE(n.first_attempt_at,clock_timestamp()),lease_until=now()+interval '60 seconds' FROM candidate WHERE n.id=candidate.id RETURNING n.id,n.attempts`;
    if(!item)break;
    const n=await this.db.classReminder.findUniqueOrThrow({where:{id:item.id}});
    const [live]=await this.db.$queryRaw<Array<{allowed:boolean}>>`SELECT class_reminder_allowed(n) allowed FROM class_reminders n WHERE n.id=${n.id}::uuid`;
    if(!live?.allowed){await this.db.classReminder.updateMany({where:{id:n.id,attempts:item.attempts},data:{suppressedAt:new Date(),leaseUntil:null,lastError:'RECIPIENT_ACCESS_OR_PREFERENCE_CHANGED'}});continue;}
    try{
     const message=renderReminderMail(n.payload as unknown as ReminderSnapshot);const result=await this.mail.send({...message,to:n.recipient,key:'class-reminder/'+n.id});
     await this.db.classReminder.updateMany({where:{id:n.id,attempts:item.attempts},data:{processedAt:new Date(),leaseUntil:null,providerMessageId:result.id,lastError:null}});
     this.log.log(`Class reminder ${n.id} accepted by Resend: ${result.id}`);
    }catch{await this.db.classReminder.updateMany({where:{id:n.id,attempts:item.attempts},data:{leaseUntil:null,nextAttemptAt:new Date(Date.now()+Math.min(3600,30*2**(item.attempts-1))*1000),lastError:'DELIVERY_FAILED',...(item.attempts>=5?{failedAt:new Date()}:{} )}})}
   }
  }finally{this.running=false}
 }
}
