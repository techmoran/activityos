import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { Prisma } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { GroupPolicyService } from '../src/credit-policies/group-policy.service';

describe('Hierarchical policies (isolated PostgreSQL 17 only)',()=>{
 let app:INestApplication,p:PrismaService;
 const prior={slug:process.env.DEMO_ORGANIZATION_SLUG,flag:process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED,admin:process.env.MAKE_UP_BOOKING_ADMIN_ENABLED};
 beforeAll(async()=>{
  const db=process.env.GROUP_POLICY_TEST_DATABASE;
  if(!db?.startsWith('activityos_7d1b_clone_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('Verified new isolated clone required');
  process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED='true';process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
  const m=await Test.createTestingModule({imports:[AppModule]}).compile();app=m.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();p=app.get(PrismaService);
  const [identity]=await p.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;if(identity.db!==db||identity.version!=='17.11')throw Error('Unexpected database');
 });
 afterAll(async()=>{await app?.close();for(const [key,value]of Object.entries({DEMO_ORGANIZATION_SLUG:prior.slug,GROUP_CREDIT_POLICY_WRITES_ENABLED:prior.flag,MAKE_UP_BOOKING_ADMIN_ENABLED:prior.admin})){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 async function fixture(){
  const org=await p.organization.create({data:{name:'Synthetic Policy Academy',slug:'7d1b-'+randomUUID()}});process.env.DEMO_ORGANIZATION_SLUG=org.slug;
  const instructor=await p.instructor.create({data:{organizationId:org.id,firstName:'Test',lastName:'Teacher'}});
  const group=await p.classGroup.create({data:{organizationId:org.id,instructorId:instructor.id,name:'Synthetic Policy Class'}});
  const policy=await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:1,effectiveFrom:new Date('2019-01-01'),creditsEnabled:false}});
  return {org,group,instructor,policy};
 }
 const endpoint=(id:string)=>`/api/v1/class-groups/${id}/credit-policy`;
 const payload=(extra={})=>({effectiveFrom:'2035-01-01T00:00:00Z',minimumNoticeHours:12,creditsEnabled:true,creditQuantity:1,creditLifetimeDays:30,eligibleAbsenceStatuses:['ABSENT','EXCUSED'],reason:'Synthetic override',expectedLatestVersionId:null,idempotencyKey:randomUUID(),...extra});
 const post=(id:string,b:object)=>request(app.getHttpServer()).post(endpoint(id)+'-versions').send(b);
 const preview=(id:string,asOf:string)=>request(app.getHttpServer()).get(endpoint(id)).query({asOf});
 async function seedOverride(f:Awaited<ReturnType<typeof fixture>>,extra={}){return p.classGroupMakeUpPolicyVersion.create({data:{organizationId:f.org.id,classGroupId:f.group.id,version:1,mode:'OVERRIDE',effectiveFrom:new Date('2019-01-01'),minimumNoticeHours:12,creditsEnabled:true,creditQuantity:1,creditLifetimeDays:30,eligibleAbsenceStatuses:['ABSENT','EXCUSED'],commandKey:randomUUID(),commandFingerprint:'a'.repeat(64),...extra}});}
 async function source(f:Awaited<ReturnType<typeof fixture>>,status:'ABSENT'|'PRESENT'='ABSENT'){
  const student=await p.student.create({data:{organizationId:f.org.id,firstName:'Test',lastName:'Pupil'}});
  const enrollment=await p.enrollment.create({data:{organizationId:f.org.id,studentId:student.id,classGroupId:f.group.id,enrolledAt:new Date('2019-01-01')}});
  const session=await p.classSession.create({data:{organizationId:f.org.id,classGroupId:f.group.id,instructorId:f.instructor.id,origin:'MANUAL_ONE_TIME',sessionDate:new Date('2020-01-02'),startTime:'10:00',endTime:'11:00',timeZone:'UTC',startsAt:new Date('2020-01-02T10:00Z'),endsAt:new Date('2020-01-02T11:00Z')}});
  const sheet=await p.attendanceSheet.create({data:{organizationId:f.org.id,classSessionId:session.id,classGroupId:f.group.id,status:'SUBMITTED',submittedAt:new Date(),rosterSnapshottedAt:new Date()}});
  const mark=await p.attendanceRecord.create({data:{organizationId:f.org.id,attendanceSheetId:sheet.id,classSessionId:session.id,classGroupId:f.group.id,studentId:student.id,enrollmentId:enrollment.id,status}});return {student,enrollment,session,sheet,mark};
 }
 async function absence(f:Awaited<ReturnType<typeof fixture>>,s:Awaited<ReturnType<typeof source>>,policyId:string|null,groupId:string|null){return p.absenceRequest.create({data:{organizationId:f.org.id,studentId:s.student.id,enrollmentId:s.enrollment.id,classGroupId:f.group.id,sourceKind:'SESSION',rootSessionId:s.session.id,resolvedSessionId:s.session.id,startsAt:s.session.startsAt,endsAt:s.session.endsAt,timeZone:'UTC',instructorId:f.instructor.id,policyVersionId:policyId,classGroupPolicyVersionId:groupId,recordedAt:new Date('2020-01-01'),noticeEvaluation:{},state:'ACKNOWLEDGED',eligibility:'ELIGIBLE',reason:'Synthetic',reviewReason:'Reviewed',reviewedAt:new Date()}});}
 it('inherits by default and propagates organization changes only to inheriting groups',async()=>{
  const f=await fixture();expect((await preview(f.group.id,'2034-01-01T00:00Z').expect(200)).body.data).toMatchObject({source:'ORGANIZATION',resolvedPolicy:{id:f.policy.id,creditsEnabled:false}});
  const v=(await request(app.getHttpServer()).post('/api/v1/organization/credit-policy-versions').send({effectiveFrom:'2035-01-01T00:00:00Z',creditsEnabled:true}).expect(201)).body.data;
  expect((await preview(f.group.id,'2035-01-01T00:00Z').expect(200)).body.data.resolvedPolicy.id).toBe(v.id);
 });
 it('creates full future override, preserves prior rules, and returns to inheritance at the boundary',async()=>{
  const f=await fixture(),body=payload();const v=(await post(f.group.id,body).expect(201)).body.data.version;
  expect((await preview(f.group.id,'2034-12-31T23:59:59.999Z')).body.data.source).toBe('ORGANIZATION');expect((await preview(f.group.id,body.effectiveFrom)).body.data).toMatchObject({source:'CLASS_GROUP',resolvedPolicy:{id:v.id}});
  const old=await p.classGroupMakeUpPolicyVersion.findUniqueOrThrow({where:{id:v.id}});
  const next=(await request(app.getHttpServer()).post(endpoint(f.group.id)+'-inheritance').send({effectiveFrom:'2036-01-01T00:00:00Z',reason:'Return to default',expectedLatestVersionId:v.id,idempotencyKey:randomUUID()}).expect(201)).body.data.version;
  expect((await preview(f.group.id,'2036-01-01T00:00:00Z')).body.data).toMatchObject({source:'ORGANIZATION',groupSelectionVersionId:next.id});
  const closed=await p.classGroupMakeUpPolicyVersion.findUniqueOrThrow({where:{id:v.id}});expect({...closed,effectiveTo:null}).toEqual(old);expect(closed.effectiveTo).toEqual(new Date(next.effectiveFrom));
  await request(app.getHttpServer()).post('/api/v1/organization/credit-policy-versions').send({effectiveFrom:'2035-05-01T00:00:00Z',creditsEnabled:true}).expect(201);
  expect((await preview(f.group.id,'2035-06-01T00:00Z')).body.data.resolvedPolicy.id).toBe(v.id);
 });
 it('replays identical keys, rejects changed payload and stale/concurrent transitions',async()=>{
  const f=await fixture(),b=payload();const replies=await Promise.all([post(f.group.id,b),post(f.group.id,b)]);expect(replies.map(x=>x.status)).toEqual([201,201]);expect(new Set(replies.map(x=>x.body.data.version.id)).size).toBe(1);
  await post(f.group.id,{...b,minimumNoticeHours:5}).expect(409);
  const expected=replies[0].body.data.version.id;
  const racing=await Promise.all([post(f.group.id,payload({effectiveFrom:'2036-01-01T00:00:00Z',expectedLatestVersionId:expected})),post(f.group.id,payload({effectiveFrom:'2037-01-01T00:00:00Z',expectedLatestVersionId:expected}))]);expect(racing.map(x=>x.status).sort()).toEqual([201,409]);
 });
 it.each([{effectiveFrom:'2020-01-01T00:00:00Z'}, {effectiveFrom:'2035-01-01'}, {creditsEnabled:null},{creditQuantity:2},{minimumNoticeHours:-1},{eligibleAbsenceStatuses:['ABSENT','ABSENT']},{expectedLatestVersionId:undefined}])('rejects invalid transition %j',async change=>{const f=await fixture();expect([400,409]).toContain((await post(f.group.id,payload(change))).status);});
 it('enforces tenant ownership on reads, writes and session previews',async()=>{const a=await fixture(),s=await source(a);await fixture();await preview(a.group.id,'2035-01-01T00:00Z').expect(404);await post(a.group.id,payload()).expect(404);await request(app.getHttpServer()).get(`/api/v1/class-sessions/${s.session.id}/credit-policy`).expect(404);});
 it('keeps GETs read-only and returns session previews with no session policy binding',async()=>{const f=await fixture(),s=await source(f);const before=await p.classGroupMakeUpPolicyVersion.count();await preview(f.group.id,'2035-01-01T00:00Z').expect(200);await request(app.getHttpServer()).get(endpoint(f.group.id)+'-versions').expect(200);expect((await request(app.getHttpServer()).get(`/api/v1/class-sessions/${s.session.id}/credit-policy`).expect(200)).body.data.preview).toBe(true);await request(app.getHttpServer()).get('/api/v1/organization/credit-policy').expect(200);expect(await p.classGroupMakeUpPolicyVersion.count()).toBe(before);expect(await p.classSession.findUnique({where:{id:s.session.id}})).toEqual(s.session);});
 it('protects overlap, scope, complete rules, immutability and append-only events in PostgreSQL',async()=>{
  const a=await fixture(),v=await seedOverride(a);const b=await fixture();
  await expect(seedOverride(a,{version:2})).rejects.toThrow();await expect(seedOverride(b,{classGroupId:a.group.id})).rejects.toThrow();
  await expect(seedOverride(b,{creditsEnabled:null})).rejects.toThrow();await expect(p.classGroupMakeUpPolicyVersion.update({where:{id:v.id},data:{minimumNoticeHours:1}})).rejects.toThrow();
  await expect(p.classGroupMakeUpPolicyVersion.delete({where:{id:v.id}})).rejects.toThrow();
  process.env.DEMO_ORGANIZATION_SLUG=a.org.slug;const event=(await post(a.group.id,payload({expectedLatestVersionId:v.id})).expect(201)).body.data.version;
  await expect(p.classGroupMakeUpPolicyEvent.updateMany({where:{policyVersionId:event.id},data:{reason:'rewrite'}})).rejects.toThrow();
 });
 it('rolls back predecessor closure when event insertion fails',async()=>{
  const f=await fixture(),v=await seedOverride(f);const before=await p.classGroupMakeUpPolicyVersion.findUnique({where:{id:v.id}});
  const proxied=new Proxy(p,{get(target,key){if(key==='$transaction')return (work:(tx:Prisma.TransactionClient)=>Promise<unknown>,options:object)=>target.$transaction(tx=>work(new Proxy(tx,{get(t,k){if(k==='classGroupMakeUpPolicyEvent')return {create:()=>{throw Error('Induced event failure');}};return Reflect.get(t,k);}})),options);return Reflect.get(target,key);}});
  await expect(new GroupPolicyService(proxied).append(f.group.id,payload({expectedLatestVersionId:v.id}),'OVERRIDE')).rejects.toThrow('Induced event failure');expect(await p.classGroupMakeUpPolicyVersion.findUnique({where:{id:v.id}})).toEqual(before);expect(await p.classGroupMakeUpPolicyVersion.count({where:{classGroupId:f.group.id}})).toBe(1);
 });
 it('records a new absence using server notice time and preserves it through review and later defaults',async()=>{
  const f=await fixture(),v=await seedOverride(f),s=await source(f);
  const created=(await request(app.getHttpServer()).post('/api/v1/absence-requests').send({studentId:s.student.id,sessionId:s.session.id,reason:'New notice'}).expect(201)).body.data.request;
  expect(created).toMatchObject({policyVersionId:null,classGroupPolicyVersionId:v.id,resolvedPolicy:{scope:'CLASS_GROUP',id:v.id}});expect(new Date(created.recordedAt).getFullYear()).toBeGreaterThan(2020);
  await request(app.getHttpServer()).post(`/api/v1/absence-requests/${created.id}/review`).send({decision:'ACKNOWLEDGED',reason:'Late notice reviewed',overrideNotice:true}).expect(201);
  await request(app.getHttpServer()).post('/api/v1/organization/credit-policy-versions').send({effectiveFrom:'2035-01-01T00:00:00Z',creditsEnabled:true}).expect(201);
  const detail=(await request(app.getHttpServer()).get(`/api/v1/absence-requests/${created.id}`).expect(200)).body.data;expect(detail.noticeEvaluation).toEqual(created.noticeEvaluation);expect(detail.classGroupPolicyVersionId).toBe(v.id);
 });
 it('issues using frozen override even when organization credits are disabled, and rejects reference bypasses',async()=>{
  const f=await fixture(),v=await seedOverride(f),s=await source(f),a=await absence(f,s,null,v.id);
  const result=(await request(app.getHttpServer()).post(`/api/v1/absence-requests/${a.id}/credit`).send({idempotencyKey:randomUUID()}).expect(201)).body.data;
  expect(result.credit).toMatchObject({policyVersionId:null,classGroupPolicyVersionId:v.id});expect(result.credit.issuanceEvidence.policyScope).toBe('CLASS_GROUP');
  const detail=(await request(app.getHttpServer()).get(`/api/v1/make-up-credits/${result.credit.id}`).expect(200)).body.data;expect(detail.absenceRequest.id).toBe(a.id);expect(detail.resolvedPolicy.id).toBe(v.id);
  await expect(p.classGroupMakeUpPolicyVersion.update({where:{id:v.id},data:{effectiveTo:new Date('2019-12-31')}})).rejects.toThrow();
  const g=await fixture(),disabled=await seedOverride(g,{creditsEnabled:false}),s2=await source(g),a2=await absence(g,s2,null,disabled.id);
  const credit={organizationId:g.org.id,studentId:s2.student.id,absenceRequestId:a2.id,enrollmentId:s2.enrollment.id,classGroupId:g.group.id,qualifyingAttendanceRecordId:s2.mark.id,qualifyingSessionId:s2.session.id,issuanceEvidence:{}};
  await expect(p.makeUpCredit.create({data:{...credit,policyVersionId:null,classGroupPolicyVersionId:disabled.id}})).rejects.toThrow();
  await expect(p.makeUpCredit.create({data:{...credit,policyVersionId:g.policy.id,classGroupPolicyVersionId:null}})).rejects.toThrow();
  await expect(absence(g,s2,g.policy.id,disabled.id)).rejects.toThrow();
 });
 it('does not bypass qualifying attendance when an override enables credits',async()=>{
  const f=await fixture(),v=await seedOverride(f),s=await source(f,'PRESENT'),a=await absence(f,s,null,v.id);
  await request(app.getHttpServer()).post(`/api/v1/absence-requests/${a.id}/credit`).send({idempotencyKey:randomUUID()}).expect(409);
  await expect(p.makeUpCredit.create({data:{organizationId:f.org.id,studentId:s.student.id,absenceRequestId:a.id,enrollmentId:s.enrollment.id,classGroupId:f.group.id,qualifyingAttendanceRecordId:s.mark.id,qualifyingSessionId:s.session.id,policyVersionId:null,classGroupPolicyVersionId:v.id,issuanceEvidence:{}}})).rejects.toThrow();
  expect(await p.makeUpCredit.count({where:{absenceRequestId:a.id}})).toBe(0);
 });
 it('treats equivalent offset instants identically at a timezone/DST boundary',async()=>{
  const f=await fixture();await post(f.group.id,payload({effectiveFrom:'2035-11-04T01:30:00-07:00'})).expect(201);
  const a=(await preview(f.group.id,'2035-11-04T08:30:00Z').expect(200)).body.data;
  const b=(await preview(f.group.id,'2035-11-04T01:30:00-07:00').expect(200)).body.data;
  expect(a).toEqual(b);expect(a.source).toBe('CLASS_GROUP');
  expect((await preview(f.group.id,'2035-11-04T08:29:59.999Z').expect(200)).body.data.source).toBe('ORGANIZATION');
 });
 it('retains historical organization associations when defaults and group policies change',async()=>{
  const f=await fixture(),s=await source(f),a=await absence(f,s,f.policy.id,null);const before=await p.absenceRequest.findUnique({where:{id:a.id}});
  await post(f.group.id,payload()).expect(201);expect(await p.absenceRequest.findUnique({where:{id:a.id}})).toEqual(before);
  expect((await request(app.getHttpServer()).get(`/api/v1/absence-requests/${a.id}/credit-eligibility`).expect(200)).body.data.blockers.map((b:{code:string})=>b.code)).toContain('CREDITS_DISABLED');
 });
 it('rejects INHERIT references and notice dates outside an override',async()=>{const f=await fixture(),s=await source(f),v=await seedOverride(f,{effectiveFrom:new Date('2030-01-01')});await expect(absence(f,s,null,v.id)).rejects.toThrow();const g=await fixture(),s2=await source(g),inherit=await seedOverride(g,{mode:'INHERIT',minimumNoticeHours:null,creditsEnabled:null,creditQuantity:null,creditLifetimeDays:null,eligibleAbsenceStatuses:[]});await expect(absence(g,s2,null,inherit.id)).rejects.toThrow();});
 it('defaults override writes off and never treats the local guard as production auth',async()=>{const f=await fixture();process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED='false';await post(f.group.id,payload()).expect(503);process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED='true';const env=process.env.NODE_ENV;try{process.env.NODE_ENV='production';await post(f.group.id,payload()).expect(403);}finally{process.env.NODE_ENV=env;}});
 it('creates the first future organization policy without an implicit active default and appends while none is effective',async()=>{
  const org=await p.organization.create({data:{name:'Synthetic Future Only',slug:'future-only-'+randomUUID()}});process.env.DEMO_ORGANIZATION_SLUG=org.slug;
  const endpoint='/api/v1/organization/credit-policy-versions';
  const first=(await request(app.getHttpServer()).post(endpoint).send({effectiveFrom:'2035-01-01T00:00:00Z',minimumNoticeHours:36,creditsEnabled:true}).expect(201)).body.data;
  expect(await p.organizationMakeUpPolicyVersion.count({where:{organizationId:org.id}})).toBe(1);
  expect((await request(app.getHttpServer()).get('/api/v1/organization/credit-policy').expect(200)).body.data.current).toBeNull();
  const second=(await request(app.getHttpServer()).post(endpoint).send({effectiveFrom:'2036-01-01T00:00:00Z',minimumNoticeHours:48,creditsEnabled:false}).expect(201)).body.data;
  const items=(await request(app.getHttpServer()).get(endpoint).expect(200)).body.data.items;
  expect(items).toEqual(expect.arrayContaining([expect.objectContaining({id:first.id,minimumNoticeHours:36,creditsEnabled:true,effectiveTo:second.effectiveFrom}),expect.objectContaining({id:second.id,minimumNoticeHours:48,creditsEnabled:false})]));
  expect(await p.organizationMakeUpPolicyVersion.count({where:{organizationId:org.id}})).toBe(2);
 });

 const managed=(f:Awaited<ReturnType<typeof fixture>>,extra={})=>({idempotencyKey:randomUUID(),scope:'ORGANIZATION',targets:[],expectedOrganizationVersionId:f.policy.id,effectiveFrom:'2035-01-01T00:00:00Z',minimumNoticeHours:24,creditsEnabled:true,creditQuantity:1,creditLifetimeDays:30,eligibleAbsenceStatuses:['ABSENT','EXCUSED'],noticeEnabled:true,advanceAllowed:true,sameInstructor:false,levelMode:'NONE',cancellationNoticeHours:24,reason:'Synthetic unified policy',operatorName:'Synthetic Admin',approvalReference:'POLICY-MANAGEMENT-TEST',...extra});
 const unified=(body:object)=>request(app.getHttpServer()).post('/api/v1/policy-management').send(body);
 it('creates organization policy and notice rules atomically, independently reads command and rejects changed replay',async()=>{const f=await fixture(),dto=managed(f);const first=(await unified(dto).expect(201)).body.data;expect(first.policies).toHaveLength(1);expect(first.policies[0]).toMatchObject({creditsEnabled:true,minimumNoticeHours:24,rule:{enabled:true,advance_allowed:true}});const read=(await request(app.getHttpServer()).get('/api/v1/policy-management/commands/'+dto.idempotencyKey).expect(200)).body.data;expect(read).toEqual(first);expect((await unified(dto).expect(201)).body.data).toEqual(first);await unified({...dto,minimumNoticeHours:30}).expect(409);expect(await p.organizationMakeUpPolicyVersion.count({where:{organizationId:f.org.id}})).toBe(2);});
 it('supports a single selected-group override and keeps unselected groups on organization default',async()=>{const f=await fixture(),other=await p.classGroup.create({data:{organizationId:f.org.id,instructorId:f.instructor.id,name:'Unselected'}});const created=(await unified(managed(f,{scope:'GROUPS',targets:[{classGroupId:f.group.id,expectedLatestVersionId:null}]})).expect(201)).body.data;expect((await preview(f.group.id,'2035-01-02T00:00Z').expect(200)).body.data.resolvedPolicy.id).toBe(created.policies[0].id);expect((await preview(other.id,'2035-01-02T00:00Z').expect(200)).body.data.resolvedPolicy.id).toBe(f.policy.id);});
 it('applies one atomic command to multiple groups without a shared mutable policy identity',async()=>{const f=await fixture(),other=await p.classGroup.create({data:{organizationId:f.org.id,instructorId:f.instructor.id,name:'Second Selected'}});const dto=managed(f,{scope:'GROUPS',targets:[f.group.id,other.id].map(classGroupId=>({classGroupId,expectedLatestVersionId:null}))});const result=(await unified(dto).expect(201)).body.data;expect(result.policies).toHaveLength(2);expect(new Set(result.policies.map((x:{id:string})=>x.id)).size).toBe(2);expect((await unified(dto).expect(201)).body.data).toEqual(result);expect(await p.classGroupMakeUpPolicyVersion.count({where:{organizationId:f.org.id}})).toBe(2);});
 it('rolls back earlier groups, predecessor edits and audit evidence when the last group conflicts',async()=>{const f=await fixture(),other=await p.classGroup.create({data:{organizationId:f.org.id,instructorId:f.instructor.id,name:'Rollback Selected'}}),sorted=[f.group,other].sort((a,b)=>a.id.localeCompare(b.id));const conflict=await seedOverride({...f,group:sorted[1]},{effectiveFrom:new Date('2035-01-01')});const dto=managed(f,{scope:'GROUPS',targets:sorted.map(g=>({classGroupId:g.id,expectedLatestVersionId:g.id===conflict.classGroupId?conflict.id:null}))});await unified(dto).expect(409);expect(await p.classGroupMakeUpPolicyVersion.count({where:{organizationId:f.org.id}})).toBe(1);expect((await p.classGroupMakeUpPolicyVersion.findUniqueOrThrow({where:{id:conflict.id}})).effectiveTo).toBeNull();expect(await p.$queryRaw<Array<{count:bigint}>>`SELECT count(*) FROM admin_configuration_events WHERE command_key=${dto.idempotencyKey}::uuid`).toEqual([{count:0n}]);});
 it('rejects missing/duplicate/cross-organization selections and preserves fixed validity',async()=>{const f=await fixture();await unified(managed(f,{scope:'GROUPS'})).expect(400);await unified(managed(f,{scope:'GROUPS',targets:[1,2].map(()=>({classGroupId:f.group.id,expectedLatestVersionId:null}))})).expect(400);await unified(managed(f,{scope:'GROUPS',targets:[{classGroupId:randomUUID(),expectedLatestVersionId:null}]})).expect(400);await unified(managed(f,{creditLifetimeDays:90})).expect(400);expect(await p.organizationMakeUpPolicyVersion.count({where:{organizationId:f.org.id}})).toBe(1);});
 it('reports scheduled and historical policy state without mutating any history on reads',async()=>{const f=await fixture();const created=(await unified(managed(f)).expect(201)).body.data;const before=await p.organizationMakeUpPolicyVersion.findMany({where:{organizationId:f.org.id},orderBy:{version:'asc'}});for(let i=0;i<2;i++){const result=(await request(app.getHttpServer()).get('/api/v1/policy-management?view=history').expect(200)).body.data;expect(result.items).toEqual(expect.arrayContaining([expect.objectContaining({id:created.policies[0].id,status:'SCHEDULED'})]));}expect(await p.organizationMakeUpPolicyVersion.findMany({where:{organizationId:f.org.id},orderBy:{version:'asc'}})).toEqual(before);});
 it('honors feature gates, keeps disabled defaults creatable and denies production administration',async()=>{const f=await fixture();process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='false';process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED='false';await unified(managed(f)).expect(503);await unified(managed(f,{scope:'GROUPS',targets:[{classGroupId:f.group.id,expectedLatestVersionId:null}],noticeEnabled:false})).expect(503);const created=(await unified(managed(f,{creditsEnabled:false,noticeEnabled:false})).expect(201)).body.data;expect(created.policies[0].rule.enabled).toBe(false);const env=process.env.NODE_ENV;try{process.env.NODE_ENV='production';await unified(managed(f)).expect(403)}finally{process.env.NODE_ENV=env;process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';process.env.GROUP_CREDIT_POLICY_WRITES_ENABLED='true';}});

 it.each([false,true])('serializes concurrent unified commands without duplicate policies (same key=%s)',async sameKey=>{const f=await fixture(),first=managed(f,{scope:'GROUPS',targets:[{classGroupId:f.group.id,expectedLatestVersionId:null}]}),second=sameKey?first:{...first,idempotencyKey:randomUUID()};const results=await Promise.all([unified(first),unified(second)]);expect(results.map(x=>x.status).sort()).toEqual(sameKey?[201,201]:[201,409]);expect(await p.classGroupMakeUpPolicyVersion.count({where:{organizationId:f.org.id}})).toBe(1);if(sameKey)expect(results[0].body.data).toEqual(results[1].body.data);});

 it('hydrates selected IDs and latest policy evidence in one read-only tenant-scoped lookup',async()=>{const f=await fixture(),v=await seedOverride(f),foreign=await fixture();process.env.DEMO_ORGANIZATION_SLUG=f.org.slug;const result=(await request(app.getHttpServer()).get('/api/v1/policy-management/groups/lookup').query({id:f.group.id,status:'ALL'}).expect(200)).body;expect(result.data).toEqual([expect.objectContaining({id:f.group.id,expectedLatestVersionId:v.id})]);expect((await request(app.getHttpServer()).get('/api/v1/policy-management/groups/lookup').query({id:foreign.group.id}).expect(200)).body.data).toEqual([]);expect(await p.classGroupMakeUpPolicyVersion.count({where:{organizationId:f.org.id}})).toBe(1);});
 it('bounds and paginates real group lookup results without fetching all groups into the form',async()=>{const f=await fixture();await p.classGroup.createMany({data:Array.from({length:35},(_,i)=>({organizationId:f.org.id,instructorId:f.instructor.id,name:'Synthetic Page '+String(i).padStart(2,'0')}))});const first=(await request(app.getHttpServer()).get('/api/v1/policy-management/groups/lookup?page=1&pageSize=25').expect(200)).body,second=(await request(app.getHttpServer()).get('/api/v1/policy-management/groups/lookup?page=2&pageSize=25').expect(200)).body;expect(first.data).toHaveLength(25);expect(second.data).toHaveLength(11);expect(new Set([...first.data,...second.data].map((g:{id:string})=>g.id)).size).toBe(36);expect(first.pagination.totalRecords).toBe(36);});

});
