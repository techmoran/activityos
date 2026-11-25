import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OccurrenceResolverService } from './occurrence-resolver.service';
import { getTodayInTimezone } from '../class-sessions/session-time';
import { lockOrganizationRow } from '../common/organization-row-lock';

type Issue = { key: string; conflictType: string; occurrenceDate: string; occurrenceKeys: string[]; classGroupId: string; instructorId?: string; startsAt?: string; endsAt?: string; message: string };
type Interval = { key: string; classGroupId: string; instructorId: string; startsAt: string; endsAt: string; date: string };
type Options = { passThroughRaces?: boolean; maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel };
export const safetyEnabled = () => process.env.SCHEDULING_SAFETY_ENABLED === 'true';
export const shiftDate = (date: string, days: number) => { const value = new Date(date + 'T00:00:00Z'); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };

/** Union the original 56-day coverage, then chunk it without dropping a date. */
export function schedulingCheckWindows(dates: string[]): string[] {
  const ranges: Array<{from:string;to:string}> = [];
  for(const date of [...new Set(dates)].sort()) {
    const value=new Date(date+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(value.getTime())||value.toISOString().slice(0,10)!==date) throw new BadRequestException({reasonCode:'INVALID_SCHEDULING_RANGE',message:'A scheduling check date is invalid.'});
    const end=shiftDate(date,55),last=ranges.at(-1);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new BadRequestException({reasonCode:'INVALID_SCHEDULING_RANGE',message:'The check horizon exceeds supported calendar dates.'});
    if(last && date<=shiftDate(last.to,1)) last.to=end>last.to?end:last.to;
    else ranges.push({from:date,to:end});
  }
  const windows:string[]=[];
  for(const range of ranges) for(let cursor=range.from;cursor<=range.to;cursor=shiftDate(cursor,56)) {
    windows.push(cursor);
    if(windows.length>32) throw new ConflictException({reasonCode:'SCHEDULING_CHECK_LIMIT',message:'This scheduling change exceeds 32 bounded check windows.'});
    if(shiftDate(cursor,55)>=range.to) break;
  }
  return windows;
}

/** Application-writer protocol, not a database-wide exclusion or unlimited future guarantee. */
@Injectable()
export class SchedulingSafetyService {
  constructor(private readonly resolver: OccurrenceResolverService) {}
  async planningAnchors(tx: Prisma.TransactionClient, organizationId: string, requested: string[]): Promise<string[]> {
    const org=await tx.organization.findUniqueOrThrow({where:{id:organizationId},select:{timezone:true}});
    const today=getTodayInTimezone(org.timezone), boundary=new Date(today);
    const [versions,assignments,pauses,sessions]=await Promise.all([
      tx.recurringScheduleVersion.findMany({where:{organizationId,OR:[{effectiveFrom:{gte:boundary}},{effectiveTo:{gte:boundary}}]},select:{effectiveFrom:true,effectiveTo:true},take:129}),
      tx.classGroupInstructorAssignment.findMany({where:{organizationId,OR:[{effectiveFrom:{gte:boundary}},{effectiveTo:{gte:boundary}}]},select:{effectiveFrom:true,effectiveTo:true},take:129}),
      tx.recurringSchedulePause.findMany({where:{organizationId,cancelledAt:null,OR:[{startsOn:{gte:boundary}},{endsBefore:{gte:boundary}}]},select:{startsOn:true,endsBefore:true},take:129}),
      tx.$queryRaw<Array<{sessionDate:Date}>>`SELECT DISTINCT session_date AS "sessionDate" FROM class_sessions WHERE organization_id=${organizationId}::uuid AND status='SCHEDULED' ORDER BY session_date LIMIT 129`
    ]);
    if([versions,assignments,pauses,sessions].some(rows=>rows.length>128)) throw new ConflictException({reasonCode:'SCHEDULING_CHECK_LIMIT',message:'This scheduling change exceeds the bounded boundary inventory.'});
    const dates=[today,...requested,...sessions.map(row=>row.sessionDate.toISOString().slice(0,10)),...[...versions,...assignments,...pauses,...sessions].flatMap(row=>Object.values(row).filter((x):x is Date=>x instanceof Date).map(x=>x.toISOString().slice(0,10)).filter(date=>date>=today))];
    return schedulingCheckWindows(dates);
  }
  async capture(tx: Prisma.TransactionClient, organizationId: string, anchors: string[]): Promise<Map<string, Issue>> {
    const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
    const today = getTodayInTimezone(organization.timezone);
    const starts = [...new Set([today, ...anchors.filter(Boolean)])].sort();
    const issues = new Map<string, Issue>();
    for (const from of starts) {
      const to = shiftDate(from, 55);
      const groups = await tx.classGroup.findMany({ where: { organizationId, status: 'ACTIVE' }, select: { id: true }, orderBy: { id: 'asc' }, take: 257 });
      if (groups.length > 256) throw new ConflictException({ reasonCode: 'SCHEDULING_CHECK_LIMIT', message: 'This bounded scheduling check supports at most 256 active groups. No change was saved.' });
      const all = await this.resolver.resolveOccurrencesWithinTransaction(tx, organizationId, groups.map(g => g.id), from, to);
      const lo = new Date(shiftDate(from, -2) + 'T00:00:00Z'), hi = new Date(shiftDate(to, 3) + 'T00:00:00Z');
      const saved = await tx.classSession.findMany({ where: { organizationId, OR: [ { sourceOccurrenceDate: { gte: new Date(from), lte: new Date(to) } }, { sessionDate: { gte: new Date(from), lte: new Date(to) } }, { startsAt: { lt: hi }, endsAt: { gt: lo } } ] }, select: { id: true, classGroupId: true, instructorId: true, recurringScheduleId: true, sourceOccurrenceDate: true, sessionDate: true, startsAt: true, endsAt: true, status: true }, take: 10001 });
      if (saved.length > 10000) throw new ConflictException({ reasonCode: 'SCHEDULING_CHECK_LIMIT', message: 'The scheduling check exceeds its saved-session bound. No change was saved.' });
      const key = (schedule: string, date: string) => 'r:' + schedule + ':' + date;
      const shadows = new Set(saved.filter(s => s.recurringScheduleId).map(s => key(s.recurringScheduleId!, (s.sourceOccurrenceDate ?? s.sessionDate).toISOString().slice(0,10))));
      const intervals: Interval[] = saved.filter(s => s.status === 'SCHEDULED').map(s => ({ key: s.recurringScheduleId ? key(s.recurringScheduleId, (s.sourceOccurrenceDate ?? s.sessionDate).toISOString().slice(0,10)) : 's:' + s.id, classGroupId: s.classGroupId, instructorId: s.instructorId, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), date: s.sessionDate.toISOString().slice(0,10) }));
      const orphaned=await tx.recurringSchedule.findMany({where:{organizationId,archivedAt:null,versions:{none:{}},classGroup:{status:'ACTIVE'}},select:{id:true,classGroupId:true},take:257});
      if(orphaned.length>256) throw new ConflictException({reasonCode:'SCHEDULING_CHECK_LIMIT',message:'Too many unversioned schedules to validate safely.'});
      const uncertain: Array<{ key: string; date?: string; group: string }> = orphaned.map(row=>({key:'unversioned:'+row.id,group:row.classGroupId}));
      for (const result of all) {
        for(const diagnostic of result.diagnostics) if(['INVALID_RECURRENCE_CONFIGURATION','INVALID_PAUSE_CONFIGURATION'].includes(diagnostic.reasonCode)) uncertain.push({key:JSON.stringify([diagnostic.scheduleId,diagnostic.reasonCode]),group:result.classGroupId});
        for (const occurrence of [...result.resolvedOccurrences, ...result.unresolvedOccurrences]) {
          const identity = key(occurrence.scheduleId, occurrence.localDate);
          if (shadows.has(identity)) continue;
          const reasons = 'reasonCodes' in occurrence ? occurrence.reasonCodes.filter(r => r !== 'OVERLAPPING_OCCURRENCES' && r !== 'DST_GAP') : [];
          if (reasons.length) {
            uncertain.push({key:identity+':'+reasons.sort().join(','),date:occurrence.localDate,group:occurrence.classGroupId});
            const issueKey = JSON.stringify([identity, ...reasons.sort()]);
            issues.set(issueKey, { key: issueKey, conflictType: 'UNRESOLVED_OCCURRENCE', occurrenceDate: occurrence.localDate, occurrenceKeys: [identity], classGroupId: occurrence.classGroupId, message: 'Resolve this recurrence configuration before changing the timetable.' });
          } else if (occurrence.startsAt && occurrence.endsAt && occurrence.instructorId) intervals.push({ key: identity, classGroupId: occurrence.classGroupId, instructorId: occurrence.instructorId, startsAt: occurrence.startsAt, endsAt: occurrence.endsAt, date: occurrence.localDate });
        }
      }
      for(const missing of uncertain) for(const interval of intervals) {
        if(missing.date && (interval.date<shiftDate(missing.date,-2)||interval.date>shiftDate(missing.date,2))) continue;
        const issueKey=JSON.stringify(['UNRESOLVED_CONTEXT',missing.key,interval.key,interval.startsAt,interval.endsAt,interval.instructorId]);
        issues.set(issueKey,{key:issueKey,conflictType:'UNRESOLVED_OCCURRENCE',occurrenceDate:interval.date,occurrenceKeys:[missing.key,interval.key],classGroupId:missing.group,message:'A nearby recurring occurrence cannot be resolved. Resolve its configuration before adding or moving classes.'});
      }
      intervals.sort((a,b) => a.startsAt.localeCompare(b.startsAt) || a.key.localeCompare(b.key));
      for (let i=0;i<intervals.length;i++) for (let j=i+1;j<intervals.length && intervals[j].startsAt<intervals[i].endsAt;j++) {
        const a=intervals[i],b=intervals[j]; if(a.key===b.key || !(a.startsAt<b.endsAt && b.startsAt<a.endsAt)) continue;
        const types = [ ...(a.classGroupId===b.classGroupId ? ['CLASS_GROUP'] : []), ...(a.instructorId===b.instructorId ? ['INSTRUCTOR'] : []) ];
        for (const type of types) {
          const keys=[a.key,b.key].sort(); const issueKey=JSON.stringify([type,...[a,b].map(x=>[x.key,x.startsAt,x.endsAt,x.instructorId]).sort((x,y)=>x[0].localeCompare(y[0]))]);
          issues.set(issueKey,{key:issueKey,conflictType:type,occurrenceDate:a.date,occurrenceKeys:keys,classGroupId:a.classGroupId,instructorId:type==='INSTRUCTOR'?a.instructorId:undefined,startsAt:a.startsAt,endsAt:a.endsAt,message:type==='CLASS_GROUP'?'This class group has overlapping classes.':'This instructor has overlapping classes.'});
        }
      }
    }
    const conflicts=await tx.$queryRaw<Array<{a:string;b:string;student:string;date:Date;groupId:string}>>`
      SELECT DISTINCT a.id a,b.id b,pa.student_id student,a.session_date date,a.class_group_id "groupId"
      FROM class_sessions a JOIN class_sessions b ON a.organization_id=b.organization_id AND a.id<b.id AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at
      CROSS JOIN LATERAL (SELECT student_id FROM section_regular_participants(a.organization_id,a.id) UNION SELECT student_id FROM make_up_bookings m WHERE m.organization_id=a.organization_id AND m.status='CONFIRMED' AND make_up_current_session(m.occurrence_root_session_id,m.organization_id,m.destination_class_group_id)=a.id) pa
      CROSS JOIN LATERAL (SELECT student_id FROM section_regular_participants(b.organization_id,b.id) UNION SELECT student_id FROM make_up_bookings m WHERE m.organization_id=b.organization_id AND m.status='CONFIRMED' AND make_up_current_session(m.occurrence_root_session_id,m.organization_id,m.destination_class_group_id)=b.id) pb
      WHERE a.organization_id=${organizationId}::uuid AND a.status='SCHEDULED' AND b.status='SCHEDULED' AND pa.student_id=pb.student_id AND (a.starts_at>clock_timestamp() OR b.starts_at>clock_timestamp()) LIMIT 1001`;
    if(conflicts.length>1000)throw new ConflictException('Too many student scheduling conflicts to validate safely.');
    for(const c of conflicts){const key=JSON.stringify(['STUDENT',c.a,c.b,c.student]);issues.set(key,{key,conflictType:'STUDENT',occurrenceDate:c.date.toISOString().slice(0,10),occurrenceKeys:['s:'+c.a,'s:'+c.b],classGroupId:c.groupId,message:'A student already has an overlapping regular class or confirmed make-up booking.'})}
    return issues;
  }
}

/** All authoritative reads occur after the cross-worker organization lock, in the writer transaction. */
export async function schedulingTransaction<T>(prisma: PrismaService, safety: SchedulingSafetyService | undefined, organizationId: string, anchors: string[], body: (tx: Prisma.TransactionClient) => Promise<T>, options: Options = {}, replay?: (tx: Prisma.TransactionClient) => Promise<T | undefined>): Promise<T> {
  const { passThroughRaces, ...transactionOptions } = options;
  if (!safety || !safetyEnabled()) return prisma.$transaction(body, transactionOptions);
  try {
    return await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '3000ms'");
      await lockOrganizationRow(tx, organizationId);
      if(replay) { const result=await replay(tx); if(result!==undefined) return result; }
      const windows=await safety.planningAnchors(tx,organizationId,anchors);
      const before=await safety.capture(tx,organizationId,windows);
      const result=await body(tx);
      const after=await safety.capture(tx,organizationId,windows);
      const added=[...after.values()].filter(issue=>!before.has(issue.key)).sort((a,b)=>a.key.localeCompare(b.key));
      if(added.length) throw new ConflictException({reasonCode:'SCHEDULING_CONFLICT',message:'The change introduces a scheduling conflict. No changes were saved.',checkedWindowDays:56,conflicts:added.slice(0,100).map(({key: _key,...issue})=>issue)});
      return result;
    },{...transactionOptions,isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,maxWait:5000,timeout:15000});
  } catch(error) {
    if(passThroughRaces && error instanceof Prisma.PrismaClientKnownRequestError && ['P2002','P2034'].includes(error.code)) throw error;
    if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') throw new ConflictException({reasonCode:'SCHEDULING_DUPLICATE',message:'This recurrence conflicts with an existing series identity. No change was saved.'});
    if(error instanceof Prisma.PrismaClientKnownRequestError && (['P2034','P2028'].includes(error.code) || ['55P03','40P01','40001'].includes(String(error.meta?.code)))) throw new ConflictException({reasonCode:'SCHEDULING_BUSY',message:'Another scheduling change is in progress. Retry the same command key.'});
    throw error;
  }
}
