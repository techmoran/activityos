import { assertParentStudent } from '../parent/student-grant';
import { requestIdentity } from '../identity/request-context';
import { organizationScopeWhere } from '../common/demo-organization.service';
import { createHash } from 'node:crypto';
import { policyClock, policyRule, recordedPolicy, resolvePolicy } from '../credit-policies/policy-resolver';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AbsenceRequest, AttendanceStatus, OrganizationMakeUpPolicyVersion, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getCalendarDates } from '../class-sessions/session-time';
import { AbsenceOccurrence, AbsenceOccurrenceService } from './absence-occurrence.service';
import { AbsencePolicyService } from './absence-policy.service';
import { CreateAbsencePolicyDto,PolicyPageDto,ListAbsencesDto,RecordAbsenceDto,ReviewAbsenceDto,WithdrawAbsenceDto } from './dto/absence.dto';

export function evaluateAbsence(policy:Pick<OrganizationMakeUpPolicyVersion,'id'|'minimumNoticeHours'|'eligibleAbsenceStatuses'>,occurrence:{startsAt:Date;endsAt:Date},recordedAt:Date,claimedNoticeAt:Date|null,mark:{status:AttendanceStatus|null;submitted:boolean}|null,overrideNotice=false,asOf=new Date()){
  const deadline=new Date(occurrence.startsAt.getTime()-policy.minimumNoticeHours*3600000);
  const onTime=recordedAt<=deadline;
  const verified=!!mark?.submitted&&occurrence.endsAt<=asOf;
  const qualifies=verified&&mark?.status!==null&&policy.eligibleAbsenceStatuses.includes(mark!.status!);
  const conflict=verified&&!qualifies;
  const eligibility=conflict?'INELIGIBLE':!onTime&&!overrideNotice?'PENDING_REVIEW':qualifies?'ELIGIBLE':'ELIGIBLE_PENDING_ATTENDANCE';
  return {eligibility:eligibility as AbsenceRequest['eligibility'],snapshot:{evaluatedAt:asOf.toISOString(),policyVersionId:policy.id,minimumNoticeHours:policy.minimumNoticeHours,eligibleAbsenceStatuses:policy.eligibleAbsenceStatuses,evaluatedStart:occurrence.startsAt.toISOString(),recordedAt:recordedAt.toISOString(),claimedNoticeAt:claimedNoticeAt?.toISOString()??null,deadline:deadline.toISOString(),noticeResult:onTime?'ON_TIME':'LATE',overrideNotice,attendanceVerification:verified?(qualifies?'VERIFIED':'CONFLICT'):'PENDING',attendanceStatus:mark?.status??null,eligibility,creditIssued:false}};
}
const relations={student:{select:{id:true,firstName:true,lastName:true,status:true}},classGroup:{select:{id:true,name:true}},policyVersion:true,classGroupPolicyVersion:true} satisfies Prisma.AbsenceRequestInclude;
@Injectable()
export class AbsenceRequestsService {
  constructor(private readonly prisma:PrismaService,private readonly occurrences:AbsenceOccurrenceService,private readonly policies:AbsencePolicyService){}
  private run<T>(write:boolean,read:(tx:Prisma.TransactionClient,org:{id:string;name:string;timezone:string})=>Promise<T>){
    return this.prisma.$transaction(async(tx)=>{
      if(!write)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const [ready]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT to_regclass('public.absence_requests') IS NOT NULL AND to_regclass('public.absence_eligibility_decisions') IS NOT NULL AND to_regclass('public.organization_make_up_policy_versions') IS NOT NULL AND to_regclass('public.absence_make_up_events') IS NOT NULL AS ready`;
      if(!ready.ready)throw new ServiceUnavailableException('Absence recording is unavailable until its approved database migration is applied. Existing attendance and scheduling remain available.');
      const org=await tx.organization.findUniqueOrThrow({where:organizationScopeWhere(),select:{id:true,name:true,timezone:true}});
      if(write)await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org.id}::uuid FOR UPDATE`;
      return read(tx,org);
    },{isolationLevel:write?Prisma.TransactionIsolationLevel.ReadCommitted:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
  }
  private async studentLock(tx:Prisma.TransactionClient,org:string,id:string){const rows=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM students WHERE organization_id=${org}::uuid AND id=${id}::uuid FOR UPDATE`;if(!rows.length)throw new NotFoundException('Student not found');}
  private async enrollment(tx:Prisma.TransactionClient,org:string,studentId:string,o:AbsenceOccurrence){
    const rows=await tx.enrollment.findMany({where:{organizationId:org,studentId,classGroupId:o.classGroupId,enrolledAt:{lte:o.startsAt},OR:[{endedAt:null},{endedAt:{gt:o.startsAt}}]},take:2});
    if(rows.length!==1)throw new ConflictException({message:rows.length?'Historical enrollment is ambiguous; an override cannot select an enrollment.':'The student was not enrolled at this occurrence start.',reasonCode:rows.length?'AMBIGUOUS_ENROLLMENT':'NOT_ENROLLED'});return rows[0];
  }
  private identity(o:AbsenceOccurrence):Prisma.AbsenceRequestWhereInput{return o.sourceKind==='RECURRING'?{sourceKind:'RECURRING',recurringScheduleId:o.recurringScheduleId,sourceOccurrenceDate:o.sourceOccurrenceDate}:{sourceKind:'SESSION',rootSessionId:o.rootSessionId};}
  private async mark(tx:Prisma.TransactionClient,org:string,studentId:string,sessionId:string|null){if(!sessionId)return null;const record=await tx.attendanceRecord.findFirst({where:{organizationId:org,studentId,classSessionId:sessionId},select:{status:true,attendanceSheet:{select:{status:true}}}});if(record)return {status:record.status,submitted:record.attendanceSheet.status==='SUBMITTED'};const sheet=await tx.attendanceSheet.findFirst({where:{organizationId:org,classSessionId:sessionId},select:{status:true}});return sheet?.status==='SUBMITTED'?{status:null,submitted:true}:null;}
  private async detail(tx:Prisma.TransactionClient,org:string,id:string){const value=await tx.absenceRequest.findFirst({where:{id,organizationId:org},include:{...relations,events:{orderBy:[{occurredAt:'asc'},{id:'asc'}]}}});if(!value)throw new NotFoundException('Absence request not found');const [lifecycle]=await tx.$queryRaw<Array<{decision:unknown;entitlement:unknown}>>`SELECT
 (SELECT to_jsonb(d) FROM absence_eligibility_decisions d WHERE d.absence_id=${id}::uuid AND d.organization_id=${org}::uuid) decision,
 (SELECT jsonb_build_object('id',c.id,'issuanceBasis',c.issuance_basis,'expiresAt',c.expires_at,'availableQuantity',make_up_credit_available_quantity(c.id,c.organization_id,credit_command_now()),'sourceState',st.state) FROM make_up_credits c LEFT JOIN credit_source_state st ON st.credit_id=c.id WHERE c.absence_request_id=${id}::uuid AND c.organization_id=${org}::uuid) entitlement`;
 return {...value,resolvedPolicy:await recordedPolicy(tx,value),...lifecycle};}
  private async event(tx:Prisma.TransactionClient,row:AbsenceRequest,type:'RECORDED'|'ACKNOWLEDGED'|'REJECTED'|'WITHDRAWN',previous:AbsenceRequest['state']|null,reason:string,evidence:Prisma.InputJsonValue){await tx.absenceMakeUpEvent.create({data:{organizationId:row.organizationId,absenceRequestId:row.id,eventType:type,previousState:previous,newState:row.state,reason,evidence,actorId:null,occurredAt:new Date()}});}

  create(dto:RecordAbsenceDto){return this.run(true,async(tx,org)=>{
    await assertParentStudent(tx, org.id, dto.studentId);
    const {idempotencyKey,...semantic}=dto;
    const fingerprint=createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(semantic).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,k.endsWith('Id')&&typeof v==='string'?v.toLowerCase():v])))).digest('hex');
    if(idempotencyKey){const [prior]=await tx.$queryRaw<Array<{fingerprint:string;result:unknown}>>`SELECT fingerprint,result FROM make_up_command_receipts WHERE organization_id=${org.id}::uuid AND command_key=${idempotencyKey}::uuid`;if(prior){if(prior.fingerprint!==fingerprint)throw new ConflictException({reasonCode:'IDEMPOTENCY_KEY_REUSED',message:'This notice key belongs to different inputs.'});return prior.result;}}
    const finish=async(result:unknown)=>{if(idempotencyKey)await tx.$executeRaw`INSERT INTO make_up_command_receipts(organization_id,command_key,operation,fingerprint,result) VALUES(${org.id}::uuid,${idempotencyKey}::uuid,'RECORD_NOTICE',${fingerprint},${JSON.stringify(result)}::jsonb)`;return result;};
    if(!dto.sessionId&&(!dto.classGroupId||!dto.scheduleId||!dto.sourceOccurrenceDate||!dto.expectedScheduleVersionId||!dto.expectedTimezoneVersionId))throw new BadRequestException('Select a complete projected occurrence or a saved session.');
    await this.studentLock(tx,org.id,dto.studentId);
    // A retry retains the original notice/policy even if a projected date later changes.
    if(!dto.sessionId&&dto.scheduleId&&dto.sourceOccurrenceDate&&dto.classGroupId){const old=await tx.absenceRequest.findFirst({where:{organizationId:org.id,studentId:dto.studentId,classGroupId:dto.classGroupId,sourceKind:'RECURRING',recurringScheduleId:dto.scheduleId,sourceOccurrenceDate:new Date(dto.sourceOccurrenceDate)}});if(old)return finish({request:await this.detail(tx,org.id,old.id),duplicate:true});}
    const o=await this.occurrences.resolve(tx,org.id,dto);
    const existing=await tx.absenceRequest.findFirst({where:{organizationId:org.id,studentId:dto.studentId,...this.identity(o)}});if(existing)return finish({request:await this.detail(tx,org.id,existing.id),duplicate:true});
    if(dto.sessionId&&o.resolvedSessionId!==dto.sessionId)throw new ConflictException({message:`This lesson was rescheduled. Select its replacement session ${o.resolvedSessionId}.`,reasonCode:'REPLACEMENT_REQUIRED',fields:{sessionId:'Use the current replacement session.'}});
    if(requestIdentity.getStore()?.parentStudentId && o.startsAt <= new Date()) throw new ConflictException('Parents can report absences only for upcoming classes.');
    if(o.cancelled)throw new ConflictException({message:'Cancelled lessons cannot receive a new absence request.',reasonCode:'CANCELLED_OCCURRENCE'});
    const enrollment=await this.enrollment(tx,org.id,dto.studentId,o);
    const [participation]=await tx.$queryRaw<Array<{regular:boolean}>>`SELECT is_regular_participant(${org.id}::uuid,${dto.studentId}::uuid,${o.classGroupId}::uuid,CASE WHEN ${o.resolvedSessionId}::uuid IS NOT NULL THEN (SELECT attendance_section_id FROM class_sessions WHERE id=${o.resolvedSessionId}::uuid AND organization_id=${org.id}::uuid) ELSE (SELECT attendance_section_id FROM recurring_schedules WHERE id=${o.recurringScheduleId}::uuid AND organization_id=${org.id}::uuid) END,${o.startsAt}) regular`;
    if(!participation.regular)throw new ConflictException({reasonCode:'NOT_REGULAR_PARTICIPANT',message:'An absence requires a regular seat in this specific occurrence.'});
    const recordedAt=await policyClock(tx),claimedNoticeAt=dto.claimedNoticeAt?new Date(dto.claimedNoticeAt):null;
    if(claimedNoticeAt&&claimedNoticeAt>recordedAt)throw new BadRequestException({message:'Claimed notice cannot be in the future.',fields:{claimedNoticeAt:'Use a past timestamp with an explicit timezone.'}});
    let resolution=await resolvePolicy(tx,org.id,o.classGroupId,recordedAt);
    if(!resolution.resolvedPolicy){await this.policies.current(tx,org.id,recordedAt);resolution=await resolvePolicy(tx,org.id,o.classGroupId,recordedAt);}
    const policy=resolution.resolvedPolicy;
    if(!policy)throw new ConflictException({reasonCode:'NO_EFFECTIVE_POLICY',message:'No policy is effective at the notice instant.'});
    const evaluation=evaluateAbsence(policy,o,recordedAt,claimedNoticeAt,await this.mark(tx,org.id,dto.studentId,o.resolvedSessionId),false,recordedAt);
    const {cancelled:_cancelled,...evidence}=o;void _cancelled;
    const row=await tx.absenceRequest.create({data:{organizationId:org.id,studentId:dto.studentId,enrollmentId:enrollment.id,...evidence,policyVersionId:policy.scope==='ORGANIZATION'?policy.id:null,classGroupPolicyVersionId:policy.scope==='CLASS_GROUP'?policy.id:null,recordedAt,claimedNoticeAt,noticeEvaluation:{...evaluation.snapshot,policyResolution:JSON.parse(JSON.stringify({...resolution,preview:false}))},eligibility:evaluation.eligibility,reason:dto.reason}});
    await this.event(tx,row,'RECORDED',null,dto.reason,evaluation.snapshot);return finish({request:await this.detail(tx,org.id,row.id),duplicate:false});
  });}
  get(id:string){return this.run(false,(tx,org)=>this.detail(tx,org.id,id));}
  list(query:ListAbsencesDto){return this.run(false,async(tx,org)=>{
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:org.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const from=query.fromDate??new Date(Date.parse(today)-29*86400000).toISOString().slice(0,10),to=query.toDate??new Date(Date.parse(today)+30*86400000).toISOString().slice(0,10);
    try{getCalendarDates(from,to,org.timezone,366);}catch(cause){throw new BadRequestException((cause as Error).message);}
    const [bounds]=await tx.$queryRaw<Array<{start:Date;end:Date}>>`SELECT ${from}::date::timestamp AT TIME ZONE ${org.timezone} AS start,(${to}::date+1)::timestamp AT TIME ZONE ${org.timezone} AS end`;
    const where:Prisma.AbsenceRequestWhereInput={organizationId:org.id,studentId:query.studentId,classGroupId:query.classGroupId,state:query.state,eligibility:query.eligibility,startsAt:{gte:bounds.start,lt:bounds.end}};
    const totalRecords=await tx.absenceRequest.count({where}),totalPages=Math.ceil(totalRecords/query.pageSize),page=Math.min(query.page,Math.max(1,totalPages));
    const items=await tx.absenceRequest.findMany({where,include:relations,orderBy:[{startsAt:'desc'},{id:'asc'}],skip:(page-1)*query.pageSize,take:query.pageSize});return {organization:org,range:{fromDate:from,toDate:to},items:items.map(row=>({...row,resolvedPolicy:row.classGroupPolicyVersion?policyRule(row.classGroupPolicyVersion,'CLASS_GROUP'):row.policyVersion?policyRule(row.policyVersion,'ORGANIZATION'):null})),pagination:{page,pageSize:query.pageSize,totalRecords,totalPages}};
  });}
  review(id:string,dto:ReviewAbsenceDto){return this.run(true,async(tx,org)=>{
    const old=await this.detail(tx,org.id,id);await this.studentLock(tx,org.id,old.studentId);
    if(old.state===dto.decision&&old.reviewReason===dto.reason&&old.overrideNotice===dto.overrideNotice)return old;
    if(old.state!=='RECORDED')throw new ConflictException({message:'Only recorded requests can be reviewed. This command does not match the completed review.',reasonCode:'INVALID_TRANSITION'});
    let eligibility:AbsenceRequest['eligibility']='INELIGIBLE';let evidence:Prisma.InputJsonValue={decision:dto.decision,originalNoticeEvaluation:old.noticeEvaluation,previousEligibility:old.eligibility};
    if(dto.decision==='ACKNOWLEDGED'){
      const source:RecordAbsenceDto=old.resolvedSessionId?{studentId:old.studentId,sessionId:old.resolvedSessionId,reason:old.reason}:{studentId:old.studentId,classGroupId:old.classGroupId,scheduleId:old.recurringScheduleId!,sourceOccurrenceDate:old.sourceOccurrenceDate!.toISOString().slice(0,10),expectedScheduleVersionId:old.scheduleVersionId!,expectedTimezoneVersionId:old.timezoneVersionId!,expectedInstructorAssignmentId:old.instructorAssignmentId!,reason:old.reason};
      const o=await this.occurrences.resolve(tx,org.id,source);const period=await this.enrollment(tx,org.id,old.studentId,o);
      if(o.cancelled||period.id!==old.enrollmentId||o.startsAt.getTime()!==old.startsAt.getTime()||o.endsAt.getTime()!==old.endsAt.getTime())throw new ConflictException({message:'The occurrence or enrollment changed. The original evidence is preserved and requires review.',reasonCode:'STALE_OCCURRENCE'});
      const appliedPolicy=await recordedPolicy(tx,old);
      if(!appliedPolicy)throw new ConflictException({reasonCode:'RECORDED_POLICY_MISSING',message:'The original policy requires review; it cannot be replaced by the current default.'});
      const evaluation=evaluateAbsence(appliedPolicy,o,old.recordedAt,old.claimedNoticeAt,await this.mark(tx,org.id,old.studentId,o.resolvedSessionId),dto.overrideNotice);
      eligibility=evaluation.eligibility==='PENDING_REVIEW'?'INELIGIBLE':evaluation.eligibility;evidence={...evaluation.snapshot,eligibility,resolvedSessionId:o.resolvedSessionId,reviewReason:dto.reason};
    }else if(dto.overrideNotice)throw new BadRequestException('Notice override applies only to acknowledgment.');
    const row=await tx.absenceRequest.update({where:{id,organizationId:org.id},data:{state:dto.decision,eligibility,reviewReason:dto.reason,reviewedAt:new Date(),overrideNotice:dto.overrideNotice}});
    await this.event(tx,row,dto.decision,'RECORDED',dto.reason,evidence);return this.detail(tx,org.id,id);
  });}
  withdraw(id:string,dto:WithdrawAbsenceDto){return this.run(true,async(tx,org)=>{
    const old=await this.detail(tx,org.id,id);if(old.state==='WITHDRAWN'&&old.withdrawalReason===dto.reason)return old;
    if(old.state!=='RECORDED'&&old.state!=='ACKNOWLEDGED')throw new ConflictException({message:'This request cannot be withdrawn.',reasonCode:'INVALID_TRANSITION'});
    // Same organization lock as ISSUE. Raw reads also preserve the pinned Stage 7A runtime.
    const [foundation]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT to_regclass('public.make_up_credits') IS NOT NULL AS ready`;
    if(foundation.ready){const credit=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM make_up_credits WHERE organization_id=${org.id}::uuid AND absence_request_id=${id}::uuid AND issuance_basis='ATTENDANCE_VERIFIED' LIMIT 1`;if(credit.length)throw new ConflictException({message:'An issued credit prevents withdrawal, including after expiry or revocation.',reasonCode:'CREDIT_ALREADY_ISSUED'});}
    const row=await tx.absenceRequest.update({where:{id,organizationId:org.id},data:{state:'WITHDRAWN',withdrawalReason:dto.reason,withdrawnAt:new Date()}});
    await this.event(tx,row,'WITHDRAWN',old.state,dto.reason,{previousEligibility:old.eligibility,creditIssued:false});return this.detail(tx,org.id,id);
  });}
  listPolicies(query:PolicyPageDto){return this.run(false,async(tx,org)=>{const where={organizationId:org.id};const totalRecords=await tx.organizationMakeUpPolicyVersion.count({where}),totalPages=Math.ceil(totalRecords/query.pageSize),page=Math.min(query.page,Math.max(1,totalPages));const items=await tx.organizationMakeUpPolicyVersion.findMany({where,orderBy:[{effectiveFrom:'desc'},{id:'asc'}],take:query.pageSize,skip:(page-1)*query.pageSize});return {items,pagination:{page,pageSize:query.pageSize,totalRecords,totalPages}};});}
  createPolicy(dto:CreateAbsencePolicyDto){return this.run(true,async(tx,org)=>{if(dto.creditsEnabled!==undefined||dto.creditQuantity!==undefined||dto.creditLifetimeDays!==undefined){const [foundation]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT to_regclass('public.make_up_credits') IS NOT NULL AS ready`;if(!foundation.ready)throw new ServiceUnavailableException({message:'Credit policy changes require the approved credit database foundation.',reasonCode:'CREDIT_FOUNDATION_PENDING'});}await this.policies.current(tx,org.id,new Date());return this.policies.append(tx,org.id,dto);});}
}
