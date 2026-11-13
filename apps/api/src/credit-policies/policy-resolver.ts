import { ConflictException } from '@nestjs/common';
import { AttendanceStatus, ClassGroupMakeUpPolicyVersion, OrganizationMakeUpPolicyVersion, Prisma } from '@prisma/client';
export type PolicyRule = Pick<OrganizationMakeUpPolicyVersion,'id'|'version'|'effectiveFrom'|'effectiveTo'|'minimumNoticeHours'|'eligibleAbsenceStatuses'|'creditsEnabled'|'creditQuantity'|'creditLifetimeDays'> & {scope:'ORGANIZATION'|'CLASS_GROUP'};
export function policyRule(p:OrganizationMakeUpPolicyVersion|ClassGroupMakeUpPolicyVersion,scope:PolicyRule['scope']):PolicyRule {
  if(p.minimumNoticeHours===null)throw new ConflictException({reasonCode:'INVALID_POLICY',message:'An inheritance selector cannot be used as a policy rule.'});
  return {id:p.id,version:p.version,effectiveFrom:p.effectiveFrom,effectiveTo:p.effectiveTo,minimumNoticeHours:p.minimumNoticeHours,eligibleAbsenceStatuses:p.eligibleAbsenceStatuses as AttendanceStatus[],creditsEnabled:p.creditsEnabled,creditQuantity:p.creditQuantity,creditLifetimeDays:p.creditLifetimeDays,scope};
}
export async function policyClock(tx:Prisma.TransactionClient):Promise<Date> {
  const [clock]=await tx.$queryRaw<Array<{now:Date}>>`SELECT date_trunc('milliseconds',clock_timestamp()) AS now`;return clock.now;
}
/** One read-only resolver shared by previews and the explicit absence command. */
export async function resolvePolicy(tx:Prisma.TransactionClient,organizationId:string,classGroupId:string,at:Date){
  const range={effectiveFrom:{lte:at},OR:[{effectiveTo:null},{effectiveTo:{gt:at}}]};
  const selections=await tx.classGroupMakeUpPolicyVersion.findMany({where:{organizationId,classGroupId,...range},take:2});
  if(selections.length>1)throw new ConflictException({reasonCode:'AMBIGUOUS_POLICY',message:'Multiple group policies cover this notice instant.'});
  const selection=selections[0]??null;
  let policy:PolicyRule|null=null;
  if(selection?.mode==='OVERRIDE')policy=policyRule(selection,'CLASS_GROUP');
  else {
    const defaults=await tx.organizationMakeUpPolicyVersion.findMany({where:{organizationId,...range},take:2});
    if(defaults.length>1)throw new ConflictException({reasonCode:'AMBIGUOUS_POLICY',message:'Multiple organization policies cover this notice instant.'});
    if(defaults[0])policy=policyRule(defaults[0],'ORGANIZATION');
  }
  return {classGroupId,asOf:at,selectionBasis:'NOTICE_RECORDED_AT' as const,preview:true,source:policy?.scope??'UNCONFIGURED',selectionMode:selection?.mode??'INHERIT',groupSelectionVersionId:selection?.id??null,resolvedPolicy:policy};
}
export async function recordedPolicy(tx:Prisma.TransactionClient,a:{organizationId:string;classGroupId:string;policyVersionId:string|null;classGroupPolicyVersionId?:string|null}):Promise<PolicyRule|null>{
  if(a.classGroupPolicyVersionId){const p=await tx.classGroupMakeUpPolicyVersion.findFirst({where:{id:a.classGroupPolicyVersionId,organizationId:a.organizationId,classGroupId:a.classGroupId,mode:'OVERRIDE'}});return p?policyRule(p,'CLASS_GROUP'):null;}
  if(!a.policyVersionId)return null;
  const p=await tx.organizationMakeUpPolicyVersion.findFirst({where:{id:a.policyVersionId,organizationId:a.organizationId}});return p?policyRule(p,'ORGANIZATION'):null;
}
