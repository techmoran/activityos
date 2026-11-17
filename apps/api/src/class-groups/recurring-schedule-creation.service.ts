import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { CreateRecurringScheduleDto } from './dto/recurring-schedule.dto';
import { normalizeRecurrenceRule } from './recurrence-rule';
import { SchedulingSafetyService, schedulingTransaction, shiftDate } from './scheduling-safety.service';
import { getCalendarDates, getIsoWeekday, getTodayInTimezone } from '../class-sessions/session-time';

export type RecurringCreationRequest = CreateRecurringScheduleDto & { classGroupId: string; startDate: string; endDate: string; timeZone: string; idempotencyKey: string };
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function canonicalRecurringRequest(dto: RecurringCreationRequest) {
  if(!uuid.test(dto.classGroupId)||!uuid.test(dto.idempotencyKey)) throw new BadRequestException({reasonCode:'INVALID_COMMAND_KEY',message:'Use valid UUID class group and idempotency key values.'});
  const allowed=new Set(['classGroupId','startDate','endDate','timeZone','idempotencyKey','dayOfWeek','weekdays','intervalWeeks','intervalMonths','frequency','pattern','dayOfMonth','ordinal','weekday','ambiguousTimeResolution','startTime','endTime']);
  if(Object.keys(dto).some(key=>!allowed.has(key))) throw new BadRequestException({reasonCode:'UNSUPPORTED_SCHEDULING_FIELD',message:'Unsupported recurring scheduling field.'});
  let dates:string[];
  try { dates=getCalendarDates(dto.startDate,dto.endDate,dto.timeZone,56); } catch { throw new BadRequestException({reasonCode:'INVALID_SCHEDULING_RANGE',message:'Use valid organization-local dates and IANA timezone within 56 inclusive dates.'}); }
  if(!dates.length) throw new BadRequestException('Choose a finite scheduling range.');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(dto.startTime)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(dto.endTime)||dto.endTime<=dto.startTime) throw new BadRequestException({reasonCode:'INVALID_TIME_RANGE',message:'Choose a later same-day end time.'});
  if(!['EARLIER','LATER'].includes(dto.ambiguousTimeResolution ?? '')) throw new BadRequestException({reasonCode:'DST_POLICY_REQUIRED',message:'Explicitly choose EARLIER or LATER for repeated local times.'});
  const rule=normalizeRecurrenceRule(dto,dto.dayOfWeek);
  rule.weekdays.sort((a,b)=>a-b);
  if(dto.dayOfWeek!==undefined && rule.frequency==='WEEKLY'&&!rule.weekdays.includes(dto.dayOfWeek)) throw new BadRequestException('Primary weekday must be included.');
  const request={fingerprintVersion:1,operation:'CREATE_RECURRING_SCHEDULE',classGroupId:dto.classGroupId.toLowerCase(),startDate:dto.startDate,endDate:dto.endDate,startTime:dto.startTime,endTime:dto.endTime,timeZone:dto.timeZone,instructorMode:'CLASS_GROUP_ASSIGNMENT',timezoneMode:'EFFECTIVE_ORGANIZATION_VERSION',frequency:rule.frequency,pattern:rule.pattern,interval:rule.interval,weekdayMask:rule.weekdayMask,dayOfMonth:rule.dayOfMonth,ordinal:rule.ordinal,weekday:rule.weekday,ambiguousTimeResolution:dto.ambiguousTimeResolution};
  // This fixed field-order schema is fingerprint version1, independent of input JSON property order.
  const fingerprint=createHash('sha256').update(JSON.stringify(request),'utf8').digest('hex');
  return {request,fingerprint,rule};
}

/** Internal-only isolated foundation. No HTTP route or production authentication substitute is registered. */
@Injectable()
export class RecurringScheduleCreationService {
  constructor(private readonly prisma: PrismaService,private readonly organization: DemoOrganizationService,private readonly safety: SchedulingSafetyService) {}
  async create(dto: RecurringCreationRequest) {
    const expected=process.env.SCHEDULING_TEST_DATABASE;
    if(process.env.NODE_ENV==='production'||process.env.SCHEDULING_SAFETY_ENABLED!=='true'||!expected?.startsWith('activityos_8b2c1_')) throw new ServiceUnavailableException({reasonCode:'RECURRING_CREATION_NOT_ACTIVATED',message:'Recurring creation is not activated.'});
    const normalized=canonicalRecurringRequest(dto);
    const organizationId=await this.organization.getId();
    // Defense in depth before a mutation-capable transaction; never rely on inherited URL alone.
    const identity=await this.prisma.$queryRaw<Array<{name:string}>>`SELECT current_database() AS name`;
    if(identity[0]?.name!==expected) throw new ServiceUnavailableException('Isolated scheduling database required.');
    return schedulingTransaction<Prisma.JsonValue>(this.prisma,this.safety,organizationId,[dto.startDate],async tx=>{
      if(await tx.recurringSchedule.count({where:{organizationId,archivedAt:null,versions:{none:{}}}})) throw new ConflictException({reasonCode:'SCHEDULING_CONFIGURATION_UNRESOLVED',message:'Review recurring schedules without version history before creating another series.'});
      const group=await tx.classGroup.findFirst({where:{id:dto.classGroupId,organizationId,status:'ACTIVE'},select:{id:true}});
      if(!group) throw new BadRequestException({reasonCode:'CLASS_GROUP_UNAVAILABLE',message:'Choose an active class group in this organization.'});
      const org=await tx.organization.findUniqueOrThrow({where:{id:organizationId},select:{timezone:true}});
      if(org.timezone!==dto.timeZone) throw new ConflictException({reasonCode:'STALE_TIMEZONE_CONTEXT',message:'Refresh the organization timezone before scheduling.'});
      if(dto.startDate<getTodayInTimezone(org.timezone)) throw new BadRequestException('Recurring creation cannot be backdated.');
      const versions=await tx.organizationTimezoneVersion.findMany({where:{organizationId,effectiveTo:null},select:{id:true,timezone:true}});
      if(versions.length!==1||versions[0].timezone!==dto.timeZone) throw new ConflictException({reasonCode:'TIMEZONE_VERSION_UNRESOLVED',message:'Resolve timezone history before scheduling.'});
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}),hashtext(${'class-group:'+dto.classGroupId})) IS NULL`;
      await tx.$queryRaw`SELECT id FROM class_groups WHERE id=${dto.classGroupId}::uuid AND organization_id=${organizationId}::uuid FOR UPDATE`;
      const assignments=await tx.classGroupInstructorAssignment.findMany({where:{organizationId,classGroupId:dto.classGroupId,effectiveFrom:{lte:new Date(dto.endDate)},OR:[{effectiveTo:null},{effectiveTo:{gt:new Date(dto.startDate)}}]},select:{instructorId:true}});
      for(const instructorId of [...new Set(assignments.map(a=>a.instructorId))].sort()) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}),hashtext(${'instructor:'+instructorId})) IS NULL`;
        await tx.$queryRaw`SELECT id FROM instructors WHERE id=${instructorId}::uuid AND organization_id=${organizationId}::uuid FOR UPDATE`;
      }
      const dayOfWeek=normalized.rule.weekdays[0]??normalized.rule.weekday??getIsoWeekday(dto.startDate);
      const schedule=await tx.recurringSchedule.create({data:{organizationId,classGroupId:dto.classGroupId,dayOfWeek,startTime:dto.startTime,endTime:dto.endTime}});
      const rule=normalized.rule;
      const version=await tx.recurringScheduleVersion.create({data:{organizationId,classGroupId:dto.classGroupId,scheduleId:schedule.id,timezoneVersionId:versions[0].id,effectiveFrom:new Date(dto.startDate),effectiveTo:new Date(shiftDate(dto.endDate,1)),anchorLocalDate:new Date(dto.startDate),anchorProvenance:'PROVIDER_CONFIRMED',provenance:'PROVIDER_CREATED',frequency:rule.frequency,pattern:rule.pattern,interval:rule.interval,weekdayMask:rule.weekdayMask,dayOfMonth:rule.dayOfMonth,ordinal:rule.ordinal,weekday:rule.weekday,startTime:dto.startTime,endTime:dto.endTime,ambiguousTimeResolution:dto.ambiguousTimeResolution!}});
      const result={data:{scheduleId:schedule.id,initialVersionId:version.id,classGroupId:dto.classGroupId,startDate:dto.startDate,endDate:dto.endDate,timeZone:dto.timeZone,checkedWindowDays:56,sessionRecordsCreated:0}};
      await tx.recurringScheduleCreationCommand.create({data:{organizationId,classGroupId:dto.classGroupId,scheduleId:schedule.id,initialVersionId:version.id,idempotencyKey:dto.idempotencyKey.toLowerCase(),requestFingerprint:normalized.fingerprint,normalizedRequest:normalized.request as Prisma.InputJsonValue,resultPayload:result}});
      return result;
    }, {}, async tx=>{
      const previous=await tx.recurringScheduleCreationCommand.findUnique({where:{organizationId_operationType_idempotencyKey:{organizationId,operationType:'CREATE_RECURRING_SCHEDULE',idempotencyKey:dto.idempotencyKey.toLowerCase()}}});
      if(previous){
        if(previous.requestFingerprint!==normalized.fingerprint) throw new ConflictException({reasonCode:'IDEMPOTENCY_KEY_REUSED',message:'This key already belongs to a different scheduling request.'});
        return previous.resultPayload;
      }
      return undefined;
    });
  }
}
