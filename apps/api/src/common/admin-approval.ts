import { requestIdentity } from '../identity/request-context';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { IsOptional, IsString, MinLength, MaxLength } from 'class-validator';
export class AdminApprovalDto {
 @IsOptional() @IsString() @MinLength(1) @MaxLength(100) operatorName?: string;
 @IsOptional() @IsString() @MinLength(1) @MaxLength(200) approvalReference?: string;
}
/** Record operator-supplied approval details alongside the verified account when available. */
export async function recordApproval(tx:Prisma.TransactionClient,org:string,operation:string,target:string,dto:AdminApprovalDto,key:string|undefined,evidence:object,required=false){
 if(!required&&!dto.operatorName&&!dto.approvalReference)return;
 const operator=dto.operatorName?.trim(),reference=dto.approvalReference?.trim();
 if(!operator||!reference)throw new BadRequestException('Enter recorded operator and approval reference.');
 const fingerprint=createHash('sha256').update(JSON.stringify({operation,target,operator,reference,evidence})).digest('hex');
 const command=key??randomUUID();
 const [old]=await tx.$queryRaw<Array<{fingerprint:string}>>`SELECT fingerprint FROM admin_configuration_events WHERE organization_id=${org}::uuid AND command_key=${command}::uuid`;
 if(old){if(old.fingerprint!==fingerprint)throw new ConflictException('Approval key has different semantics.');return;}
 const accountId=requestIdentity.getStore()?.accountId;
 const auditEvidence=accountId?{...evidence,authenticatedActorAccountId:accountId}:evidence;
 await tx.$executeRaw`INSERT INTO admin_configuration_events(organization_id,operation,target_id,command_key,operator_name,approval_reference,fingerprint,evidence) VALUES(${org}::uuid,${operation},${target}::uuid,${command}::uuid,${operator},${reference},${fingerprint},${JSON.stringify(auditEvidence)}::jsonb)`;
}
