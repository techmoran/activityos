import 'reflect-metadata';
import { PrismaClient, Prisma, CreditTransactionType } from '@prisma/client';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { writeFileSync } from 'node:fs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { DemoOrganizationService } from '../src/common/demo-organization.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { databaseConflict } from '../src/common/database-conflict';
import { confirmMakeUpBooking, cancelMakeUpBooking } from '../src/bookings/make-up-booking.domain';

function latch() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
type Scope = { label: string; acquired?: ReturnType<typeof latch>; release?: ReturnType<typeof latch>; pid?: number; lockTimeoutMs?: number; stage?: 'GROUP' | 'SUBJECT' };
const scopes = new AsyncLocalStorage<Scope>();
describe('Stage7C.2A cross-writer and real HTTP/service regressions (isolated PostgreSQL17)', () => {
  let raw: PrismaClient, p: PrismaClient, app: INestApplication;
  const oldSlug=process.env.DEMO_ORGANIZATION_SLUG;
  const realClock='CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$';
  const httpScopes=new Map<string,Scope>();
  beforeAll(async()=>{
    const db=process.env.CREDIT_TEST_DATABASE;
    if(!db?.startsWith('activityos_stage7b1_test_stage7b2_stage7b3_c1_2a_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('Dedicated C2A database required');
    if(!Object.values(CreditTransactionType).map(String).includes('CONSUME'))throw Error('Isolated C1 client required');
    raw=new PrismaClient();const [identity]=await raw.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;
    if(identity.db!==db||identity.version!=='17.11')throw Error('Unexpected test database');
    p=new Proxy(raw,{get(target,key){if(key!=='$transaction')return Reflect.get(target,key);return async(work:(tx:Prisma.TransactionClient)=>Promise<unknown>,options:object={})=>target.$transaction(async tx=>{
      const scope=scopes.getStore();
      if(scope?.lockTimeoutMs)await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='${scope.lockTimeoutMs}ms'`);
      if(scope){await tx.$executeRawUnsafe(`SET LOCAL application_name='${scope.label}'`);const [row]=await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() pid`;scope.pid=row.pid;}
      let held=false;
      const proxy=new Proxy(tx,{get(client,method){if(method!=='$queryRaw')return Reflect.get(client,method);return async(...args:Parameters<typeof tx.$queryRaw>)=>{
        const query=Array.isArray(args[0])?args[0].join(' '):String(args[0]);
        const result=await client.$queryRaw(...args);
        if(!held&&scope?.acquired&&(scope.stage==='SUBJECT'?query.includes('lock_make_up_booking_subject'):scope.stage==='GROUP'?/FROM\s+"?class_groups"?/i.test(query)&&/FOR UPDATE/.test(query):/FROM\s+"?organizations"?/i.test(query)&&/FOR UPDATE/.test(query))){held=true;scope.acquired.resolve();await scope.release!.promise;}
        return result;
      };}});
      return work(proxy);
    },{...options,timeout:20000});}});
    const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaService).useValue(p).compile();app=module.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());
    app.use((req:{headers:Record<string,string>},_res:unknown,next:()=>void)=>{const scope=httpScopes.get(req.headers['x-test-operation']);if(scope)scopes.run(scope,next);else next();});await app.init();
  });
  afterEach(async()=>{httpScopes.clear();await raw.$executeRawUnsafe(realClock);});
  afterAll(async()=>{if(oldSlug===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=oldSlug;await app?.close();await raw?.$disconnect();});
  async function clock(at:string) {if(!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$/.test(at))throw Error('Bad clock');await p.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '${at}'::timestamptz $$`);}
  async function fixture(capacity=5) {
    await clock('2030-01-01T00:00:00Z');
    const org=await p.organization.create({data:{name:'Synthetic Booking Academy',timezone:'UTC',slug:'booking-'+randomUUID()}}),policy=await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:1,effectiveFrom:new Date('2019-01-01'),creditsEnabled:true}});
    const instructor=await p.instructor.create({data:{organizationId:org.id,firstName:'Synthetic',lastName:'Teacher'}}),source=await p.classGroup.create({data:{organizationId:org.id,instructorId:instructor.id,name:'Source'}}),dest=await p.classGroup.create({data:{organizationId:org.id,instructorId:instructor.id,name:'Destination',capacity}});
    const student=await p.student.create({data:{organizationId:org.id,firstName:'Synthetic',lastName:'Student'}}),enrollment=await p.enrollment.create({data:{organizationId:org.id,studentId:student.id,classGroupId:source.id,enrolledAt:new Date('2020-01-01')}});
    const sourceSession=await p.classSession.create({data:{organizationId:org.id,classGroupId:source.id,instructorId:instructor.id,origin:'MANUAL_ONE_TIME',sessionDate:new Date('2020-01-02'),startTime:'10:00',endTime:'11:00',timeZone:'UTC',startsAt:new Date('2020-01-02T10:00:00Z'),endsAt:new Date('2020-01-02T11:00:00Z')}});
    const sheet=await p.attendanceSheet.create({data:{organizationId:org.id,classSessionId:sourceSession.id,classGroupId:source.id,status:'SUBMITTED',submittedAt:new Date('2020-01-03'),rosterSnapshottedAt:new Date('2020-01-03')}}),mark=await p.attendanceRecord.create({data:{organizationId:org.id,attendanceSheetId:sheet.id,classSessionId:sourceSession.id,classGroupId:source.id,studentId:student.id,enrollmentId:enrollment.id,status:'ABSENT'}});
    const absence=await p.absenceRequest.create({data:{organizationId:org.id,studentId:student.id,enrollmentId:enrollment.id,classGroupId:source.id,sourceKind:'SESSION',rootSessionId:sourceSession.id,resolvedSessionId:sourceSession.id,startsAt:sourceSession.startsAt,endsAt:sourceSession.endsAt,timeZone:'UTC',instructorId:instructor.id,policyVersionId:policy.id,recordedAt:new Date('2019-12-31'),noticeEvaluation:{},state:'ACKNOWLEDGED',eligibility:'ELIGIBLE',reason:'Synthetic',reviewReason:'Synthetic',reviewedAt:new Date('2020-01-03')}});
    const credit=await p.$transaction(async tx=>{const c=await tx.makeUpCredit.create({data:{organizationId:org.id,studentId:student.id,absenceRequestId:absence.id,policyVersionId:policy.id,enrollmentId:enrollment.id,classGroupId:source.id,qualifyingAttendanceRecordId:mark.id,qualifyingSessionId:sourceSession.id,issuanceEvidence:{}}});await tx.creditTransaction.create({data:{organizationId:org.id,studentId:student.id,creditId:c.id,transactionType:'ISSUE',quantity:1,idempotencyKey:randomUUID(),commandFingerprint:'a'.repeat(64)}});return c;});
    const session=await p.classSession.create({data:{organizationId:org.id,classGroupId:dest.id,instructorId:instructor.id,origin:'MANUAL_ONE_TIME',sessionDate:new Date('2030-02-10'),startTime:'10:00',endTime:'11:00',timeZone:'UTC',startsAt:new Date('2030-02-10T10:00:00Z'),endsAt:new Date('2030-02-10T11:00:00Z')}});
    const compatibilityId=randomUUID();await p.$executeRaw`INSERT INTO class_group_make_up_compatibilities(id,organization_id,source_class_group_id,destination_class_group_id) VALUES(${compatibilityId}::uuid,${org.id}::uuid,${source.id}::uuid,${dest.id}::uuid)`;
    return {org,source,dest,student,enrollment,session,sourceSession,credit,compatibilityId};
  }
  type Fixture=Awaited<ReturnType<typeof fixture>>;
  const confirm=(f:Fixture,key=randomUUID(),sessionId=f.session.id,compatibilityId=f.compatibilityId)=>p.$transaction(tx=>confirmMakeUpBooking(tx,f.org.id,{creditId:f.credit.id,sessionId,compatibilityId,idempotencyKey:key}),{timeout:15000});
  const cancel=(f:Fixture,bid:string,kind:'STUDENT'|'PROVIDER'='STUDENT',key=randomUUID())=>p.$transaction(tx=>cancelMakeUpBooking(tx,f.org.id,{bookingId:bid,kind,reason:'Synthetic reviewed cancellation',idempotencyKey:key}),{timeout:15000});
  const ledger=(f:Fixture)=>p.creditTransaction.findMany({where:{creditId:f.credit.id},orderBy:{occurredAt:'asc'}});
  async function available(f:Fixture){const [r]=await p.$queryRaw<Array<{quantity:bigint}>>`SELECT make_up_credit_available_quantity(${f.credit.id}::uuid,${f.org.id}::uuid,credit_command_now()) quantity`;return Number(r.quantity);}
  async function extraCredit(f:Fixture,sameStudent=false) {
    const student=sameStudent?f.student:await p.student.create({data:{organizationId:f.org.id,firstName:'Another',lastName:'Student'}});
    const enrollment=sameStudent?f.enrollment:await p.enrollment.create({data:{organizationId:f.org.id,studentId:student.id,classGroupId:f.source.id,enrolledAt:new Date('2020-01-01')}});
    const sourceSession=await p.classSession.create({data:{organizationId:f.org.id,classGroupId:f.source.id,instructorId:f.session.instructorId,origin:'MANUAL_ONE_TIME',sessionDate:new Date('2020-01-03'),startTime:'10:00',endTime:'11:00',timeZone:'UTC',startsAt:new Date('2020-01-03T10:00:00Z'),endsAt:new Date('2020-01-03T11:00:00Z')}});
    const sheet=await p.attendanceSheet.create({data:{organizationId:f.org.id,classSessionId:sourceSession.id,classGroupId:f.source.id,status:'SUBMITTED',submittedAt:new Date('2020-01-04'),rosterSnapshottedAt:new Date('2020-01-04')}});
    const mark=await p.attendanceRecord.create({data:{organizationId:f.org.id,attendanceSheetId:sheet.id,classSessionId:sourceSession.id,classGroupId:f.source.id,studentId:student.id,enrollmentId:enrollment.id,status:'ABSENT'}});
    const absence=await p.absenceRequest.create({data:{organizationId:f.org.id,studentId:student.id,enrollmentId:enrollment.id,classGroupId:f.source.id,sourceKind:'SESSION',rootSessionId:sourceSession.id,resolvedSessionId:sourceSession.id,startsAt:sourceSession.startsAt,endsAt:sourceSession.endsAt,timeZone:'UTC',instructorId:sourceSession.instructorId,policyVersionId:f.credit.policyVersionId,recordedAt:new Date('2019-12-31'),noticeEvaluation:{},state:'ACKNOWLEDGED',eligibility:'ELIGIBLE',reason:'Synthetic',reviewReason:'Synthetic',reviewedAt:new Date('2020-01-04')}});
    const credit=await p.$transaction(async tx=>{const c=await tx.makeUpCredit.create({data:{organizationId:f.org.id,studentId:student.id,absenceRequestId:absence.id,policyVersionId:f.credit.policyVersionId,enrollmentId:enrollment.id,classGroupId:f.source.id,qualifyingAttendanceRecordId:mark.id,qualifyingSessionId:sourceSession.id,issuanceEvidence:{}}});await tx.creditTransaction.create({data:{organizationId:f.org.id,studentId:student.id,creditId:c.id,transactionType:'ISSUE',quantity:1,idempotencyKey:randomUUID(),commandFingerprint:'a'.repeat(64)}});return c;});
    return {...f,student,enrollment,credit,sourceSession};
  }
  const choose=(f:Fixture)=>{process.env.DEMO_ORGANIZATION_SLUG=f.org.slug;};
  const http=(method:'post'|'patch',path:string,body:object,scope?:Scope)=>{
    const call=request(app.getHttpServer())[method]('/api/v1/'+path);
    if(scope){httpScopes.set(scope.label,scope);call.set('x-test-operation',scope.label);}
    return call.send(body).then(r=>r);
  };
  const tagged=<T>(scope:Scope,work:()=>Promise<T>)=>scopes.run(scope,work);
  async function blockedBy(second:Scope,first:Scope){
    const deadline=Date.now()+5000;
    while(Date.now()<deadline){
      const [row]=await raw.$queryRaw<Array<{blocked:boolean}>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND application_name=${second.label} AND ${first.pid!}::int=ANY(pg_blocking_pids(pid))) blocked`;
      if(row.blocked)return;
      await new Promise<void>(resolve=>setImmediate(resolve));
    }
    throw Error('Expected controlled database lock wait was not observed');
  }
  async function ordered<A,B>(first:(scope:Scope)=>Promise<A>,second:(scope:Scope)=>Promise<B>,stage?:Scope['stage']){
    const a:Scope={label:'c2a_'+randomUUID(),acquired:latch(),release:latch(),stage},b:Scope={label:'c2a_'+randomUUID()};
    const one=first(a);let two:Promise<B>|undefined;
    // Observe both rejection paths immediately; no unhandled asynchronous failures.
    const oneResult=one.then(value=>({status:'fulfilled' as const,value}),reason=>({status:'rejected' as const,reason}));
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      await Promise.race([a.acquired!.promise,oneResult.then(()=>{throw Error('First writer ended before the barrier');}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Writer did not reach lock barrier')),5000);})]);
      two=second(b);const twoResult=two.then(value=>({status:'fulfilled' as const,value}),reason=>({status:'rejected' as const,reason}));
      await blockedBy(b,a);a.release!.resolve();
      const results=[await oneResult,await twoResult] as const;
      for(const result of results)if(result.status==='rejected'){
        const error=result.reason as {code?:string;meta?:{code?:string}};
        expect(['P2034','P2028']).not.toContain(error.code);
        expect(['40P01','40001','55P03','57014']).not.toContain(error.meta?.code);
        if(error.code==='P2010')expect(['23514','23505']).toContain(error.meta?.code);
      }
      return results;
    }finally{if(timer)clearTimeout(timer);a.release!.resolve();await oneResult;await two?.catch(()=>undefined);}
  }
  async function invariant(f:Fixture){
    const [r]=await raw.$queryRaw<Array<{seats:bigint;capacity:number;duplicates:bigint}>>`
      SELECT make_up_occupied_seats(${f.org.id}::uuid,${f.dest.id}::uuid,${f.session.id}::uuid,s.starts_at) seats,g.capacity,
      (SELECT count(*) FROM (SELECT credit_id FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid AND status='CONFIRMED' GROUP BY credit_id HAVING count(*)>1) d) duplicates
      FROM class_sessions s JOIN class_groups g ON g.id=s.class_group_id WHERE s.id=${f.session.id}::uuid`;
    expect(Number(r.seats)).toBeLessThanOrEqual(r.capacity);expect(Number(r.duplicates)).toBe(0);
  }
  async function regular(f:Fixture,groupId?:string){const student=await p.student.create({data:{organizationId:f.org.id,firstName:'Regular',lastName:'Participant'}});const enrollment=groupId?await p.enrollment.create({data:{organizationId:f.org.id,studentId:student.id,classGroupId:groupId,enrolledAt:new Date('2020-01-01')}}):null;return{student,enrollment};}
  it.each([true,false])('serializes enrollment creation and booking (enrollment first=%s)',async enrollmentFirst=>{
    const f=await fixture(1);choose(f);const r=await regular(f);
    const enroll=(scope:Scope)=>http('post','enrollments',{studentId:r.student.id,classGroupId:f.dest.id},scope);
    const book=(scope:Scope)=>tagged(scope,()=>confirm(f));
    if(enrollmentFirst){const [e,b]=await ordered(enroll,book);expect(e).toMatchObject({status:'fulfilled',value:{status:201}});expect(b.status).toBe('rejected');if(b.status==='rejected')expect(databaseConflict(b.reason)?.getStatus()).toBe(409);}
    else{const [b,e]=await ordered(book,enroll);expect(b.status).toBe('fulfilled');expect(e).toMatchObject({status:'fulfilled',value:{status:409,body:{error:{reasonCode:'OCCURRENCE_CAPACITY_CONFLICT'}}}});}
    await invariant(f);
  });
  it.each([true,false])('serializes transfer and booking without losing history (transfer first=%s)',async transferFirst=>{
    const f=await fixture(1);choose(f);const r=await regular(f,f.source.id),source=r.enrollment!;
    const transfer=(scope:Scope)=>http('post',`enrollments/${source.id}/transfer`,{destinationClassGroupId:f.dest.id.toUpperCase()},scope),book=(scope:Scope)=>tagged(scope,()=>confirm(f));
    const [a,b]=transferFirst?await ordered(transfer,book):await ordered(book,transfer);
    expect(a.status).toBe('fulfilled');
    const persisted=await p.enrollment.findUniqueOrThrow({where:{id:source.id}});
    if(transferFirst){expect(a).toMatchObject({value:{status:201}});expect(b.status).toBe('rejected');expect(persisted).toMatchObject({status:'INACTIVE',endReason:'TRANSFERRED'});expect(persisted.transferToEnrollmentId).not.toBeNull();}
    else{expect(b).toMatchObject({value:{status:409,body:{error:{reasonCode:'OCCURRENCE_CAPACITY_CONFLICT'}}}});expect(persisted).toMatchObject({status:'ACTIVE',endedAt:null,transferToEnrollmentId:null});expect(await p.enrollment.count({where:{studentId:r.student.id,classGroupId:f.dest.id}})).toBe(0);}
    await invariant(f);
  });
  it.each([true,false])('serializes deactivation and booking (deactivation first=%s)',async deactivationFirst=>{
    const f=await fixture(1);choose(f);const r=await regular(f,f.dest.id);
    const deactivate=(scope:Scope)=>http('patch',`enrollments/${r.enrollment!.id}`,{status:'INACTIVE'},scope),book=(scope:Scope)=>tagged(scope,()=>confirm(f));
    const results=deactivationFirst?await ordered(deactivate,book):await ordered(book,deactivate);
    expect(results[deactivationFirst?0:1]).toMatchObject({status:'fulfilled',value:{status:200}});expect(results[deactivationFirst?1:0].status).toBe(deactivationFirst?'fulfilled':'rejected');
    expect(await p.enrollment.findUniqueOrThrow({where:{id:r.enrollment!.id}})).toMatchObject({status:'INACTIVE',endReason:'DEACTIVATED'});await invariant(f);
  });
  it.each([true,false])('serializes capacity edits and booking (capacity first=%s)',async capacityFirst=>{
    const f=await fixture(2);choose(f);await regular(f,f.dest.id);
    const edit=(scope:Scope)=>http('patch',`class-groups/${f.dest.id}`,{capacity:1},scope),book=(scope:Scope)=>tagged(scope,()=>confirm(f));
    if(capacityFirst){const [a,b]=await ordered(edit,book,'GROUP');expect(a).toMatchObject({status:'fulfilled',value:{status:200}});expect(b.status).toBe('rejected');}
    else{const [a,b]=await ordered(book,edit,'SUBJECT');expect(a.status).toBe('fulfilled');expect(b).toMatchObject({value:{status:409,body:{error:{reasonCode:'OCCURRENCE_CAPACITY_CONFLICT'}}}});}
    await invariant(f);
  });
  it.each([true,false])('uses real session reschedule service under concurrency (reschedule first=%s)',async rescheduleFirst=>{
    const f=await fixture();choose(f);
    const move=(scope:Scope)=>http('post',`class-sessions/${f.session.id}/reschedule`,{sessionDate:'2030-02-11',startTime:'12:00',endTime:'13:00'},scope),book=(scope:Scope)=>tagged(scope,()=>confirm(f));
    const [a,b]=rescheduleFirst?await ordered(move,book):await ordered(book,move);
    const response=(rescheduleFirst?a:b);expect(response).toMatchObject({status:'fulfilled',value:{status:201}});
    const replacement=await p.classSession.findFirstOrThrow({where:{rescheduledFromSessionId:f.session.id}});
    expect((await p.classSession.findUniqueOrThrow({where:{id:f.session.id}})).status).toBe('CANCELLED');
    if(rescheduleFirst){expect(b.status).toBe('rejected');await confirm(f,randomUUID(),replacement.id);}
    const [booking]=await p.$queryRaw<Array<{root:string;leaf:string}>>`SELECT occurrence_root_session_id root,make_up_current_session(occurrence_root_session_id,organization_id,destination_class_group_id) leaf FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid AND status='CONFIRMED'`;
    expect(booking).toEqual({root:f.session.id,leaf:replacement.id});await invariant(f);
    expect(await p.classSessionHistory.count({where:{organizationId:f.org.id}})).toBe(2);const rejected=await http('post',`class-sessions/${replacement.id}/cancel`,{reason:'Protected replacement'});expect(rejected.status).toBe(403);expect(rejected.body.error.reasonCode).toBe('BOOKING_ADMIN_AUTHORIZATION_REQUIRED');
  });
  it('rejects cancellation through the existing API without changing session, ledger or history',async()=>{
    const f=await fixture();choose(f);await confirm(f);const before=await p.classSession.findUniqueOrThrow({where:{id:f.session.id}}),entries=await ledger(f);
    const r=await http('post',`class-sessions/${f.session.id}/cancel`,{reason:'Provider requested cancellation'});expect(r.status).toBe(403);expect(r.body.error.reasonCode).toBe('BOOKING_ADMIN_AUTHORIZATION_REQUIRED');expect(await p.classSession.findUniqueOrThrow({where:{id:f.session.id}})).toEqual(before);expect(await ledger(f)).toEqual(entries);expect(await p.classSessionHistory.count({where:{organizationId:f.org.id}})).toBe(0);
  });
  it.each([true,false])('serializes session cancellation versus booking (cancellation first=%s)',async cancellationFirst=>{
    const f=await fixture();choose(f);const cancel=(scope:Scope)=>http('post',`class-sessions/${f.session.id}/cancel`,{reason:'Controlled cancellation'},scope),book=(scope:Scope)=>tagged(scope,()=>confirm(f));if(cancellationFirst){const [a,b]=await ordered(cancel,book);expect(a).toMatchObject({value:{status:201}});expect(b.status).toBe('rejected');expect(await ledger(f)).toHaveLength(1);}else{const [a,b]=await ordered(book,cancel);expect(a.status).toBe('fulfilled');expect(b).toMatchObject({value:{status:403,body:{error:{reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED'}}}});expect(await ledger(f)).toHaveLength(2);}
  });
  it('serializes two bookings competing for the final seat',async()=>{const f=await fixture(1),g=await extraCredit(f);const [a,b]=await ordered(scope=>tagged(scope,()=>confirm(f)),scope=>tagged(scope,()=>confirm(g)));expect(a.status).toBe('fulfilled');expect(b.status).toBe('rejected');await invariant(f);expect((await ledger(f)).length+(await ledger(g)).length).toBe(3);});
  it('serializes same-credit attempts and preserves immutable retry receipts',async()=>{const f=await fixture(),key=randomUUID();const [a,b]=await ordered(scope=>tagged(scope,()=>confirm(f,key)),scope=>tagged(scope,()=>confirm(f,key)));expect(a).toMatchObject({status:'fulfilled',value:{duplicate:false}});expect(b).toMatchObject({status:'fulfilled',value:{duplicate:true}});expect(await ledger(f)).toHaveLength(2);await invariant(f);});
  it('does not serialize unrelated organizations behind one tenant lock',async()=>{
    const f=await fixture(1),g=await fixture(1),scope:Scope={label:'c2a_'+randomUUID(),acquired:latch(),release:latch()};
    const first=tagged(scope,()=>confirm(f));let timer:ReturnType<typeof setTimeout>|undefined;
    try{await scope.acquired!.promise;const service=new EnrollmentsService(p as PrismaService,{getId:async()=>g.org.id} as DemoOrganizationService);const r=await regular(g);await Promise.race([service.create({studentId:r.student.id,classGroupId:g.dest.id}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Unrelated organization was blocked')),5000);})]);}finally{if(timer)clearTimeout(timer);scope.release!.resolve();await first;}await invariant(f);await invariant(g);
  });
  it('keeps invalid tenant selection non-disclosing and duplicate enrollment predictable',async()=>{
    const f=await fixture(),g=await fixture();choose(f);
    expect((await http('post',`enrollments/${f.enrollment.id}/transfer`,{destinationClassGroupId:f.source.id.toUpperCase()})).status).toBe(400);
    expect((await http('post','enrollments',{studentId:g.student.id,classGroupId:f.dest.id})).status).toBe(404);
    const first=await http('post','enrollments',{studentId:f.student.id,classGroupId:f.dest.id});expect(first.status).toBe(201);
    const second=await http('post','enrollments',{studentId:f.student.id,classGroupId:f.dest.id});expect(second.status).toBe(409);expect(second.body.error.reasonCode).toBe('ENROLLMENT_ALREADY_ACTIVE');expect(second.body.error.fields.classGroupId).toContain('already enrolled');
    expect(JSON.stringify(second.body)).not.toMatch(/INSERT INTO|PostgresError|PrismaClient|password/i);
  });
  it('maps an actual PostgreSQL lock timeout through the existing group API',async()=>{
    const f=await fixture();choose(f);const held=latch(),release=latch();
    const blocker=raw.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM class_groups WHERE id=${f.dest.id}::uuid FOR UPDATE`;held.resolve();await release.promise;},{timeout:10000});
    try{await held.promise;const response=await http('patch',`class-groups/${f.dest.id}`,{capacity:4},{label:'c2a_'+randomUUID(),lockTimeoutMs:50});expect(response.status).toBe(409);expect(response.body.error.reasonCode).toBe('RETRYABLE_CONCURRENCY_CONFLICT');expect(JSON.stringify(response.body)).not.toMatch(/SQLSTATE|SELECT id|PostgresError|PrismaClient/);}finally{release.resolve();await blocker;}
    expect((await p.classGroup.findUniqueOrThrow({where:{id:f.dest.id}})).capacity).toBe(5);
  });
  it('maps the actual partial unique-index failure from competing student bookings',async()=>{
    const f=await fixture(),g=await extraCredit(f,true);await confirm(f);try{await confirm(g);throw Error('Expected conflict');}catch(error){expect(databaseConflict(error)?.getResponse()).toMatchObject({reasonCode:'BOOKING_UNIQUE_CONFLICT'});}expect(await ledger(g)).toHaveLength(1);
  });
  it('records capacity-validation plans at 0, 25 and 100 retained historical bookings',async()=>{
    const f=await fixture(120);let count=0;const measurements:unknown[]=[];
    for(const target of [0,25,100]){
      await clock('2030-01-01T00:00:00Z');
      while(count<target){const g=count===0?f:await extraCredit(f);if(count>0){const date=new Date(f.session.startsAt.getTime()+count*86400000);g.session=await p.classSession.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,instructorId:f.session.instructorId,origin:'MANUAL_ONE_TIME',sessionDate:new Date(date.toISOString().slice(0,10)),startTime:'10:00',endTime:'11:00',timeZone:'UTC',startsAt:date,endsAt:new Date(date.getTime()+3600000)}});}await confirm(g);count++;}
      await clock('2031-01-01T00:00:00Z');
      const plans=await raw.$transaction(async tx=>{
        await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
        const seat=await tx.$queryRaw`EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT make_up_occupied_seats(${f.org.id}::uuid,${f.dest.id}::uuid,${f.session.id}::uuid,${f.session.startsAt})`;
        const roots=await tx.$queryRaw`EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT DISTINCT occurrence_root_session_id FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid AND destination_class_group_id=${f.dest.id}::uuid AND status='CONFIRMED' ORDER BY occurrence_root_session_id`;
        const update=await tx.$queryRaw`EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) UPDATE class_groups SET capacity=capacity WHERE id=${f.dest.id}::uuid`;
        return {seat,roots,update};
      });measurements.push({historicalBookings:target,plans});
    }
    if(process.env.C2A_EVIDENCE_DIR)writeFileSync(process.env.C2A_EVIDENCE_DIR+'/capacity-plans.json',JSON.stringify(measurements,null,2));
    expect(await raw.$queryRaw`SELECT count(*)::int n FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid`).toEqual([{n:100}]);
  },60000);
});
