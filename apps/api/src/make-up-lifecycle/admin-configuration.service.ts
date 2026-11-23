import {Injectable,BadRequestException,ConflictException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {DemoOrganizationService} from '../common/demo-organization.service';
import {recordApproval} from '../common/admin-approval';
import {CompatibilityDto,AdminHistoryQuery} from './admin-configuration.dto';
@Injectable()
export class AdminConfigurationService {
 constructor(private readonly p:PrismaService,private readonly organization:DemoOrganizationService){}
 private async run<T>(write:boolean,work:(tx:Prisma.TransactionClient,org:string)=>Promise<T>){
  const org=await this.organization.getId();
  try{return await this.p.$transaction(async tx=>{if(!write)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');else await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org}::uuid FOR UPDATE`;return work(tx,org);},{timeout:15000});}
  catch(e){if((e as {code?:string}).code?.startsWith('P'))throw new ConflictException('Configuration conflicts with existing rules or history. Refresh and review before retrying.');throw e;}
 }
 list(q:AdminHistoryQuery){return this.run(false,async(tx,org)=>{
  const rows=await tx.$queryRaw<Array<unknown>>`SELECT c.*,s.name AS "sourceName",d.name AS "destinationName" FROM class_group_make_up_compatibilities c JOIN class_groups s ON s.id=c.source_class_group_id JOIN class_groups d ON d.id=c.destination_class_group_id WHERE c.organization_id=${org}::uuid AND (${q.classGroupId??null}::uuid IS NULL OR c.source_class_group_id=${q.classGroupId??null}::uuid) ORDER BY s.name,d.name,c.id LIMIT ${q.pageSize} OFFSET ${(q.page-1)*q.pageSize}`;
  return rows;
 });}
 save(dto:CompatibilityDto){return this.run(true,async(tx,org)=>{
  const ids=[...new Set([dto.sourceClassGroupId,dto.destinationClassGroupId])];if(await tx.classGroup.count({where:{organizationId:org,id:{in:ids}}})!==ids.length)throw new BadRequestException('Select Class Groups in this organization.');
  const existing=await tx.classGroupMakeUpCompatibility.findUnique({where:{organizationId_sourceClassGroupId_destinationClassGroupId:{organizationId:org,sourceClassGroupId:dto.sourceClassGroupId,destinationClassGroupId:dto.destinationClassGroupId}}});
  // Existing booking/history protection remains authoritative for enable/disable.
  const row=existing?.enabled===dto.enabled?existing:existing?await tx.classGroupMakeUpCompatibility.update({where:{id:existing.id},data:{enabled:dto.enabled}}):await tx.classGroupMakeUpCompatibility.create({data:{organizationId:org,sourceClassGroupId:dto.sourceClassGroupId,destinationClassGroupId:dto.destinationClassGroupId,enabled:dto.enabled}});
  await recordApproval(tx,org,'MAKE_UP_COMPATIBILITY',row.id,dto,dto.idempotencyKey,{sourceClassGroupId:dto.sourceClassGroupId,destinationClassGroupId:dto.destinationClassGroupId,enabled:dto.enabled},true);return row;
 });}
 history(q:AdminHistoryQuery){return this.run(false,(tx,org)=>tx.$queryRaw<Array<unknown>>`SELECT id,operation,target_id,operator_name,approval_reference,evidence,occurred_at FROM admin_configuration_events WHERE organization_id=${org}::uuid AND (${q.classGroupId??null}::uuid IS NULL OR evidence->>'classGroupId'=${q.classGroupId??null} OR evidence->>'sourceClassGroupId'=${q.classGroupId??null} OR evidence->>'destinationClassGroupId'=${q.classGroupId??null}) ORDER BY occurred_at DESC,id DESC LIMIT ${q.pageSize} OFFSET ${(q.page-1)*q.pageSize}`);}
}
