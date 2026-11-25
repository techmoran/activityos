import { Prisma } from '@prisma/client';

type Policy = { id:string; creditsEnabled:boolean|null; minimumNoticeHours:number|null; classGroupId?:string; mode?:string };
type Options = { advanceAllowed?:boolean; sameInstructor?:boolean; levelMode?:string; cancellationNoticeHours?:number };
/** Internal rules are a projection of the versioned policy, never a second enable switch.
 * Creation time stays real: provisioning cannot qualify an earlier absence retroactively.
 */
export async function provisionIssuanceRule(tx:Prisma.TransactionClient, org:string, policy:Policy, options:Options={}) {
 if(policy.mode==='INHERIT'||policy.creditsEnabled===null)return;
 const group=policy.classGroupId??null;
 await tx.$executeRaw`INSERT INTO make_up_policy_rules(organization_id,policy_version_id,class_group_policy_version_id,class_group_id,minimum_notice_hours,enabled,advance_allowed,same_instructor,level_mode,cancellation_notice_hours)
 VALUES(${org}::uuid,${group?null:policy.id}::uuid,${group?policy.id:null}::uuid,${group}::uuid,${policy.minimumNoticeHours},${policy.creditsEnabled},${options.advanceAllowed??true},${options.sameInstructor??false},${options.levelMode??'NONE'},${options.cancellationNoticeHours??24}) ON CONFLICT DO NOTHING`;
}
