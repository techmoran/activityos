import { organizationScopeWhere } from '../common/demo-organization.service';
import {provisionIssuanceRule} from './automatic-issuance';
import {recordApproval} from '../common/admin-approval';
import { resolveLocalDateTime } from '../class-sessions/session-time';
import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PolicyPageDto } from '../absences/dto/absence.dto';
import { GroupPolicyOverrideDto, GroupPolicyTransitionDto, PolicyLocalInstantDto, OrganizationPolicyViewDto } from './policy.dto';
import { policyClock, resolvePolicy } from './policy-resolver';
@Injectable()
export class GroupPolicyService {
  constructor(private readonly prisma:PrismaService){}
  private async run<T>(write:boolean,work:(tx:Prisma.TransactionClient,org:string)=>Promise<T>){
    try{return await this.prisma.$transaction(async tx=>{
      if(!write)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5s'");
      const org=await tx.organization.findUnique({where:organizationScopeWhere(),select:{id:true}});
      if(!org)throw new NotFoundException('Organization not found');
      const [schema]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT to_regclass('public.class_group_make_up_policy_versions') IS NOT NULL AS ready`;
      if(!schema.ready)throw new ServiceUnavailableException({reasonCode:'GROUP_POLICY_FOUNDATION_PENDING',message:'Group policy foundation is not deployed.'});
      if(write){
        if(process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED!=='true')throw new ServiceUnavailableException({reasonCode:'GROUP_POLICY_CUTOVER_REQUIRED',message:'Group overrides remain disabled until compatible historical readers are deployed.'});
        await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org.id}::uuid FOR UPDATE`;
      }
      return work(tx,org.id);
    },{isolationLevel:write?Prisma.TransactionIsolationLevel.ReadCommitted:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});}
    catch(e){if(e instanceof HttpException)throw e;const p=e as {code?:string;meta?:{code?:string}};if(['P2002','P2003','P2004','P2034','P2028'].includes(p.code??'')||['23P01','23514','23503','55000','55P03','40001','40P01'].includes(p.meta?.code??''))throw new ConflictException({reasonCode:'POLICY_CONCURRENT_CONFLICT',message:'Policy constraints or a concurrent change prevented this command. Refresh and retry with the same key.'});throw e;}
  }
  private async group(tx:Prisma.TransactionClient,org:string,id:string,lock=false){
    if(lock){await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${org}),hashtext(${'class-group:'+id})) IS NULL`;await tx.$queryRaw`SELECT id FROM class_groups WHERE id=${id}::uuid AND organization_id=${org}::uuid FOR UPDATE`;}
    const g=await tx.classGroup.findFirst({where:{id,organizationId:org},select:{id:true}});if(!g)throw new NotFoundException('Class group not found');return g;
  }
  effective(id:string,asOf?:string){return this.run(false,async(tx,org)=>{await this.group(tx,org,id);return resolvePolicy(tx,org,id,asOf?new Date(asOf):await policyClock(tx));});}
  session(id:string,asOf?:string){return this.run(false,async(tx,org)=>{
    const session=await tx.classSession.findFirst({where:{id,organizationId:org},select:{id:true,classGroupId:true}});if(!session)throw new NotFoundException('Session not found');
    return {...await resolvePolicy(tx,org,session.classGroupId,asOf?new Date(asOf):await policyClock(tx)),sessionId:id,explanation:'Policy for an absence recorded at the preview instant. Existing absences retain their recorded policy.'};
  });}
  localInstant(dto:PolicyLocalInstantDto){return this.run(false,async(tx,org)=>{
    const organization=await tx.organization.findUniqueOrThrow({where:{id:org},select:{timezone:true}});
    const result=resolveLocalDateTime(dto.date,dto.time,organization.timezone,dto.resolution);
    return {timeZone:organization.timezone,asOf:await policyClock(tx),...result};
  });}
  organization(query:OrganizationPolicyViewDto=new OrganizationPolicyViewDto()){return this.run(false,async(tx,org)=>{
    const now=await policyClock(tx);
    const current=await tx.organizationMakeUpPolicyVersion.findFirst({where:{organizationId:org,effectiveFrom:{lte:now},OR:[{effectiveTo:null},{effectiveTo:{gt:now}}]},include:{legacyCreditApproval:true}});
    const upcoming=await tx.organizationMakeUpPolicyVersion.findMany({where:{organizationId:org,cancelledAt:null,effectiveFrom:{gt:now}},orderBy:[{effectiveFrom:'asc'},{id:'asc'}],take:25});
    const page=async(kind:'scheduled'|'history',requested:number)=>{
      const where:Prisma.OrganizationMakeUpPolicyVersionWhereInput={organizationId:org,...(kind==='scheduled'?{cancelledAt:null,effectiveFrom:{gt:now}}:{effectiveTo:{lte:now}})};
      const totalRecords=await tx.organizationMakeUpPolicyVersion.count({where}),totalPages=Math.ceil(totalRecords/query.pageSize),page=Math.min(requested,Math.max(1,totalPages));
      const items=await tx.organizationMakeUpPolicyVersion.findMany({where,include:{legacyCreditApproval:true},orderBy:[{effectiveFrom:kind==='scheduled'?'asc':'desc'},{id:'asc'}],take:query.pageSize,skip:(page-1)*query.pageSize});
      return {items,pagination:{page,pageSize:query.pageSize,totalRecords,totalPages}};
    };
    return {asOf:now,current,upcoming,scheduled:await page('scheduled',query.scheduledPage),history:await page('history',query.historyPage)};
  });}
  history(id:string,q:PolicyPageDto){return this.run(false,async(tx,org)=>{
    await this.group(tx,org,id);const where={organizationId:org,classGroupId:id};const totalRecords=await tx.classGroupMakeUpPolicyVersion.count({where});const totalPages=Math.ceil(totalRecords/q.pageSize),page=Math.min(q.page,Math.max(1,totalPages));
    const items=await tx.classGroupMakeUpPolicyVersion.findMany({where,include:{events:true},orderBy:[{effectiveFrom:'desc'},{id:'asc'}],skip:(page-1)*q.pageSize,take:q.pageSize});return {items,pagination:{page,pageSize:q.pageSize,totalRecords,totalPages}};
  });}
  append(id:string,dto:GroupPolicyTransitionDto,mode:'OVERRIDE'|'INHERIT'){
    return this.run(true,(tx,org)=>this.appendWithin(tx,org,id,dto,mode));
  }
  async appendWithin(tx:Prisma.TransactionClient,org:string,id:string,dto:GroupPolicyTransitionDto,mode:'OVERRIDE'|'INHERIT',noticeOptions:Parameters<typeof provisionIssuanceRule>[3]={}){
      await this.group(tx,org,id,true);const rules=mode==='OVERRIDE'?dto as GroupPolicyOverrideDto:null;
      const configuration={minimumNoticeHours:rules?.minimumNoticeHours??null,eligibleAbsenceStatuses:rules?[...rules.eligibleAbsenceStatuses].sort():[],creditsEnabled:rules?.creditsEnabled??null,creditQuantity:rules?.creditQuantity??null,creditLifetimeDays:rules?.creditLifetimeDays??null};
      const start=new Date(dto.effectiveFrom);const fingerprint=createHash('sha256').update(JSON.stringify({org,id,mode,effectiveFrom:start.toISOString(),reason:dto.reason,expectedLatestVersionId:dto.expectedLatestVersionId,...configuration})).digest('hex');
      const old=await tx.classGroupMakeUpPolicyVersion.findUnique({where:{organizationId_commandKey:{organizationId:org,commandKey:dto.idempotencyKey}}});
      if(old){if(old.commandFingerprint!==fingerprint)throw new ConflictException({reasonCode:'IDEMPOTENCY_KEY_REUSED',message:'This key belongs to different policy transition semantics.'});return {version:old,duplicate:true};}
      const latest=await tx.classGroupMakeUpPolicyVersion.findFirst({where:{organizationId:org,classGroupId:id,cancelledAt:null},orderBy:{effectiveFrom:'desc'}});
      if((latest?.id??null)!==dto.expectedLatestVersionId)throw new ConflictException({reasonCode:'STALE_POLICY_VERSION',message:'The latest policy version changed. Refresh before scheduling a transition.'});
      const now=await policyClock(tx);
      if(start<=now||latest&&start<=latest.effectiveFrom)throw new ConflictException({reasonCode:'INVALID_POLICY_BOUNDARY',message:'Another policy is scheduled at or after this time. Edit that scheduled policy, or choose a later time.'});
      if(latest){if(latest.effectiveTo)throw new ConflictException({reasonCode:'POLICY_HISTORY_GAP',message:'The latest policy is already closed; manual review is required.'});await tx.classGroupMakeUpPolicyVersion.update({where:{id:latest.id},data:{effectiveTo:start}});}
      const version=await tx.classGroupMakeUpPolicyVersion.create({data:{organizationId:org,classGroupId:id,version:((await tx.classGroupMakeUpPolicyVersion.aggregate({where:{organizationId:org,classGroupId:id},_max:{version:true}}))._max.version??0)+1,mode,effectiveFrom:start,...configuration,commandKey:dto.idempotencyKey,commandFingerprint:fingerprint,createdByActorId:null}});
      await provisionIssuanceRule(tx,org,version,noticeOptions);
      await tx.classGroupMakeUpPolicyEvent.create({data:{organizationId:org,classGroupId:id,policyVersionId:version.id,priorVersionId:latest?.id??null,eventType:mode,commandKey:dto.idempotencyKey,reason:dto.reason,actorId:null,occurredAt:now}});
      await recordApproval(tx,org,"GROUP_POLICY",version.id,dto,undefined,{classGroupId:id,mode,effectiveFrom:start.toISOString(),commandKey:dto.idempotencyKey});return {version,duplicate:false};

  }
}
