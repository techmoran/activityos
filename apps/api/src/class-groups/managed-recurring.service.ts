import { forEachOrganization } from '../identity/organization-jobs';
import {recordApproval} from '../common/admin-approval';
import {BadRequestException,ConflictException,Injectable,Logger,OnModuleInit,OnModuleDestroy,ServiceUnavailableException} from '@nestjs/common';
import {Prisma,RecurringScheduleVersion} from '@prisma/client';
import {randomUUID,createHash} from 'node:crypto';
import {PrismaService} from '../prisma/prisma.service';
import {DemoOrganizationService} from '../common/demo-organization.service';
import {ClassSessionsService} from '../class-sessions/class-sessions.service';
import {OccurrenceResolverService} from './occurrence-resolver.service';
import {calculateOccurrences,RecurrenceDefinition} from './recurrence-calculator';
import {SchedulingSafetyService,schedulingTransaction,shiftDate} from './scheduling-safety.service';
import {getCalendarDates,getTodayInTimezone} from '../class-sessions/session-time';
import {ManagedRecurringDto,ChangeRecurringFutureDto,CancelRecurringFutureDto} from './dto/managed-recurring.dto';
import {createInitialTimezoneSnapshot} from '../organization/organization-timezone-snapshot';
type Tx=Prisma.TransactionClient;
const day=(d:Date)=>d.toISOString().slice(0,10);
@Injectable()
export class ManagedRecurringService implements OnModuleInit,OnModuleDestroy {
 private timer?:ReturnType<typeof setInterval>;private running=false;private readonly log=new Logger(ManagedRecurringService.name);
 constructor(private p:PrismaService,private org:DemoOrganizationService,private sessions:ClassSessionsService,private resolver:OccurrenceResolverService,private safety:SchedulingSafetyService){}
 private enabled(){return process.env.RECURRING_SCHEDULING_ENABLED==='true'&&process.env.SCHEDULING_SAFETY_ENABLED==='true'}
 private require(){if(!this.enabled())throw new ServiceUnavailableException('Recurring scheduling is not enabled in this local environment.')}
 onModuleInit(){if(this.enabled()&&process.env.NODE_ENV!=='test'){this.timer=setInterval(()=>void this.roll(),60000);this.timer.unref();void this.roll()}}
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
 private async roll() {
  if (this.running) return;
  this.running = true;
  try {
   await forEachOrganization(this.p, async organizationId => {
   let afterId: string | undefined;
   while (true) {
    const rows: Array<{id: string}> = await this.p.recurringSchedule.findMany({
     where: { organizationId, managed: true, archivedAt: null, id: { gt: afterId } },
     orderBy: { id: 'asc' },
     select: { id: true },
     take: 100
    });
    for (const {id} of rows) {
     try { await this.generate(id); }
     catch (error) { this.log.warn(`Series ${id}: ${error instanceof Error ? error.message : 'Generation blocked'}`); }
    }
    if (rows.length < 100) break;
    afterId = rows[rows.length - 1].id;
   }
   }, organizationId => this.log.warn(`Unable to generate classes for organization ${organizationId}`));
  } catch (error) {
   this.log.warn('Rolling generation could not run. Use the series Refresh upcoming classes action to retry.');
  } finally {
   this.running = false;
  }
 }
 private run<T>(org:string,dates:string[],fn:(tx:Tx)=>Promise<T>){return schedulingTransaction(this.p,this.safety,org,dates,fn,{timeout:30000})}
 private async settings(tx:Tx,org:string,dto:ManagedRecurringDto){
  const organization=await tx.organization.findUniqueOrThrow({where:{id:org}}),today=getTodayInTimezone(organization.timezone);
  if(dto.sessionDate<today)throw new BadRequestException('Recurring changes cannot be backdated.');
  getCalendarDates(dto.sessionDate,dto.sessionDate,organization.timezone,1);
  if(dto.endTime<=dto.startTime)throw new BadRequestException('End time must be later than start time.');
  if(!await tx.classGroup.findFirst({where:{id:dto.classGroupId,organizationId:org,status:'ACTIVE'}}))throw new BadRequestException('Choose an active Class Group.');
  if(!await tx.instructor.findFirst({where:{id:dto.instructorId,organizationId:org,status:'ACTIVE'}}))throw new BadRequestException('Choose an active instructor.');
  if(dto.attendanceSectionId&&!await tx.attendanceSection.findFirst({where:{id:dto.attendanceSectionId,organizationId:org,classGroupId:dto.classGroupId}}))throw new BadRequestException('Choose a section in this Class Group.');
  let effectiveTo:string|null=null;
  const rule:RecurrenceDefinition={frequency:'WEEKLY',pattern:'WEEKLY_DAYS',interval:dto.intervalWeeks,weekdayMask:dto.weekdays.reduce((m,w)=>m|1<<(w-1),0),dayOfMonth:null,ordinal:null,weekday:null,anchorLocalDate:dto.sessionDate,effectiveFrom:dto.sessionDate,effectiveTo:null,startTime:dto.startTime,endTime:dto.endTime,ambiguousTimeResolution:dto.ambiguousTimeResolution??'EARLIER'};
  if(dto.endType==='DATE'){if(!dto.endDate||dto.endDate<dto.sessionDate||dto.endDate>shiftDate(dto.sessionDate,730))throw new BadRequestException('Choose an end date within two years of the start date.');getCalendarDates(dto.endDate,dto.endDate,organization.timezone,1);effectiveTo=shiftDate(dto.endDate,1)}
  if(dto.endType==='COUNT'){
   if(!dto.occurrenceCount)throw new BadRequestException('Choose the number of occurrences.');let n=0;
   for(let d=dto.sessionDate;d<=shiftDate(dto.sessionDate,730);d=shiftDate(d,56)){for(const o of calculateOccurrences(rule,d,shiftDate(d,55),organization.timezone).occurrences){if(++n===dto.occurrenceCount){effectiveTo=shiftDate(o.date,1);break}}if(effectiveTo)break}
   if(!effectiveTo)throw new BadRequestException('The requested occurrence count exceeds the two-year scheduling limit.');
  }
  // The scheduling transaction already holds the organization row lock.
  const history = await tx.organizationTimezoneVersion.findMany({where:{organizationId:org}});
  const openVersions = history.filter(version => version.effectiveTo === null);
  if (history.length === 0) {
   openVersions.push(await createInitialTimezoneSnapshot(tx, org, organization.timezone));
  }
  if (openVersions.length !== 1 || openVersions[0].timezone !== organization.timezone) {
   throw new ConflictException('Resolve organization timezone history before scheduling.');
  }
  return{rule,effectiveTo,timezoneVersionId:openVersions[0].id,settings:{instructorId:dto.instructorId,location:dto.location?.trim()||null,capacityLimit:dto.capacityLimit??null,acceptMakeUpBookings:dto.acceptMakeUpBookings??organization.acceptMakeUpBookingsByDefault,endType:dto.endType,occurrenceCount:dto.occurrenceCount??null}};
 }
 async create(dto:ManagedRecurringDto){this.require();const org=await this.org.getId();const fingerprint=createHash('sha256').update(JSON.stringify({...dto,weekdays:[...dto.weekdays].sort()})).digest('hex');return this.run(org,[dto.sessionDate],async tx=>{
  const old=await tx.recurringScheduleCreationCommand.findFirst({where:{organizationId:org,idempotencyKey:dto.idempotencyKey}});if(old){if(old.requestFingerprint!==fingerprint)throw new ConflictException('This scheduling request changed. Close the form and retry.');return old.resultPayload}
  const s=await this.settings(tx,org,dto),r=s.rule;
  const schedule=await tx.recurringSchedule.create({data:{organizationId:org,classGroupId:dto.classGroupId,managed:true,attendanceSectionId:dto.attendanceSectionId??null,dayOfWeek:[...dto.weekdays].sort()[0],startTime:dto.startTime,endTime:dto.endTime}});
  const v=await tx.recurringScheduleVersion.create({data:{organizationId:org,classGroupId:dto.classGroupId,scheduleId:schedule.id,timezoneVersionId:s.timezoneVersionId,effectiveFrom:new Date(dto.sessionDate),effectiveTo:s.effectiveTo?new Date(s.effectiveTo):null,anchorLocalDate:new Date(dto.sessionDate),anchorProvenance:'PROVIDER_CONFIRMED',provenance:'PROVIDER_CREATED',frequency:'WEEKLY',pattern:'WEEKLY_DAYS',interval:r.interval,weekdayMask:r.weekdayMask,startTime:r.startTime,endTime:r.endTime,ambiguousTimeResolution:r.ambiguousTimeResolution,sessionSettings:s.settings}});
  const generated=await this.fill(tx,org,schedule.id,dto.sessionDate);if(!generated.first && !generated.holidayCount)throw new BadRequestException('No future classes occur in the initial 56-day window. Choose an earlier matching weekday.');
  const first = generated.first ?? {id: null, sessionDate: dto.sessionDate, classGroupId: dto.classGroupId};
  const result={data:{...first,recurringScheduleId:schedule.id,generatedCount:generated.count,holidayCount:generated.holidayCount}};
  await tx.recurringScheduleCreationCommand.create({data:{organizationId:org,classGroupId:dto.classGroupId,scheduleId:schedule.id,initialVersionId:v.id,idempotencyKey:dto.idempotencyKey,requestFingerprint:fingerprint,normalizedRequest:JSON.parse(JSON.stringify(dto)),resultPayload:JSON.parse(JSON.stringify(result))}});return result;
 })}
 async get(id:string){const org=await this.org.getId();return{data:await this.p.recurringSchedule.findFirstOrThrow({where:{id,organizationId:org,managed:true},include:{versions:{orderBy:{effectiveFrom:'desc'}}}})}}
 async generate(id:string){this.require();const org=await this.org.getId();const o=await this.p.organization.findUniqueOrThrow({where:{id:org}});const first=await this.p.recurringScheduleVersion.findFirstOrThrow({where:{scheduleId:id,organizationId:org},orderBy:{effectiveFrom:'asc'}});const today=getTodayInTimezone(o.timezone);return this.run(org,[],async tx=>({data:await this.fill(tx,org,id,day(first.effectiveFrom)>today?day(first.effectiveFrom):today)}))}
 private async fill(tx:Tx,org:string,id:string,from:string){
  const schedule=await tx.recurringSchedule.findFirstOrThrow({where:{id,organizationId:org,managed:true,archivedAt:null}});const to=shiftDate(from,55);
  const [resolved]=await this.resolver.resolveOccurrencesWithinTransaction(tx,org,[schedule.classGroupId],from,to);const unresolved=resolved.unresolvedOccurrences.filter(o=>o.scheduleId===id);
  if(unresolved.length)throw new ConflictException('Upcoming classes have unresolved instructor, time or scheduling conflicts. No classes were generated.');
  let count=0,first:any=null;
  for(const o of resolved.resolvedOccurrences.filter(o=>o.scheduleId===id)){
   if(new Date(o.startsAt)<=new Date())continue;
   const out=await this.sessions.materializeWithin(tx,org,schedule.classGroupId,id,{sourceOccurrenceDate:o.localDate,expectedScheduleVersionId:o.scheduleVersionId,expectedTimezoneVersionId:o.timezoneVersionId,expectedInstructorAssignmentId:o.instructorAssignmentId});if(out.data.created)count++;first??=out.data.session;
  }
  // Count actual regular participation and confirmed make-up seats exactly once.
  const [conflict]=await tx.$queryRaw<Array<{bad:boolean}>>`SELECT EXISTS(SELECT FROM class_sessions a JOIN class_sessions b ON b.organization_id=a.organization_id AND b.id<>a.id AND b.status='SCHEDULED' AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at CROSS JOIN LATERAL section_regular_participants(a.organization_id,a.id) ar WHERE a.organization_id=${org}::uuid AND a.recurring_schedule_id=${id}::uuid AND a.status='SCHEDULED' AND a.starts_at>clock_timestamp() AND (EXISTS(SELECT FROM section_regular_participants(b.organization_id,b.id) br WHERE br.student_id=ar.student_id) OR EXISTS(SELECT FROM make_up_bookings mb WHERE mb.organization_id=b.organization_id AND mb.student_id=ar.student_id AND mb.status='CONFIRMED' AND make_up_current_session(mb.occurrence_root_session_id,mb.organization_id,mb.destination_class_group_id)=b.id))) bad`;
  if(conflict.bad)throw new ConflictException('An enrolled student already has an overlapping class or confirmed make-up booking. No series changes were saved.');
  const [capacity]=await tx.$queryRaw<Array<{bad:boolean}>>`SELECT EXISTS(SELECT FROM class_sessions s JOIN class_groups g ON g.id=s.class_group_id WHERE s.organization_id=${org}::uuid AND s.recurring_schedule_id=${id}::uuid AND s.status='SCHEDULED' AND s.starts_at>clock_timestamp() AND make_up_occupied_seats(s.organization_id,s.class_group_id,make_up_root_session(s.id,s.organization_id,s.class_group_id),s.starts_at)>LEAST(g.capacity,COALESCE(s.capacity_limit,g.capacity))) bad`;
  if(capacity.bad)throw new ConflictException('Session capacity is below the number of enrolled and confirmed make-up participants. No changes were saved.');
  const through = new Date(to);
  if (!schedule.generatedThrough || schedule.generatedThrough < through) {
   await tx.recurringSchedule.update({where:{id},data:{generatedThrough:through}});
  }
  return{count,first,generatedThrough:to,holidayCount:resolved.holidaySuppressedOccurrences?.filter(o=>o.scheduleId===id).length ?? 0};
 }
 private async protected(tx:Tx,org:string,id:string,from:string){
  const schedule=await tx.recurringSchedule.findFirstOrThrow({where:{id,organizationId:org,managed:true,archivedAt:null}});
  const rows=await tx.classSession.findMany({where:{organizationId:org,recurringScheduleId:id,sourceOccurrenceDate:{gte:new Date(from)},status:{in:['SCHEDULED','CANCELLED']}},orderBy:{startsAt:'asc'}});
  for(const s of rows){
   if(s.status==='CANCELLED')continue;
   if(s.startsAt<=new Date())throw new ConflictException('This change includes a class that has already started. Choose a future class.');
   const [x]=await tx.$queryRaw<Array<{protected:boolean}>>`SELECT EXISTS(SELECT FROM attendance_sheets WHERE class_session_id=${s.id}::uuid) OR EXISTS(SELECT FROM absence_requests WHERE resolved_session_id=${s.id}::uuid OR root_session_id=${s.id}::uuid) OR EXISTS(SELECT FROM make_up_bookings WHERE confirmed_session_id=${s.id}::uuid OR occurrence_root_session_id=${s.id}::uuid) protected`;
   if(x.protected)throw new ConflictException('A future class has saved attendance, an absence or make-up booking history. Review it individually and resolve affected bookings before changing the series. Nothing was changed.');
  }return{schedule,rows};
 }
 async change(id:string,dto:ChangeRecurringFutureDto){this.require();const org=await this.org.getId();const from=dto.fromDate??dto.sessionDate;return this.run(org,[from,dto.sessionDate],async tx=>{
  const requestFingerprint=createHash('sha256').update(JSON.stringify({id,...dto,weekdays:[...dto.weekdays].sort()})).digest('hex');
  const [receipt]=await tx.$queryRaw<Array<{evidence:{requestFingerprint:string;result:any}}>>`SELECT evidence FROM admin_configuration_events WHERE organization_id=${org}::uuid AND command_key=${dto.idempotencyKey}::uuid`;
  if(receipt){if(receipt.evidence.requestFingerprint!==requestFingerprint)throw new ConflictException('This edit key belongs to a different request. Refresh before retrying.');return receipt.evidence.result;}
  const {schedule,rows}=await this.protected(tx,org,id,from);if(schedule.classGroupId!==dto.classGroupId||(dto.attendanceSectionId??null)!==schedule.attendanceSectionId)throw new BadRequestException('Keep this series Class Group and section. Create a separate series for a different cohort.');
  const settings=await this.settings(tx,org,dto),r=settings.rule;
  const timezone=await tx.organizationTimezoneVersion.findUniqueOrThrow({where:{id:settings.timezoneVersionId}});
  getCalendarDates(from,from,timezone.timezone,1);
  if(from<getTodayInTimezone(timezone.timezone))throw new BadRequestException('Recurring changes cannot be backdated.');
  // A successor retains old canonical occurrences and immutable version history.
  // Saved individual exceptions remain in the old series; matching successor dates are paused.
  await tx.recurringSchedulePause.create({data:{organizationId:org,classGroupId:schedule.classGroupId,scheduleId:id,startsOn:new Date(from)}});
  const successor=await tx.recurringSchedule.create({data:{organizationId:org,classGroupId:schedule.classGroupId,managed:true,attendanceSectionId:schedule.attendanceSectionId,dayOfWeek:[...dto.weekdays].sort()[0],startTime:dto.startTime,endTime:dto.endTime}});
  const v=await tx.recurringScheduleVersion.create({data:{organizationId:org,classGroupId:schedule.classGroupId,scheduleId:successor.id,timezoneVersionId:settings.timezoneVersionId,effectiveFrom:new Date(dto.sessionDate),effectiveTo:settings.effectiveTo?new Date(settings.effectiveTo):null,anchorLocalDate:new Date(dto.sessionDate),anchorProvenance:'PROVIDER_CONFIRMED',provenance:'PROVIDER_CREATED',frequency:'WEEKLY',pattern:'WEEKLY_DAYS',interval:r.interval,weekdayMask:r.weekdayMask,startTime:r.startTime,endTime:r.endTime,ambiguousTimeResolution:r.ambiguousTimeResolution,sessionSettings:{...settings.settings,supersedesSeriesId:id}}});
  for(const old of rows){
   if(old.seriesException||old.status==='CANCELLED'){await tx.recurringSchedulePause.create({data:{organizationId:org,classGroupId:schedule.classGroupId,scheduleId:successor.id,startsOn:old.sourceOccurrenceDate!,endsBefore:new Date(shiftDate(day(old.sourceOccurrenceDate!),1))}});continue;}
   await tx.classSession.update({where:{id:old.id},data:{status:'CANCELLED',cancellationReason:'Replaced by future recurring schedule change'}});
   await tx.classSessionHistory.create({data:{organizationId:org,classSessionId:old.id,changeType:'CANCELLED',previousValues:JSON.parse(JSON.stringify(old)),newValues:{status:'CANCELLED',successorSeriesId:successor.id,scope:'THIS_AND_FUTURE'}}});
  }
  const generated=await this.fill(tx,org,successor.id,dto.sessionDate);
  const result={data:{...generated,successorSeriesId:successor.id}};
  await recordApproval(tx,org,'RECURRING_FUTURE_EDIT',id,{operatorName:'Local administrator',approvalReference:'Calendar future-series edit'},dto.idempotencyKey,{requestFingerprint,result},true);return result;
 })}
 async cancel(id:string,dto:CancelRecurringFutureDto){this.require();const org=await this.org.getId();return this.run(org,[dto.fromDate],async tx=>{
  const o=await tx.organization.findUniqueOrThrow({where:{id:org}});if(dto.fromDate<getTodayInTimezone(o.timezone)||!dto.reason.trim())throw new BadRequestException('Choose a future start date and provide a cancellation reason.');
  const existing=await tx.recurringSchedulePause.findFirst({where:{organizationId:org,scheduleId:id,startsOn:new Date(dto.fromDate),endsBefore:null,cancelledAt:null}});if(existing)return{data:{cancelledCount:0,alreadyCancelled:true}};
  const {schedule,rows}=await this.protected(tx,org,id,dto.fromDate);await tx.recurringSchedulePause.create({data:{organizationId:org,classGroupId:schedule.classGroupId,scheduleId:id,startsOn:new Date(dto.fromDate)}});
  for(const old of rows.filter(s=>s.status==='SCHEDULED')){await tx.classSession.update({where:{id:old.id},data:{status:'CANCELLED',cancellationReason:dto.reason}});await tx.classSessionHistory.create({data:{organizationId:org,classSessionId:old.id,changeType:'CANCELLED',previousValues:JSON.parse(JSON.stringify(old)),newValues:{status:'CANCELLED',reason:dto.reason,scope:'THIS_AND_FUTURE'}}})}return{data:{cancelledCount:rows.length}};
 })}
}
