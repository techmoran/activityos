import 'reflect-metadata';
import { PrismaClient, Prisma, CreditTransactionType } from '@prisma/client';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { AppModule } from '../src/app.module';
import { DemoOrganizationService } from '../src/common/demo-organization.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { databaseConflict } from '../src/common/database-conflict';
import { confirmMakeUpBooking, cancelMakeUpBooking } from '../src/bookings/make-up-booking.domain';

function latch() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
type Scope = { label: string; acquired?: ReturnType<typeof latch>; release?: ReturnType<typeof latch>; pid?: number; lockTimeoutMs?: number; stage?: 'GROUP' | 'SUBJECT'; failAfterConsume?:boolean; expireBeforeBooking?:boolean };
const scopes = new AsyncLocalStorage<Scope>();
describe('Stage7C.2B booking APIs (isolated PostgreSQL17)', () => {
  let raw: PrismaClient, p: PrismaClient, app: INestApplication;
  const oldSlug=process.env.DEMO_ORGANIZATION_SLUG,oldAdmin=process.env.MAKE_UP_BOOKING_ADMIN_ENABLED,oldMode=process.env.NODE_ENV;
  const realClock='CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$';
  const httpScopes=new Map<string,Scope>();
  beforeAll(async()=>{
    const db=process.env.CREDIT_TEST_DATABASE;
    if(!db?.startsWith('activityos_stage7b1_test_stage7b2_stage7b3_c1_2b_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('Dedicated C2B database required');
    if(!Object.values(CreditTransactionType).map(String).includes('CONSUME'))throw Error('Isolated C1 client required');
    process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
    raw=new PrismaClient();const [identity]=await raw.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;
    if(identity.db!==db||identity.version!=='17.11')throw Error('Unexpected test database');
    p=new Proxy(raw,{get(target,key){if(key!=='$transaction')return Reflect.get(target,key);return async(work:(tx:Prisma.TransactionClient)=>Promise<unknown>,options:object={})=>target.$transaction(async tx=>{
      const scope=scopes.getStore();
      if(scope?.lockTimeoutMs)await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='${scope.lockTimeoutMs}ms'`);
      if(scope){await tx.$executeRawUnsafe(`SET LOCAL application_name='${scope.label}'`);const [row]=await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() pid`;scope.pid=row.pid;}
      let held=false;
      const proxy=new Proxy(tx,{get(client,method){if(method==='$executeRaw'&&(scope?.failAfterConsume||scope?.expireBeforeBooking))return async(...args:Parameters<typeof tx.$executeRaw>)=>{if(scope.expireBeforeBooking&&Array.isArray(args[0])&&args[0].join(' ').includes('INSERT INTO make_up_bookings'))await client.$executeRawUnsafe("CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '2030-01-31T00:00:00Z'::timestamptz $$");const value=await client.$executeRaw(...args);if(scope.failAfterConsume&&Array.isArray(args[0])&&args[0].join(' ').includes('INSERT INTO credit_transactions')&&args.includes('CONSUME'))throw Error('Synthetic booking post-CONSUME failure');return value;};if(method!=='$queryRaw')return Reflect.get(client,method);return async(...args:Parameters<typeof tx.$queryRaw>)=>{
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
  afterEach(async()=>{httpScopes.clear();process.env.NODE_ENV=oldMode;process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';await raw.$executeRawUnsafe(realClock);});
  afterAll(async()=>{if(oldAdmin===undefined)delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;else process.env.MAKE_UP_BOOKING_ADMIN_ENABLED=oldAdmin;process.env.NODE_ENV=oldMode;if(oldSlug===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=oldSlug;await app?.close();await raw?.$disconnect();});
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
  const body=(f:Fixture,key=randomUUID(),sessionId=f.session.id)=>({studentId:f.student.id,creditId:f.credit.id,destinationSessionId:sessionId,idempotencyKey:key});
  const book=(f:Fixture,key=randomUUID(),sessionId=f.session.id,scope?:Scope)=>http('post','make-up-bookings',body(f,key,sessionId),scope);
  const eligible=(f:Fixture,extra:Record<string,string|number|undefined>={})=>request(app.getHttpServer()).get('/api/v1/make-up-bookings/eligible-sessions').query({studentId:f.student.id,creditId:f.credit.id,fromDate:'2030-01-01',toDate:'2030-02-25',...extra});
  it('discovers persisted compatible sessions and confirms one atomic booking',async()=>{
    const f=await fixture();choose(f);const read=await eligible(f).expect(200);expect(read.body.pagination).toMatchObject({page:1,pageSize:25,totalRecords:1});expect(read.body.data[0]).toMatchObject({session:{id:f.session.id},capacity:{limit:5,occupied:0,remaining:5}});
    const created=await book(f);expect(created.status).toBe(201);expect(created.body.data).toMatchObject({duplicate:false,booking:{student:{id:f.student.id},status:'CONFIRMED',credit:{id:f.credit.id},occurrence:{rootSessionId:f.session.id}}});expect(created.body.data.booking.events).toHaveLength(1);expect(created.body.data.booking.ledger).toHaveLength(1);expect(created.body.data.booking.ledger[0].transactionType).toBe('CONSUME');expect(await available(f)).toBe(0);
  });
  it('uses the credit lifetime for the simplified next-session picker',async()=>{
    const f=await fixture();choose(f);const read=await eligible(f,{range:'credit',pageSize:10}).expect(200);
    expect(read.body.eligibility.toDate).toBe(f.credit.expiresAt.toISOString().slice(0,10));
    expect(read.body.data.every((row:{session:{endsAt:string}})=>Date.parse(row.session.endsAt)<=f.credit.expiresAt.getTime())).toBe(true);
  });
  it('retains idempotent receipts after expiry, inactive student and compatibility retirement',async()=>{
    const f=await fixture();choose(f);const key=randomUUID(),first=await book(f,key);expect(first.status).toBe(201);
    await p.$executeRaw`UPDATE class_group_make_up_compatibilities SET enabled=false WHERE id=${f.compatibilityId}::uuid`;await p.student.update({where:{id:f.student.id},data:{status:'INACTIVE'}});await clock('2030-02-01T00:00:00Z');
    const second=await book(f,key);expect(second.status).toBe(201);expect(second.body.data.duplicate).toBe(true);expect(second.body.data.booking.id).toBe(first.body.data.booking.id);expect(second.body.data.confirmationEvent).toEqual(first.body.data.confirmationEvent);expect(await ledger(f)).toHaveLength(2);
    expect((await book(f,key,randomUUID())).body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
  });
  it.each(['reverse','disabled','missing'])('rejects %s compatibility in discovery and confirmation',async mode=>{
    const f=await fixture();choose(f);await p.$executeRaw`UPDATE class_group_make_up_compatibilities SET enabled=false WHERE id=${f.compatibilityId}::uuid`;
    if(mode==='reverse')await p.$executeRaw`INSERT INTO class_group_make_up_compatibilities(id,organization_id,source_class_group_id,destination_class_group_id) VALUES(${randomUUID()}::uuid,${f.org.id}::uuid,${f.dest.id}::uuid,${f.source.id}::uuid)`;
    expect((await eligible(f).expect(200)).body.data).toEqual([]);const r=await book(f);expect(r.status).toBe(409);expect(r.body.error.reasonCode).toBe('INCOMPATIBLE_CLASS');expect(await ledger(f)).toHaveLength(1);
  });
  it('allows explicit same-group compatibility after the regular enrollment interval ends',async()=>{
    const f=await fixture();choose(f);await p.enrollment.update({where:{id:f.enrollment.id},data:{status:'INACTIVE',endedAt:new Date('2030-01-05'),endReason:'DEACTIVATED'}});
    const session=await p.classSession.create({data:{organizationId:f.org.id,classGroupId:f.source.id,instructorId:f.session.instructorId,origin:'MANUAL_ONE_TIME',sessionDate:new Date('2030-01-10'),startTime:'10:00',endTime:'11:00',timeZone:'UTC',startsAt:new Date('2030-01-10T10:00:00Z'),endsAt:new Date('2030-01-10T11:00:00Z')}});
    await p.$executeRaw`INSERT INTO class_group_make_up_compatibilities(id,organization_id,source_class_group_id,destination_class_group_id) VALUES(${randomUUID()}::uuid,${f.org.id}::uuid,${f.source.id}::uuid,${f.source.id}::uuid)`;
    const read=await eligible(f).expect(200);expect(read.body.data.some((r:{session:{id:string}})=>r.session.id===session.id)).toBe(true);expect((await book(f,randomUUID(),session.id)).status).toBe(201);expect(await p.enrollment.count({where:{studentId:f.student.id}})).toBe(1);
  });
  it.each(['EXPIRED','REVOKED','FORFEITED','CONSUMED'])('rejects %s credits through both HTTP paths',async mode=>{
    const f=await fixture();choose(f);
    if(mode==='EXPIRED')await clock('2030-01-31T00:00:00Z');
    if(mode==='REVOKED')await p.creditTransaction.create({data:{organizationId:f.org.id,studentId:f.student.id,creditId:f.credit.id,transactionType:'REVOKE',quantity:1,reason:'Synthetic revocation',idempotencyKey:randomUUID(),commandFingerprint:'b'.repeat(64)}});
    if(mode==='CONSUMED'||mode==='FORFEITED'){const b=await confirm(f);if(mode==='FORFEITED'){await clock('2030-02-10T09:00:00Z');await cancel(f,b.event.booking_id);}}
    expect((await eligible(f)).status).toBe(409);const response=await book(f);expect(response.status).toBe(409);expect(response.body.error.reasonCode).toBe('CREDIT_UNAVAILABLE');
  });
  it('rejects student/credit mismatch and cross-tenant resources without disclosure',async()=>{
    const f=await fixture(),g=await fixture();choose(f);const another=await p.student.create({data:{organizationId:f.org.id,firstName:'Another',lastName:'Student'}});
    for(const payload of [{...body(f),studentId:another.id},{...body(f),creditId:g.credit.id},{...body(f),studentId:g.student.id},{...body(f),destinationSessionId:g.session.id}])expect((await http('post','make-up-bookings',payload)).status).toBe(404);
    expect((await eligible(f,{studentId:g.student.id})).status).toBe(404);
    choose(g);const saved=await book(g);expect(saved.status).toBe(201);choose(f);
    await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+saved.body.data.booking.id).expect(404);expect((await request(app.getHttpServer()).get('/api/v1/make-up-bookings').expect(200)).body.data).toEqual([]);
  });
  it.each(['CANCELLED','COMPLETED','PAST','INACTIVE_GROUP','INACTIVE_STUDENT'])('handles unavailable destination or student: %s',async mode=>{
    const f=await fixture();choose(f);
    if(mode==='CANCELLED'||mode==='COMPLETED')await p.classSession.update({where:{id:f.session.id},data:{status:mode}});
    if(mode==='PAST')await p.classSession.update({where:{id:f.session.id},data:{sessionDate:new Date('2029-01-01'),startsAt:new Date('2029-01-01T10:00:00Z'),endsAt:new Date('2029-01-01T11:00:00Z')}});
    if(mode==='INACTIVE_GROUP')await p.classGroup.update({where:{id:f.dest.id},data:{status:'INACTIVE'}});
    if(mode==='INACTIVE_STUDENT')await p.student.update({where:{id:f.student.id},data:{status:'INACTIVE'}});
    const read=await eligible(f);expect(read.status).toBe(mode==='INACTIVE_STUDENT'?409:200);if(read.status===200)expect(read.body.data).toEqual([]);
    expect((await book(f)).status).toBe(409);expect(await ledger(f)).toHaveLength(1);
  });
  it('excludes regular roster membership and full capacity, using historical intervals',async()=>{
    const f=await fixture(1);choose(f);await p.enrollment.create({data:{organizationId:f.org.id,studentId:f.student.id,classGroupId:f.dest.id,enrolledAt:new Date('2020-01-01')}});
    expect((await eligible(f).expect(200)).body.data).toEqual([]);expect((await book(f)).body.error.reasonCode).toBe('REGULAR_ROSTER_CONFLICT');
    const g=await fixture(1);choose(g);const r=await regular(g,g.dest.id);expect((await eligible(g).expect(200)).body.data).toEqual([]);expect((await book(g)).body.error.reasonCode).toBe('OCCURRENCE_CAPACITY_CONFLICT');
    await p.enrollment.update({where:{id:r.enrollment!.id},data:{status:'INACTIVE',endedAt:new Date('2029-01-01'),endReason:'DEACTIVATED'}});
    expect((await eligible(g).expect(200)).body.data[0].capacity.remaining).toBe(1);expect((await book(g)).status).toBe(201);
  });
  it('rejects duplicate active student/root bookings funded by another available credit',async()=>{
    const f=await fixture(),g=await extraCredit(f,true);choose(f);expect((await book(f)).status).toBe(201);expect((await eligible(g).expect(200)).body.data).toEqual([]);const result=await book(g);expect(result.status).toBe(409);expect(result.body.error.reasonCode).toBe('DUPLICATE_ACTIVE_BOOKING');expect(await ledger(g)).toHaveLength(1);
  });
  it.each(['same-key','same-credit','last-seat'])('serializes concurrent HTTP bookings: %s',async mode=>{
    const f=await fixture(mode==='last-seat'?1:5),g=mode==='last-seat'?await extraCredit(f):f;choose(f);const key=randomUUID();
    const [first,second]=await ordered(scope=>book(f,key,f.session.id,scope),scope=>book(g,mode==='same-key'?key:randomUUID(),g.session.id,scope));
    expect(first).toMatchObject({status:'fulfilled',value:{status:201}});
    if(mode==='same-key')expect(second).toMatchObject({status:'fulfilled',value:{status:201,body:{data:{duplicate:true}}}});else expect(second).toMatchObject({status:'fulfilled',value:{status:409}});
    await invariant(f);expect((await ledger(f)).filter(r=>String(r.transactionType)==='CONSUME')).toHaveLength(1);
  });
  it('rolls back booking, event and CONSUME after an injected post-INSERT failure',async()=>{
    const f=await fixture();choose(f);const key=randomUUID(),scope:Scope={label:'c2b_'+randomUUID(),failAfterConsume:true};const result=await book(f,key,f.session.id,scope);expect(result.status).toBe(500);expect(result.body.error.message).toBe('Internal server error');expect(JSON.stringify(result.body)).not.toMatch(/Synthetic|INSERT|Prisma/);
    expect(await ledger(f)).toHaveLength(1);expect(await p.$queryRaw`SELECT count(*)::int n FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid`).toEqual([{n:0}]);expect(await p.$queryRaw`SELECT count(*)::int n FROM make_up_booking_events WHERE organization_id=${f.org.id}::uuid`).toEqual([{n:0}]);expect(await available(f)).toBe(1);expect((await book(f,key)).status).toBe(201);expect(await ledger(f)).toHaveLength(2);
  });
  it('preserves enrollments, attendance, sessions and audit history while booking and reading',async()=>{
    const f=await fixture();choose(f);
    const snapshot=()=>p.$queryRaw`SELECT jsonb_build_object('enrollments',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM enrollments x WHERE organization_id=${f.org.id}::uuid),'attendance',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM attendance_records x WHERE organization_id=${f.org.id}::uuid),'sheets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM attendance_sheets x WHERE organization_id=${f.org.id}::uuid),'attendanceEvents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM attendance_events x WHERE organization_id=${f.org.id}::uuid),'sessions',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM class_sessions x WHERE organization_id=${f.org.id}::uuid),'history',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM class_session_history x WHERE organization_id=${f.org.id}::uuid)) data`;
    const before=await snapshot();await eligible(f).expect(200);const result=await book(f);expect(result.status).toBe(201);const id=result.body.data.booking.id;
    await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+id).expect(200);await request(app.getHttpServer()).get('/api/v1/make-up-bookings').expect(200);expect(await snapshot()).toEqual(before);
    const [original]=await p.$queryRaw<Array<{id:string}>>`SELECT id FROM make_up_booking_events WHERE booking_id=${id}::uuid`;
    await expect(p.$executeRaw`UPDATE make_up_booking_events SET reason='Changed' WHERE id=${original.id}::uuid`).rejects.toThrow();
    const balance=(await request(app.getHttpServer()).get('/api/v1/students/'+f.student.id+'/make-up-credit-balance').expect(200)).body.data;expect(balance).toMatchObject({availableQuantity:0,totalConsumed:1});
  });
  it('lists with stable pagination and filters, and returns scoped detail and ledger references',async()=>{
    const f=await fixture(30);choose(f);const booked=[];
    for(let i=0;i<27;i++){const g=i===0?f:await extraCredit(f);const reply=await book(g);expect(reply.status).toBe(201);booked.push(reply.body.data.booking.id);}
    const path='/api/v1/make-up-bookings';const page=await request(app.getHttpServer()).get(path).expect(200);expect(page.body.pagination).toMatchObject({page:1,pageSize:25,totalRecords:27,totalPages:2});expect(page.body.data).toHaveLength(25);
    const repeat=await request(app.getHttpServer()).get(path).expect(200);expect(repeat.body.data.map((r:{id:string})=>r.id)).toEqual(page.body.data.map((r:{id:string})=>r.id));
    expect((await request(app.getHttpServer()).get(path).query({page:2}).expect(200)).body.data).toHaveLength(2);
    for(const size of [10,25,50])expect((await request(app.getHttpServer()).get(path).query({pageSize:size}).expect(200)).body.data.length).toBe(Math.min(size,27));
    for(const filter of [{studentId:f.student.id},{destinationSessionId:f.session.id},{classGroupId:f.dest.id},{status:'CONFIRMED'}])expect((await request(app.getHttpServer()).get(path).query(filter).expect(200)).body.data.length).toBeGreaterThan(0);
    expect((await request(app.getHttpServer()).get(path).query({status:'CANCELLED_FORFEITED'}).expect(200)).body.data).toEqual([]);
    const detail=(await request(app.getHttpServer()).get(path+'/'+booked[0]).expect(200)).body.data;expect(detail.ledger[0].bookingEventId).toBe(detail.events[0].id);expect(detail.credit.expiresAt).toBeTruthy();expect(detail.cancellation).toMatchObject({studentRefundEligible:true,providerRefundEligible:true,restorationWouldExpire:false,metadataOnly:true});expect(JSON.stringify(detail)).not.toMatch(/command_fingerprint|commandFingerprint|idempotency_key|actorId/);
  });
  it('retains booking identity and replay after real session rescheduling',async()=>{
    const f=await fixture();choose(f);const key=randomUUID(),saved=await book(f,key);expect(saved.status).toBe(201);
    const moved=await http('post',`class-sessions/${f.session.id}/reschedule`,{sessionDate:'2030-02-12',startTime:'12:00',endTime:'13:00'});expect(moved.status).toBe(201);
    const replacement=moved.body.data.replacement.id,detail=(await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+saved.body.data.booking.id).expect(200)).body.data;expect(detail.occurrence.rootSessionId).toBe(f.session.id);expect(detail.currentSession.id).toBe(replacement);expect(detail.confirmedSession.id).toBe(f.session.id);expect((await book(f,key)).body.data.duplicate).toBe(true);
    expect((await request(app.getHttpServer()).get('/api/v1/make-up-bookings').query({destinationSessionId:replacement}).expect(200)).body.pagination.totalRecords).toBe(1);
  });
  it('blocks production, disabled administrative mode, and client-supplied authority',async()=>{
    const f=await fixture();choose(f);process.env.NODE_ENV='production';expect((await book(f)).status).toBe(403);process.env.NODE_ENV='test';process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='false';expect((await book(f)).status).toBe(403);process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
    for(const extra of [{organizationId:f.org.id},{actorId:randomUUID()},{quantity:1},{compatibilityId:f.compatibilityId}])expect((await http('post','make-up-bookings',{...body(f),...extra})).status).toBe(400);
    expect(await ledger(f)).toHaveLength(1);
  });
  it('validates UUIDs, dates, status, bounds and unknown query fields',async()=>{
    const f=await fixture();choose(f);const path='/api/v1/make-up-bookings';
    for(const query of [{page:0},{pageSize:100},{status:'ALL'},{studentId:'wrong'},{sortOrder:'INVALID'},{organizationId:f.org.id}])await request(app.getHttpServer()).get(path).query(query).expect(400);
    for(const query of [{fromDate:'2030-02-30'},{fromDate:'2030-02-10',toDate:'2030-02-01'},{fromDate:'2030-01-01',toDate:'2030-04-01'},{studentId:'wrong'},{pageSize:100}])expect((await eligible(f,query)).status).toBe(400);
    await request(app.getHttpServer()).get(path+'/not-a-uuid').expect(400);await request(app.getHttpServer()).get(path+'/'+randomUUID()).expect(404);expect((await http('post','make-up-bookings',{...body(f),destinationSessionId:'bad'})).status).toBe(400);
  });
  async function recurrence(f:Fixture){
    const timezone=await p.organizationTimezoneVersion.create({data:{organizationId:f.org.id,timezone:'UTC',effectiveFrom:new Date('2019-01-01'),provenance:'PROVIDER_CONFIRMED'}});
    const assignment=await p.classGroupInstructorAssignment.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,instructorId:f.session.instructorId,effectiveFrom:new Date('2019-01-01'),provenance:'PROVIDER_CREATED'}});
    const schedule=await p.recurringSchedule.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,dayOfWeek:7,startTime:'10:00',endTime:'11:00'}});
    const version=await p.recurringScheduleVersion.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,scheduleId:schedule.id,timezoneVersionId:timezone.id,effectiveFrom:new Date('2030-01-01'),anchorLocalDate:new Date('2030-01-01'),anchorProvenance:'PROVIDER_CONFIRMED',provenance:'PROVIDER_CREATED',frequency:'WEEKLY',interval:1,pattern:'WEEKLY_DAYS',weekdayMask:64,startTime:'10:00',endTime:'11:00',ambiguousTimeResolution:'EARLIER'}});
    return {schedule,version,assignment};
  }
  it('does not materialize projected recurring dates or infer unknown legacy identities',async()=>{
    const f=await fixture();choose(f);const {schedule}=await recurrence(f),before=await p.classSession.count({where:{organizationId:f.org.id}});
    expect((await eligible(f,{fromDate:'2030-02-17',toDate:'2030-02-17'}).expect(200)).body.data).toEqual([]);
    expect((await book(f,randomUUID(),randomUUID())).status).toBe(404);expect(await p.classSession.count({where:{organizationId:f.org.id}})).toBe(before);
    await p.classSession.update({where:{id:f.session.id},data:{origin:'LEGACY_UNCLASSIFIED',recurringScheduleId:schedule.id,sourceOccurrenceDate:null}});
    expect((await eligible(f).expect(200)).body.data).toEqual([]);expect((await book(f)).body.error.reasonCode).toBe('UNKNOWN_OCCURRENCE_IDENTITY');
  });
  it('uses verified recurring source identity independently of version and edited local date',async()=>{
    const f=await fixture();choose(f);const {schedule,version,assignment}=await recurrence(f);
    await p.classSession.update({where:{id:f.session.id},data:{origin:'GENERATED',recurringScheduleId:schedule.id,recurringScheduleVersionId:version.id,instructorAssignmentId:assignment.id,sourceOccurrenceDate:new Date('2030-02-10')}});
    const saved=await book(f);expect(saved.status).toBe(201);expect(saved.body.data.booking.occurrence).toMatchObject({rootSessionId:f.session.id,recurringScheduleId:schedule.id,sourceOccurrenceDate:'2030-02-10'});
    const moved=await http('post',`class-sessions/${f.session.id}/reschedule`,{sessionDate:'2030-02-12',startTime:'12:00',endTime:'13:00'});expect(moved.status).toBe(201);
    const detail=(await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+saved.body.data.booking.id).expect(200)).body.data;expect(detail.occurrence).toEqual(saved.body.data.booking.occurrence);expect(detail.currentSession.id).toBe(moved.body.data.replacement.id);
  });
  it('scopes identical idempotency keys to separate trusted organizations',async()=>{
    const f=await fixture(),g=await fixture(),key=randomUUID();choose(f);const one=await book(f,key);choose(g);const two=await book(g,key);expect(one.status).toBe(201);expect(two.status).toBe(201);expect(two.body.data.booking.id).not.toBe(one.body.data.booking.id);expect(two.body.data.booking.student.id).toBe(g.student.id);
  });
  it('revalidates expiry at the database confirmation boundary and rolls back',async()=>{
    const f=await fixture();choose(f);const response=await book(f,randomUUID(),f.session.id,{label:'c2b_'+randomUUID(),expireBeforeBooking:true});expect(response.status).toBe(409);expect(response.body.error.reasonCode).toBe('CREDIT_STATE_CONFLICT');expect(await ledger(f)).toHaveLength(1);expect(await p.$queryRaw`SELECT count(*)::int n FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid`).toEqual([{n:0}]);
  });
  it('returns the original confirmation after cancellation without creating a new booking',async()=>{
    const f=await fixture();choose(f);const key=randomUUID(),saved=await book(f,key);expect(saved.status).toBe(201);await cancel(f,saved.body.data.booking.id,'PROVIDER');const replay=await book(f,key);expect(replay.status).toBe(201);expect(replay.body.data.duplicate).toBe(true);expect(replay.body.data.confirmationEvent).toEqual(saved.body.data.confirmationEvent);expect(replay.body.data.booking.status).toBe('PROVIDER_CANCELLED');expect(await available(f)).toBe(1);
  });
  it('keeps booking/event/ledger values unchanged across list, detail and ineligible reads',async()=>{
    const f=await fixture();choose(f);const saved=await book(f);expect(saved.status).toBe(201);
    const state=()=>p.$queryRaw`SELECT jsonb_build_object('bookings',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM make_up_bookings x WHERE organization_id=${f.org.id}::uuid),'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM make_up_booking_events x WHERE organization_id=${f.org.id}::uuid),'ledger',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM credit_transactions x WHERE organization_id=${f.org.id}::uuid)) data`;
    const before=await state();await request(app.getHttpServer()).get('/api/v1/make-up-bookings').expect(200);await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+saved.body.data.booking.id).expect(200);expect((await eligible(f)).status).toBe(409);expect(await state()).toEqual(before);
  });
  it('uses the original expiry and exact cancellation cutoff in read-only future metadata',async()=>{
    const f=await fixture();choose(f);const saved=await book(f);expect(saved.status).toBe(201);const id=saved.body.data.booking.id;
    await clock('2030-02-09T10:00:00.000000Z');let result=(await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+id).expect(200)).body.data;expect(result.cancellation).toMatchObject({studentRefundEligible:true,restorationWouldExpire:true});
    await clock('2030-02-09T10:00:00.000001Z');result=(await request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+id).expect(200)).body.data;expect(result.cancellation.studentRefundEligible).toBe(false);expect(await ledger(f)).toHaveLength(2);
  });
  it('returns the migration gate against an actual isolated pre-C1 database',async()=>{
    const url=process.env.C2B_GATE_DATABASE_URL;if(!url||!new URL(url).pathname.startsWith('/activityos_c2b_schema_gate_'))throw Error('Explicit isolated schema-gate database required');
    const gate=new PrismaClient({datasourceUrl:url});let application:INestApplication|undefined;
    try{
      const [identity]=await gate.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;expect(identity.db).toBe(new URL(url).pathname.slice(1));expect(identity.version).toBe('17.11');
      const organization=await gate.organization.findFirstOrThrow({select:{id:true}});
      const mod=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaService).useValue(gate).overrideProvider(DemoOrganizationService).useValue({getId:async()=>organization.id}).compile();application=mod.createNestApplication();application.setGlobalPrefix('api/v1');application.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));application.useGlobalFilters(new HttpExceptionFilter());await application.init();
      const endpoint=request(application.getHttpServer());const get=await endpoint.get('/api/v1/make-up-bookings').expect(503);expect(get.body.error.reasonCode).toBe('BOOKING_FOUNDATION_PENDING');
      const post=await endpoint.post('/api/v1/make-up-bookings').send({studentId:randomUUID(),creditId:randomUUID(),destinationSessionId:randomUUID(),idempotencyKey:randomUUID()}).expect(503);expect(post.body.error.reasonCode).toBe('BOOKING_FOUNDATION_PENDING');
    }finally{await application?.close();await gate.$disconnect();}
  });
  it('paginates eligible sessions across the entire bounded date range',async()=>{
    const f=await fixture();choose(f);
    for(let n=0;n<30;n++){const start=new Date(Date.parse('2030-02-01T06:00:00Z')+Math.floor(n/15)*86400000+(n%15)*3600000),end=new Date(start.getTime()+3600000);await p.classSession.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,instructorId:f.session.instructorId,origin:'MANUAL_ONE_TIME',sessionDate:new Date(start.toISOString().slice(0,10)),startTime:start.toISOString().slice(11,16),endTime:end.toISOString().slice(11,16),timeZone:'UTC',startsAt:start,endsAt:end}});}
    const a=(await eligible(f).expect(200)).body,b=(await eligible(f,{page:2}).expect(200)).body;expect(a.pagination).toMatchObject({page:1,pageSize:25,totalRecords:31,totalPages:2});expect(a.data).toHaveLength(25);expect(b.data).toHaveLength(6);expect(b.data.some((row:{session:{id:string}})=>row.session.id===f.session.id)).toBe(true);
    const again=(await eligible(f).expect(200)).body;expect(again.data.map((row:{session:{id:string}})=>row.session.id)).toEqual(a.data.map((row:{session:{id:string}})=>row.session.id));
    for(const pageSize of [10,25,50])expect((await eligible(f,{pageSize}).expect(200)).body.data.length).toBe(Math.min(pageSize,31));
    const narrowed=(await eligible(f,{fromDate:'2030-02-02',toDate:'2030-02-02'}).expect(200)).body;expect(narrowed.pagination.totalRecords).toBe(15);
  });
});
