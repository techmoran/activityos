import {ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {recordApproval} from '../common/admin-approval';
import {lockOrganizationRow} from '../common/organization-row-lock';
import {requestIdentity} from '../identity/request-context';
import {resendMailReady} from '../notifications/resend-mail';
import {guardianDeliveryStatus} from './notification-settings.service';
import {PaginationQueryDto} from '../common/dto/pagination-query.dto';
type Tx=Prisma.TransactionClient;
export type FamilyMailKind='INVITATION'|'BOOKING'|'CLASS_CHANGE'|'REMINDER';
type Mail={id:string;kind:FamilyMailKind;type:string;recipient:string;createdAt:Date;attempts:number;firstAttemptAt:Date|null;sentAt:Date|null;failedAt:Date|null;suppressedAt:Date|null;leaseUntil:Date|null;lastError:string|null;payload:Prisma.JsonValue;dueAt:Date|null};
const tables={INVITATION:'guardian_notifications',BOOKING:'booking_notifications',CLASS_CHANGE:'session_notifications',REMINDER:'class_reminders'} as const;
@Injectable()
export class FamilyNotificationsService {
 constructor(private db:PrismaService){}
 private union(org:string,guardian:string){return Prisma.sql`
 SELECT i.id,'INVITATION'::text kind,'Parent Portal invitation'::text type,i.email recipient,i.created_at,n.attempts,i.created_at first_attempt_at,n.delivered_at sent_at,n.failed_at,
 CASE WHEN i.revoked_at IS NOT NULL OR i.accepted_at IS NOT NULL OR i.expires_at<=now() THEN i.created_at ELSE NULL END suppressed_at,n.lease_until,NULL::text last_error,'{}'::jsonb payload,NULL::timestamptz due_at
 FROM guardian_invitations i JOIN guardian_notifications n ON n.invitation_id=i.id WHERE i.organization_id=${org}::uuid AND i.guardian_id=${guardian}::uuid
 UNION ALL SELECT id,'BOOKING',CASE WHEN kind='CONFIRMATION' THEN 'Make-up confirmation' ELSE 'Make-up cancellation' END,recipient,created_at,attempts,first_attempt_at,processed_at,failed_at,suppressed_at,lease_until,last_error,payload,NULL::timestamptz FROM booking_notifications WHERE organization_id=${org}::uuid AND guardian_id=${guardian}::uuid
 UNION ALL SELECT id,'CLASS_CHANGE',CASE WHEN kind='RESCHEDULE' THEN 'Class rescheduled' ELSE 'Class cancelled' END,recipient,created_at,attempts,first_attempt_at,processed_at,failed_at,suppressed_at,lease_until,last_error,payload,NULL::timestamptz FROM session_notifications WHERE organization_id=${org}::uuid AND guardian_id=${guardian}::uuid
 UNION ALL SELECT id,'REMINDER','Class reminder',recipient,created_at,attempts,first_attempt_at,processed_at,failed_at,suppressed_at,lease_until,last_error,payload,due_at FROM class_reminders WHERE organization_id=${org}::uuid AND guardian_id=${guardian}::uuid`}
 private projection=Prisma.sql`id,kind,type,recipient,created_at AS "createdAt",attempts,first_attempt_at AS "firstAttemptAt",sent_at AS "sentAt",failed_at AS "failedAt",suppressed_at AS "suppressedAt",lease_until AS "leaseUntil",last_error AS "lastError",payload,due_at AS "dueAt"`;
 private ready(){return(process.env.NODE_ENV==='test'&&process.env.GUARDIAN_MAIL_MODE==='fixture')||(process.env.GUARDIAN_MAIL_MODE==='resend'&&resendMailReady())}
 private async eligibility(tx:Tx,org:string,n:Mail):Promise<string|null>{
  if(n.sentAt)return 'This email has already been processed.';
  if(n.suppressedAt)return 'This message is no longer eligible. Check current access and class details.';
  if(!n.failedAt)return 'This email is already queued or being processed.';
  if(n.leaseUntil&&n.leaseUntil>new Date())return 'Delivery is still in progress. Refresh shortly.';
  if(n.attempts!==5)return 'The manual retry allowance has been used. Review delivery before sending another message.';
  if(!n.firstAttemptAt||Date.now()-n.firstAttemptAt.getTime()>=23*3600000||n.lastError==='IDEMPOTENCY_WINDOW_EXPIRED')return 'The safe retry window has expired. Delivery must be reviewed to avoid a duplicate.';
  if(!this.ready())return 'Email delivery is unavailable. Check Settings → Notifications.';
  if(n.kind==='INVITATION'){
   const [r]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT (o.guardian_invitation_emails_enabled AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() AND i.email=g.email AND EXISTS(SELECT FROM guardian_students gs WHERE gs.organization_id=i.organization_id AND gs.guardian_id=g.id AND gs.login_enabled AND gs.id=ANY(i.relationship_ids) AND NOT EXISTS(SELECT FROM guardian_student_grants gr WHERE gr.relationship_id=gs.id))) allowed FROM guardian_invitations i JOIN guardians g ON g.id=i.guardian_id AND g.organization_id=i.organization_id JOIN organizations o ON o.id=i.organization_id WHERE i.id=${n.id}::uuid AND i.organization_id=${org}::uuid`;
   if(!r?.allowed)return 'The invitation is inactive or invitation emails are paused. Use Resend invitation when appropriate.';
   if(process.env.NODE_ENV!=='test'&&!guardianDeliveryStatus().ready)return 'Invitation delivery configuration is incomplete.';
  }else if(n.kind==='REMINDER'){
   const [r]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT class_reminder_allowed(n) AND n.due_at<=now() allowed FROM class_reminders n WHERE id=${n.id}::uuid AND organization_id=${org}::uuid`;
   if(!r?.allowed)return 'This reminder is too late, paused, or no longer matches current access, preferences or participation.';
  }else if(n.kind==='CLASS_CHANGE'){
   const [r]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT session_notification_recipient_allowed(n) AND ((n.kind='RESCHEDULE' AND o.session_reschedule_emails_enabled AND EXISTS(SELECT FROM class_sessions s WHERE s.organization_id=n.organization_id AND s.id=(n.payload->>'sessionId')::uuid AND s.status='SCHEDULED' AND s.starts_at=(n.payload->>'startsAt')::timestamptz AND s.ends_at=(n.payload->>'endsAt')::timestamptz)) OR (n.kind='CANCELLATION' AND o.session_cancellation_emails_enabled)) allowed FROM session_notifications n JOIN organizations o ON o.id=n.organization_id WHERE n.id=${n.id}::uuid AND n.organization_id=${org}::uuid`;
   if(!r?.allowed)return 'Class-change emails are paused, consent/access changed, or this class changed again.';
  }else{
   const [r]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT ((n.kind='CONFIRMATION' AND o.make_up_booking_confirmation_emails_enabled AND b.status='CONFIRMED') OR (n.kind='CANCELLATION' AND o.make_up_booking_cancellation_emails_enabled)) AND EXISTS(SELECT FROM guardian_students gs JOIN guardians g ON g.id=gs.guardian_id AND g.organization_id=gs.organization_id JOIN guardian_student_grants gr ON gr.relationship_id=gs.id AND gr.organization_id=gs.organization_id JOIN parent_preferences p ON p.account_id=gr.account_id AND p.booking_notifications WHERE gs.organization_id=n.organization_id AND gs.guardian_id=n.guardian_id AND gs.student_id=n.student_id AND gs.login_enabled AND gr.account_id=n.account_id AND lower(g.email)=n.recipient AND EXISTS(SELECT FROM guardian_invitations gi WHERE gi.guardian_id=g.id AND gi.organization_id=g.organization_id AND gi.accepted_by_id=gr.account_id AND gi.accepted_at IS NOT NULL AND gi.email=g.email)) allowed FROM booking_notifications n JOIN organizations o ON o.id=n.organization_id JOIN make_up_bookings b ON b.id=n.booking_id AND b.organization_id=n.organization_id WHERE n.id=${n.id}::uuid AND n.organization_id=${org}::uuid`;
   if(!r?.allowed)return 'Booking emails are paused, consent/access changed, or the booking is no longer current.';
  }
  return null;
 }
 async get(org:string,guardian:string,q:PaginationQueryDto){return this.db.$transaction(async tx=>{
  const g=await tx.guardian.findUnique({where:{id_organizationId:{id:guardian,organizationId:org}},select:{links:{select:{id:true,loginEnabled:true,grant:{select:{accountId:true,account:{select:{parentPreferences:true}}}}}},invitations:{orderBy:{createdAt:'desc'},take:1,select:{createdAt:true,acceptedAt:true,expiresAt:true,revokedAt:true,relationshipIds:true}}}});if(!g)throw new NotFoundException('Family not found.');
  const accounts=new Map(g.links.filter(l=>l.loginEnabled&&l.grant).map(l=>[l.grant!.accountId,l.grant!.account.parentPreferences]));
  const latest=g.invitations[0];const awaiting=g.links.filter(l=>l.loginEnabled&&!l.grant&&latest&&!latest.acceptedAt&&!latest.revokedAt&&latest.expiresAt>new Date()&&latest.relationshipIds.includes(l.id));
  const preferences=Array.from(accounts.values());
  const summarize=(key:'emailReminders'|'scheduleChanges'|'bookingNotifications')=>!preferences.length?'NOT_CONNECTED':preferences.every(p=>p?.[key]===true)?'ON':preferences.every(p=>!p?.[key])?'OFF':'MIXED';
  const source=this.union(org,guardian);
  const [counts,rows,settings]=await Promise.all([tx.$queryRaw<Array<{count:number}>>`SELECT count(*)::int count FROM(${source}) n`,tx.$queryRaw<Mail[]>`SELECT ${this.projection} FROM(${source}) n ORDER BY created_at DESC,id DESC,kind OFFSET ${(q.page-1)*q.pageSize} LIMIT ${q.pageSize}`,tx.organization.findUniqueOrThrow({where:{id:org},select:{classReminderEmailsEnabled:true,sessionRescheduleEmailsEnabled:true,sessionCancellationEmailsEnabled:true,makeUpBookingConfirmationEmailsEnabled:true,makeUpBookingCancellationEmailsEnabled:true,guardianInvitationEmailsEnabled:true}})]);
  const data=await Promise.all(rows.map(async n=>{const retryReason=n.failedAt?await this.eligibility(tx,org,n):null;return{id:n.id,kind:n.kind,type:n.type,recipient:n.recipient,createdAt:n.createdAt,sentAt:n.sentAt,attempts:n.attempts,status:n.sentAt?(n.kind==='INVITATION'?'Processed':'Sent'):n.suppressedAt?'Not sent':n.failedAt?'Failed':n.attempts?'Retry pending':'Queued',canRetry:!!n.failedAt&&!retryReason,retryReason,className:(n.payload as {className?:string}).className??null}}));
  return{preferences:{reminders:summarize('emailReminders'),classChanges:summarize('scheduleChanges'),bookings:summarize('bookingNotifications')},settings,deliveryReady:this.ready(),onboarding:{connected:g.links.filter(l=>l.loginEnabled&&l.grant).length,awaitingAcceptance:awaiting.length,needsInvitation:g.links.filter(l=>l.loginEnabled&&!l.grant).length-awaiting.length,disabled:g.links.filter(l=>!l.loginEnabled).length,lastInvitation:latest?{createdAt:latest.createdAt,acceptedAt:latest.acceptedAt,expiresAt:latest.expiresAt,revokedAt:latest.revokedAt}:null},activity:{data,pagination:{page:q.page,pageSize:q.pageSize,totalRecords:counts[0].count,totalPages:Math.ceil(counts[0].count/q.pageSize)}}};
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead})}
 async retry(org:string,guardian:string,id:string,kind:FamilyMailKind,key:string){return this.db.$transaction(async tx=>{
  await lockOrganizationRow(tx,org);
  const [receipt]=await tx.$queryRaw<Array<{operation:string;target_id:string;evidence:{guardianId:string;kind:string}}>>`SELECT operation,target_id,evidence FROM admin_configuration_events WHERE organization_id=${org}::uuid AND command_key=${key}::uuid`;
  if(receipt){if(receipt.operation!=='FAMILY_EMAIL_RETRY'||receipt.target_id!==id||receipt.evidence.guardianId!==guardian||receipt.evidence.kind!==kind)throw new ConflictException('This retry key belongs to a different action. Refresh and try again.');return{queued:true,duplicate:true}}
  const table=Prisma.raw(tables[kind]);const column=Prisma.raw(kind==='INVITATION'?'invitation_id':'id');
  await tx.$queryRaw`SELECT ${column} FROM ${table} WHERE ${column}=${id}::uuid AND ${kind==='INVITATION'?Prisma.sql`EXISTS(SELECT FROM guardian_invitations i WHERE i.id=invitation_id AND i.organization_id=${org}::uuid AND i.guardian_id=${guardian}::uuid)`:Prisma.sql`organization_id=${org}::uuid AND guardian_id=${guardian}::uuid`} FOR UPDATE`;
  const [n]=await tx.$queryRaw<Mail[]>`SELECT ${this.projection} FROM(${this.union(org,guardian)}) n WHERE id=${id}::uuid AND kind=${kind}`;
  if(!n)throw new NotFoundException('Family email not found.');
  const reason=await this.eligibility(tx,org,n);if(reason)throw new ConflictException(reason);
  await tx.$executeRaw`UPDATE ${table} SET failed_at=NULL,next_attempt_at=clock_timestamp(),lease_until=NULL WHERE ${column}=${id}::uuid`;
  await recordApproval(tx,org,'FAMILY_EMAIL_RETRY',id,{operatorName:requestIdentity.getStore()!.accountId!,approvalReference:'Confirmed family email retry'},key,{guardianId:guardian,kind,previousAttempts:n.attempts,previousFailure:n.failedAt,previousError:n.lastError},true);
  return{queued:true,duplicate:false};
 })}
}
