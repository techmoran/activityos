import {provisionIssuanceRule} from '../credit-policies/automatic-issuance';
import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateAbsencePolicyDto } from './dto/absence.dto';
@Injectable()
export class AbsencePolicyService {
  async current(tx:Prisma.TransactionClient,organizationId:string,now:Date) {
    const current=await tx.organizationMakeUpPolicyVersion.findFirst({where:{organizationId,effectiveFrom:{lte:now},OR:[{effectiveTo:null},{effectiveTo:{gt:now}}]}});
    if(current)return current;
    if(await tx.organizationMakeUpPolicyVersion.count({where:{organizationId}}))throw new ConflictException({message:'No absence policy is effective at the notice timestamp.',reasonCode:'NO_EFFECTIVE_POLICY'});
    // Only called by the explicit record-absence command, never by GET/startup.
    return tx.organizationMakeUpPolicyVersion.create({data:{organizationId,version:1,effectiveFrom:now,minimumNoticeHours:24,eligibleAbsenceStatuses:['ABSENT','EXCUSED']}});
  }
  async append(tx:Prisma.TransactionClient,organizationId:string,dto:CreateAbsencePolicyDto, noticeOptions:Parameters<typeof provisionIssuanceRule>[3]={}) {
    const creditRules = { ...(dto.creditsEnabled !== undefined ? { creditsEnabled: dto.creditsEnabled } : {}), ...(dto.creditQuantity !== undefined ? { creditQuantity: dto.creditQuantity } : {}), ...(dto.creditLifetimeDays !== undefined ? { creditLifetimeDays: dto.creditLifetimeDays } : {}) };
    const sameCredits = (p: { creditsEnabled?: boolean | null; creditQuantity?: number | null; creditLifetimeDays?: number | null }) => Object.entries(creditRules).every(([key,value])=>p[key as keyof typeof p]===value);
    const start=new Date(dto.effectiveFrom);
    const same=await tx.organizationMakeUpPolicyVersion.findFirst({where:{organizationId,cancelledAt:null,effectiveFrom:start}});
    if(same){if(sameCredits(same)&&same.minimumNoticeHours===dto.minimumNoticeHours&&[...same.eligibleAbsenceStatuses].sort().join()===[...dto.eligibleAbsenceStatuses].sort().join())return same;throw new ConflictException({message:'A different policy already occupies this boundary.',reasonCode:'OVERLAPPING_POLICY'});}
    if(start.getTime()<Date.now())throw new ConflictException({message:'Policy changes must have an explicit future effective instant.',reasonCode:'INVALID_POLICY_BOUNDARY'});
    const latest=await tx.organizationMakeUpPolicyVersion.findFirst({where:{organizationId,cancelledAt:null},orderBy:{effectiveFrom:'desc'}});
    if(latest&&sameCredits(latest)&&start.getTime()===latest.effectiveFrom.getTime()&&latest.minimumNoticeHours===dto.minimumNoticeHours&&[...latest.eligibleAbsenceStatuses].sort().join()=== [...dto.eligibleAbsenceStatuses].sort().join())return latest;
    if(latest&&start<=latest.effectiveFrom)throw new ConflictException({message:'Another policy is already scheduled at or after this time. Edit that scheduled policy, or choose a time after it.',reasonCode:'OVERLAPPING_POLICY'});
    if(latest&&latest.effectiveTo===null)await tx.organizationMakeUpPolicyVersion.update({where:{id:latest.id,organizationId},data:{effectiveTo:start}});
    const created=await tx.organizationMakeUpPolicyVersion.create({data:{...creditRules,organizationId,version:((await tx.organizationMakeUpPolicyVersion.aggregate({where:{organizationId},_max:{version:true}}))._max.version??0)+1,effectiveFrom:start,minimumNoticeHours:dto.minimumNoticeHours,eligibleAbsenceStatuses:dto.eligibleAbsenceStatuses}});
    await provisionIssuanceRule(tx,organizationId,created,noticeOptions);return created;
  }
}
