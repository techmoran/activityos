import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OccurrenceResolverService } from '../class-groups/occurrence-resolver.service';
import { getIsoWeekday,isValidIanaTimezone } from '../class-sessions/session-time';
import { RecordAbsenceDto } from './dto/absence.dto';
export type AbsenceOccurrence = {
  sourceKind:'RECURRING'|'SESSION';recurringScheduleId:string|null;sourceOccurrenceDate:Date|null;rootSessionId:string|null;resolvedSessionId:string|null;
  classGroupId:string;startsAt:Date;endsAt:Date;timeZone:string;instructorId:string;scheduleVersionId:string|null;timezoneVersionId:string|null;instructorAssignmentId:string|null;cancelled:boolean;
};
@Injectable()
export class AbsenceOccurrenceService {
  constructor(private readonly resolver:OccurrenceResolverService){}
  async resolve(tx:Prisma.TransactionClient,org:string,dto:RecordAbsenceDto):Promise<AbsenceOccurrence>{
    if(dto.sessionId){
      if(dto.classGroupId||dto.scheduleId||dto.sourceOccurrenceDate||dto.expectedScheduleVersionId||dto.expectedTimezoneVersionId||dto.expectedInstructorAssignmentId)throw new BadRequestException('Choose either a saved session or a projected occurrence.');
      return this.persisted(tx,org,dto.sessionId);
    }
    if(!dto.classGroupId||!dto.scheduleId||!dto.sourceOccurrenceDate||!dto.expectedScheduleVersionId||!dto.expectedTimezoneVersionId||!dto.expectedInstructorAssignmentId)throw new BadRequestException({message:'Projected occurrences require group, schedule, date and all expected version references.',fields:{occurrence:'Refresh and select the recurring occurrence.'}});
    try{getIsoWeekday(dto.sourceOccurrenceDate);if(dto.sourceOccurrenceDate.startsWith('0000'))throw new Error();}catch{throw new BadRequestException('Use a valid source occurrence date.');}
    await this.groupLock(tx,org,dto.classGroupId);
    const saved=await tx.classSession.findFirst({where:{organizationId:org,recurringScheduleId:dto.scheduleId,classGroupId:dto.classGroupId,sourceOccurrenceDate:new Date(dto.sourceOccurrenceDate)}});
    if(saved){const result=await this.persisted(tx,org,saved.id);if(result.timezoneVersionId!==dto.expectedTimezoneVersionId||result.scheduleVersionId!==dto.expectedScheduleVersionId||result.instructorAssignmentId!==dto.expectedInstructorAssignmentId)throw new ConflictException({message:'This occurrence is now saved or changed. Open its saved session before recording absence.',reasonCode:'STALE_OCCURRENCE'});return result;}
    const unknown=await tx.classSession.findFirst({where:{organizationId:org,recurringScheduleId:dto.scheduleId,sourceOccurrenceDate:null,sessionDate:new Date(dto.sourceOccurrenceDate)}});
    if(unknown)throw new ConflictException({message:'A saved occurrence has unknown legacy identity. It requires review.',reasonCode:'UNKNOWN_LEGACY_IDENTITY'});
    const group=await tx.classGroup.findFirst({where:{id:dto.classGroupId,organizationId:org,status:'ACTIVE'}});if(!group)throw new NotFoundException('Active class group not found');
    const [result]=await this.resolver.resolveOccurrencesWithinTransaction(tx,org,[dto.classGroupId],dto.sourceOccurrenceDate,dto.sourceOccurrenceDate);
    const matches=result.resolvedOccurrences.filter((o)=>o.scheduleId===dto.scheduleId&&o.localDate===dto.sourceOccurrenceDate);
    if(matches.length!==1)throw new ConflictException({message:'This recurring date is paused, unresolved or no longer scheduled.',reasonCode:'UNRESOLVED_OCCURRENCE'});
    const o=matches[0];if(o.scheduleVersionId!==dto.expectedScheduleVersionId||o.timezoneVersionId!==dto.expectedTimezoneVersionId||o.instructorAssignmentId!==dto.expectedInstructorAssignmentId)throw new ConflictException({message:'The recurring occurrence changed. Refresh and confirm again.',reasonCode:'STALE_OCCURRENCE'});
    return {sourceKind:'RECURRING',recurringScheduleId:o.scheduleId,sourceOccurrenceDate:new Date(o.localDate),rootSessionId:null,resolvedSessionId:null,classGroupId:o.classGroupId,startsAt:new Date(o.startsAt),endsAt:new Date(o.endsAt),timeZone:o.timezone,instructorId:o.instructorId,scheduleVersionId:o.scheduleVersionId,timezoneVersionId:o.timezoneVersionId,instructorAssignmentId:o.instructorAssignmentId,cancelled:false};
  }
  private async persisted(tx:Prisma.TransactionClient,org:string,id:string):Promise<AbsenceOccurrence>{
    const read=async(sessionId:string)=>{const s=await tx.classSession.findFirst({where:{id:sessionId,organizationId:org},omit:{sourceOccurrenceDate:false}});if(!s)throw new NotFoundException('Class session not found');return s;};
    let root=await read(id);await this.groupLock(tx,org,root.classGroupId);const visited=new Set<string>();
    while(root.rescheduledFromSessionId){if(visited.has(root.id)||visited.size>=32)throw new ConflictException('Ambiguous or excessively long reschedule chain');visited.add(root.id);root=await read(root.rescheduledFromSessionId);}
    if(visited.has(root.id))throw new ConflictException('Cyclic reschedule history');
    let leaf=root;visited.clear();
    while(true){if(visited.has(leaf.id)||visited.size>=32)throw new ConflictException('Cyclic or excessively long reschedule chain');visited.add(leaf.id);const next=await tx.classSession.findFirst({where:{organizationId:org,rescheduledFromSessionId:leaf.id}});if(!next)break;leaf=await read(next.id);}
    if(root.recurringScheduleId&&!root.sourceOccurrenceDate)throw new ConflictException({message:'The recurring source date is unknown; mutable session dates cannot be used.',reasonCode:'UNKNOWN_LEGACY_IDENTITY'});
    if(!root.recurringScheduleId&&root.origin!=='MANUAL_ONE_TIME'){
      const created=await tx.classSessionHistory.findMany({where:{organizationId:org,classSessionId:root.id,changeType:'CREATED'}});
      const value=created.length===1?created[0].newValues:null;
      if(!value||typeof value!=='object'||Array.isArray(value)||!('recurringScheduleId'in value)||value.recurringScheduleId!==null)throw new ConflictException({message:'One-time provenance cannot be established from this legacy record.',reasonCode:'UNKNOWN_LEGACY_IDENTITY'});
    }
    if(!isValidIanaTimezone(leaf.timeZone))throw new ConflictException('The saved session timezone is invalid.');
    let timezoneVersionId:string|null=null;
    const created=await tx.classSessionHistory.findMany({where:{organizationId:org,classSessionId:leaf.id,changeType:'CREATED'}});
    const evidence=created.length===1?created[0].newValues:null;
    if(evidence&&typeof evidence==='object'&&!Array.isArray(evidence)&&typeof evidence.timezoneVersionId==='string'&&evidence.startsAt===leaf.startsAt.toISOString()&&evidence.endsAt===leaf.endsAt.toISOString()){
      const zone=await tx.organizationTimezoneVersion.findFirst({where:{id:evidence.timezoneVersionId,organizationId:org,timezone:leaf.timeZone,effectiveFrom:{lte:leaf.startsAt},OR:[{effectiveTo:null},{effectiveTo:{gt:leaf.startsAt}}]}});timezoneVersionId=zone?.id??null;
    }
    return {sourceKind:root.recurringScheduleId?'RECURRING':'SESSION',recurringScheduleId:root.recurringScheduleId,sourceOccurrenceDate:root.recurringScheduleId?root.sourceOccurrenceDate:null,rootSessionId:root.recurringScheduleId?null:root.id,resolvedSessionId:leaf.id,classGroupId:leaf.classGroupId,startsAt:leaf.startsAt,endsAt:leaf.endsAt,timeZone:leaf.timeZone,instructorId:leaf.instructorId,scheduleVersionId:leaf.recurringScheduleVersionId,timezoneVersionId,instructorAssignmentId:leaf.instructorAssignmentId,cancelled:leaf.status==='CANCELLED'};
  }
  private async groupLock(tx:Prisma.TransactionClient,org:string,id:string){const rows=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM class_groups WHERE id=${id}::uuid AND organization_id=${org}::uuid FOR UPDATE`;if(!rows.length)throw new NotFoundException('Class group not found');}
}
