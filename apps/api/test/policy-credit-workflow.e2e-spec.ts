import 'reflect-metadata';
import {randomUUID} from 'node:crypto';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Test} from '@nestjs/testing';
import request=require('supertest');
import {AppModule} from '../src/app.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {PolicyManagementService} from '../src/credit-policies/policy-management.service';
import {HttpExceptionFilter} from '../src/common/http-exception.filter';

describe('Settings-owned automatic issuance and three-student workflow',()=>{
 let app:INestApplication,p:PrismaService;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');if(!url.pathname.startsWith('/activityos_7d1b_clone_attendance')||url.port==='5432')throw Error('Disposable database required');
  process.env.NODE_ENV='test';process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
  const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();p=app.get(PrismaService);
 });
 afterAll(async()=>{await app?.close()});
 it('Credits Enabled alone provisions the rule, issues three credits, books and submits replacements with linked history',async()=>{
  const org=await p.organization.create({data:{name:'Synthetic policy workflow',slug:'policy-flow-'+randomUUID(),timezone:'America/Los_Angeles'}});process.env.DEMO_ORGANIZATION_SLUG=org.slug;
  const teacher=await p.instructor.create({data:{organizationId:org.id,firstName:'Synthetic',lastName:'Teacher'}}),group=await p.classGroup.create({data:{organizationId:org.id,instructorId:teacher.id,name:'Synthetic original',capacity:3}}),dest=await p.classGroup.create({data:{organizationId:org.id,instructorId:teacher.id,name:'Synthetic replacement',capacity:3}});
  for(let i=0;i<3;i++){const student=await p.student.create({data:{organizationId:org.id,firstName:'Synthetic',lastName:String(i)}});await p.enrollment.create({data:{organizationId:org.id,studentId:student.id,classGroupId:group.id,enrolledAt:new Date('2019-01-01')}})}
  await p.$executeRaw`INSERT INTO class_group_make_up_compatibilities(id,organization_id,source_class_group_id,destination_class_group_id)VALUES(${randomUUID()}::uuid,${org.id}::uuid,${group.id}::uuid,${dest.id}::uuid)`;
  const api=request(app.getHttpServer()),effectiveFrom=new Date(Date.now()+2000).toISOString();
  const receipt=(await api.post('/api/v1/policy-management').send({idempotencyKey:randomUUID(),scope:'ORGANIZATION',targets:[],expectedOrganizationVersionId:null,effectiveFrom,minimumNoticeHours:24,creditsEnabled:true,reason:'Synthetic policy workflow',operatorName:'Test Admin',approvalReference:'DISPOSABLE-ONLY'}).expect(201)).body.data;
  expect(receipt.policies[0].rule.enabled).toBe(true);expect(receipt.policies[0].rule.minimum_notice_hours).toBe(24);
  await new Promise(resolve=>setTimeout(resolve,2200));
  const session=async(id:string,days:number)=>{const start=new Date(Date.now()+days*86400000);start.setUTCHours(18,0,0,0);return p.classSession.create({data:{organizationId:org.id,classGroupId:id,instructorId:teacher.id,origin:'MANUAL_ONE_TIME',sessionDate:new Date(start.toISOString().slice(0,10)),startTime:'10:00',endTime:'11:00',timeZone:'America/Los_Angeles',startsAt:start,endsAt:new Date(start.getTime()+3600000)}})};
  const original=await session(group.id,7),replacement=await session(dest.id,3),path=(s:{id:string})=>'/api/v1/class-sessions/'+s.id+'/attendance',snapshot=async(s:{id:string})=>(await api.get(path(s)).expect(200)).body.data;
  await api.post(path(original)+'/initialize').expect(201);let snap=await snapshot(original);const updates=snap.records.map((r:{id:string})=>({recordId:r.id,status:'ABSENT'}));
  const body=()=>({updates,expectedRevision:snap.sheet.revision,rosterVersion:snap.rosterVersion});await api.patch(path(original)).send(body()).expect(200);snap=await snapshot(original);await api.patch(path(original)).send(body()).expect(200);snap=await snapshot(original);await api.post(path(original)+'/submit').send({expectedRevision:snap.sheet.revision,rosterVersion:snap.rosterVersion}).expect(201);
  const credits=await p.makeUpCredit.findMany({where:{organizationId:org.id}});expect(credits).toHaveLength(3);expect(await p.creditTransaction.count({where:{organizationId:org.id,transactionType:'ISSUE'}})).toBe(3);
  expect((await api.get('/api/v1/make-up-credits').expect(200)).body.pagination.totalRecords).toBe(3);
  for(const credit of credits){expect(credit.policyVersionId).toBe(receipt.policies[0].id);await api.post('/api/v1/make-up-bookings').send({idempotencyKey:randomUUID(),studentId:credit.studentId,creditId:credit.id,destinationSessionId:replacement.id}).expect(201)}
  await api.post(path(replacement)+'/initialize').expect(201);snap=await snapshot(replacement);expect(snap.records).toHaveLength(3);await api.patch(path(replacement)).send({updates:snap.records.map((r:{id:string})=>({recordId:r.id,status:'PRESENT'})),expectedRevision:snap.sheet.revision,rosterVersion:snap.rosterVersion}).expect(200);snap=await snapshot(replacement);await api.post(path(replacement)+'/submit').send({expectedRevision:snap.sheet.revision,rosterVersion:snap.rosterVersion}).expect(201);
  expect(await p.makeUpAttendanceRecord.count({where:{organizationId:org.id,status:'PRESENT',active:true}})).toBe(3);
  const history=(await api.get('/api/v1/make-up-lifecycle').expect(200)).body.data;expect(history).toHaveLength(3);for(const item of history){expect(item.original.sessionId).toBe(original.id);expect(item.bookings).toHaveLength(1);expect(item.bookings[0].destination.id).toBe(replacement.id);expect(item.bookings[0].attendance[0]).toMatchObject({status:'PRESENT',sheetStatus:'SUBMITTED'})}
 });
 it('startup provisions existing enabled policies once, without backfilling submitted absences',async()=>{
  const org=await p.organization.create({data:{name:'Synthetic activation',slug:'activation-'+randomUUID()}});process.env.DEMO_ORGANIZATION_SLUG=org.slug;
  const policy=await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:1,effectiveFrom:new Date('2026-01-01'),creditsEnabled:true}});
  const service=app.get(PolicyManagementService);await service.onApplicationBootstrap();await service.onApplicationBootstrap();
  const rules=await p.$queryRaw<Array<{enabled:boolean;created_at:Date}>>`SELECT enabled,created_at FROM make_up_policy_rules WHERE policy_version_id=${policy.id}::uuid`;expect(rules).toHaveLength(1);expect(rules[0].enabled).toBe(true);expect(rules[0].created_at.getTime()).toBeGreaterThan(Date.now()-60000);expect(await p.makeUpCredit.count({where:{organizationId:org.id}})).toBe(0);
 });
});
