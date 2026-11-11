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
type Scope = { label: string; acquired?: ReturnType<typeof latch>; release?: ReturnType<typeof latch>; pid?: number; lockTimeoutMs?: number; stage?: 'GROUP' | 'SUBJECT'; failAfterConsume?:boolean; expireBeforeBooking?:boolean; failAfterRestore?:boolean; failRestoreAt?:number; restoreCount?:number };
const scopes = new AsyncLocalStorage<Scope>();
describe('Stage7C.3 cancellation APIs (isolated PostgreSQL17)', () => {
  let raw: PrismaClient, p: PrismaClient, app: INestApplication;
  const oldSlug=process.env.DEMO_ORGANIZATION_SLUG,oldAdmin=process.env.MAKE_UP_BOOKING_ADMIN_ENABLED,oldMode=process.env.NODE_ENV;
  const realClock='CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$';
  const httpScopes=new Map<string,Scope>();
  beforeAll(async()=>{
    const db=process.env.CREDIT_TEST_DATABASE;
    if(!db?.startsWith('activityos_stage7b1_test_stage7b2_stage7b3_c1_3_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('Dedicated C3 database required');
    if(!Object.values(CreditTransactionType).map(String).includes('CONSUME'))throw Error('Isolated C1 client required');
    process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
    raw=new PrismaClient();const [identity]=await raw.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;
    if(identity.db!==db||identity.version!=='17.11')throw Error('Unexpected test database');
    p=new Proxy(raw,{get(target,key){if(key!=='$transaction')return Reflect.get(target,key);return async(work:(tx:Prisma.TransactionClient)=>Promise<unknown>,options:object={})=>target.$transaction(async tx=>{
      const scope=scopes.getStore();
      if(scope?.lockTimeoutMs)await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='${scope.lockTimeoutMs}ms'`);
      if(scope){await tx.$executeRawUnsafe(`SET LOCAL application_name='${scope.label}'`);const [row]=await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() pid`;scope.pid=row.pid;}
      let held=false;
      const proxy=new Proxy(tx,{get(client,method){if(method==='$executeRaw'&&(scope?.failAfterConsume||scope?.expireBeforeBooking||scope?.failAfterRestore||scope?.failRestoreAt))return async(...args:Parameters<typeof tx.$executeRaw>)=>{if(scope.expireBeforeBooking&&Array.isArray(args[0])&&args[0].join(' ').includes('INSERT INTO make_up_bookings'))await client.$executeRawUnsafe("CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '2030-01-31T00:00:00Z'::timestamptz $$");const value=await client.$executeRaw(...args);if(args.includes('RESTORE'))scope.restoreCount=(scope.restoreCount??0)+1;if((scope.failAfterRestore||scope.restoreCount===scope.failRestoreAt)&&args.includes('RESTORE'))throw Error('Synthetic post-RESTORE failure');if(scope.failAfterConsume&&Array.isArray(args[0])&&args[0].join(' ').includes('INSERT INTO credit_transactions')&&args.includes('CONSUME'))throw Error('Synthetic booking post-CONSUME failure');return value;};if(method!=='$queryRaw')return Reflect.get(client,method);return async(...args:Parameters<typeof tx.$queryRaw>)=>{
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
  const studentCancel=(f:Fixture,id:string,key=randomUUID(),reason='Family requested cancellation',scope?:Scope)=>http('post',`make-up-bookings/${id}/cancel`,{cancellationSource:'STUDENT_REQUEST',cancellationReason:reason,idempotencyKey:key},scope);
  const providerCancel=(f:Fixture,key=randomUUID(),scope?:Scope)=>http('post',`class-sessions/${f.session.id}/cancel`,{reason:'Provider cancelled the class',idempotencyKey:key},scope);
  const detail=(id:string)=>request(app.getHttpServer()).get('/api/v1/make-up-bookings/'+id);
  it('restores before expiry and replays the immutable student cancellation',async()=>{
    const f=await fixture();choose(f);await p.classSession.update({where:{id:f.session.id},data:{sessionDate:new Date('2030-01-10'),startsAt:new Date('2030-01-10T10:00:00Z'),endsAt:new Date('2030-01-10T11:00:00Z')}});const saved=await book(f);expect(saved.status).toBe(201);const id=saved.body.data.booking.id,key=randomUUID();const cancelled=await studentCancel(f,id,key);expect(cancelled.status).toBe(201);expect(cancelled.body.data).toMatchObject({duplicate:false,booking:{status:'CANCELLED_RESTORED'},cancellationOutcome:{restored:true,forfeited:false,expiredOnRestore:false,availableQuantityReturned:1}});expect(await available(f)).toBe(1);
    const repeated=await studentCancel(f,id,key);expect(repeated.status).toBe(201);expect(repeated.body.data.duplicate).toBe(true);expect(repeated.body.data.cancellationEvent).toEqual(cancelled.body.data.cancellationEvent);expect(await ledger(f)).toHaveLength(3);
  });
  it.each(['2030-01-31T00:00:00Z','2030-02-10T09:59:00Z'])('cancels all booked seats atomically at/after expiry: %s',async at=>{
    const f=await fixture(3),g=await extraCredit(f);choose(f);const one=await book(f),two=await book(g);expect(one.status).toBe(201);expect(two.status).toBe(201);await clock(at);const key=randomUUID(),response=await providerCancel(f,key);expect(response.status).toBe(201);expect(response.body.data.status).toBe('CANCELLED');expect(response.body.makeUpCancellation.bookingIds).toHaveLength(2);expect(response.body.makeUpCancellation.eventIds).toHaveLength(2);
    for(const x of [f,g]){const entries=await ledger(x);expect(entries.map(t=>String(t.transactionType)).sort()).toEqual(['ISSUE','CONSUME','RESTORE','EXPIRE'].sort());expect(await available(x)).toBe(0);}
    const retry=await providerCancel(f,key);expect(retry.status).toBe(201);expect(retry.body.makeUpCancellation.duplicate).toBe(true);expect(await p.classSessionHistory.count({where:{classSessionId:f.session.id}})).toBe(1);
  });
  async function januarySession(f:Fixture){await p.classSession.update({where:{id:f.session.id},data:{sessionDate:new Date('2030-01-10'),startsAt:new Date('2030-01-10T10:00:00Z'),endsAt:new Date('2030-01-10T11:00:00Z')}});}
  it.each([['2030-01-09T09:00:00Z',true],['2030-01-09T10:00:00.000000Z',true],['2030-01-09T10:00:00.000001Z',false]] as const)('uses the exact 24-hour notice boundary at %s',async(at,restore)=>{
    const f=await fixture();choose(f);await januarySession(f);const saved=await book(f);expect(saved.status).toBe(201);await clock(at);const r=await studentCancel(f,saved.body.data.booking.id);expect(r.status).toBe(201);expect(r.body.data.booking.status).toBe(restore?'CANCELLED_RESTORED':'CANCELLED_FORFEITED');expect(await available(f)).toBe(restore?1:0);expect((await ledger(f)).map(x=>String(x.transactionType)).sort()).toEqual(['ISSUE','CONSUME',restore?'RESTORE':'FORFEIT'].sort());const balance=(await request(app.getHttpServer()).get(`/api/v1/students/${f.student.id}/make-up-credit-balance`).expect(200)).body.data;expect(balance).toMatchObject({availableQuantity:restore?1:0,totalConsumed:0,totalForfeited:restore?0:1});
  });
  it.each(['2030-01-30T23:59:59.999999Z','2030-01-31T00:00:00Z','2030-02-01T00:00:00Z'])('handles original expiry atomically at %s',async at=>{
    const f=await fixture();choose(f);const saved=await book(f);await clock(at);const response=await studentCancel(f,saved.body.data.booking.id);expect(response.status).toBe(201);const expired=at!=='2030-01-30T23:59:59.999999Z';expect(response.body.data.cancellationOutcome).toMatchObject({restored:true,forfeited:false,expiredOnRestore:expired,availableQuantityReturned:expired?0:1});const entries=await ledger(f);expect(entries.map(x=>String(x.transactionType)).sort()).toEqual((expired?['ISSUE','CONSUME','RESTORE','EXPIRE']:['ISSUE','CONSUME','RESTORE']).sort());expect((await p.makeUpCredit.findUniqueOrThrow({where:{id:f.credit.id}})).expiresAt).toEqual(f.credit.expiresAt);
    const [times]=await p.$queryRaw<Array<{n:bigint}>>`SELECT count(DISTINCT occurred_at) n FROM credit_transactions WHERE booking_id=${saved.body.data.booking.id}::uuid AND transaction_type::text IN ('RESTORE','EXPIRE')`;expect(Number(times.n)).toBe(1);const credit=(await request(app.getHttpServer()).get('/api/v1/make-up-credits/'+f.credit.id).expect(200)).body.data;expect(credit.status).toBe(expired?'EXPIRED':'AVAILABLE');expect(credit.availableQuantity).toBe(expired?0:1);
  });
  it('forfeits after expiry without a second debit or a misleading EXPIRE',async()=>{
    const f=await fixture();choose(f);const saved=await book(f);await clock('2030-02-10T09:00:00Z');const result=await studentCancel(f,saved.body.data.booking.id);expect(result.status).toBe(201);expect(result.body.data.cancellationOutcome).toMatchObject({restored:false,forfeited:true,expiredOnRestore:false,availableQuantityReturned:0});expect((await ledger(f)).map(t=>String(t.transactionType)).sort()).toEqual(['ISSUE','CONSUME','FORFEIT'].sort());expect(await available(f)).toBe(0);
  });
  it('denies client-selected PROVIDER but restores through the authorized session action below 24 hours',async()=>{
    const f=await fixture();choose(f);await januarySession(f);const saved=await book(f);await clock('2030-01-10T09:59:00Z');const spoof=await http('post',`make-up-bookings/${saved.body.data.booking.id}/cancel`,{cancellationReason:'Request',cancellationSource:'PROVIDER',idempotencyKey:randomUUID()});expect(spoof.status).toBe(403);expect(spoof.body.error.reasonCode).toBe('PROVIDER_SESSION_ACTION_REQUIRED');expect(await ledger(f)).toHaveLength(2);const good=await providerCancel(f);expect(good.status).toBe(201);expect((await detail(saved.body.data.booking.id).expect(200)).body.data.status).toBe('PROVIDER_CANCELLED');expect(await available(f)).toBe(1);
  });
  it.each(['same','different','late-different'])('serializes concurrent student cancellation keys: %s',async mode=>{
    const f=await fixture();choose(f);await januarySession(f);const saved=await book(f),id=saved.body.data.booking.id,key=randomUUID();if(mode==='late-different')await clock('2030-01-10T09:59:00Z');const [a,b]=await ordered(scope=>studentCancel(f,id,key,'Family requested cancellation',scope),scope=>studentCancel(f,id,mode==='same'?key:randomUUID(),'Family requested cancellation',scope));expect(a).toMatchObject({value:{status:201}});expect(b).toMatchObject({value:{status:mode==='same'?201:409}});if(mode==='same'&&b.status==='fulfilled')expect(b.value.body.data.duplicate).toBe(true);expect(await ledger(f)).toHaveLength(3);
  });
  it('rejects key/payload mismatch and a new cancellation of an already cancelled booking',async()=>{
    const f=await fixture();choose(f);const saved=await book(f),id=saved.body.data.booking.id,key=randomUUID();expect((await studentCancel(f,id,key)).status).toBe(201);const mismatch=await studentCancel(f,id,key,'Different reason');expect(mismatch.status).toBe(409);expect(mismatch.body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');expect((await studentCancel(f,id)).body.error.reasonCode).toBe('BOOKING_ALREADY_CANCELLED');expect(await ledger(f)).toHaveLength(3);
  });
  it.each([true,false])('serializes student cancellation versus expiration (cancellation first=%s)',async first=>{
    const f=await fixture();choose(f);const saved=await book(f);await clock('2030-01-31T00:00:00Z');const cancel=(scope:Scope)=>studentCancel(f,saved.body.data.booking.id,randomUUID(),'Family requested cancellation',scope),expire=(scope:Scope)=>http('post',`make-up-credits/${f.credit.id}/expire`,{idempotencyKey:randomUUID()},scope);const [a,b]=first?await ordered(cancel,expire):await ordered(expire,cancel);expect(first?a:b).toMatchObject({value:{status:201}});expect(first?b:a).toMatchObject({value:{status:409}});expect((await ledger(f)).map(x=>String(x.transactionType)).sort()).toEqual(['ISSUE','CONSUME','RESTORE','EXPIRE'].sort());expect(await available(f)).toBe(0);
  });
  it.each([true,false])('serializes cancellation versus revocation (cancellation first=%s)',async first=>{
    const f=await fixture();choose(f);const saved=await book(f);const cancel=(scope:Scope)=>studentCancel(f,saved.body.data.booking.id,randomUUID(),'Family requested cancellation',scope),revoke=(scope:Scope)=>http('post',`make-up-credits/${f.credit.id}/revoke`,{idempotencyKey:randomUUID(),reason:'Administrator revocation'},scope);const [a,b]=first?await ordered(cancel,revoke):await ordered(revoke,cancel);expect(first?a:b).toMatchObject({value:{status:201}});expect(first?b:a).toMatchObject({value:{status:first?201:409}});expect(await available(f)).toBe(first?0:1);expect((await ledger(f)).length).toBe(first?4:3);
  });
  it.each([true,false])('serializes restoration and a fresh booking of the same credit (cancel first=%s)',async first=>{
    const f=await fixture(1);choose(f);const original=await book(f);const cancel=(scope:Scope)=>studentCancel(f,original.body.data.booking.id,randomUUID(),'Family requested cancellation',scope),confirm=(scope:Scope)=>book(f,randomUUID(),f.session.id,scope);const [a,b]=first?await ordered(cancel,confirm):await ordered(confirm,cancel);expect(first?a:b).toMatchObject({value:{status:201}});expect(first?b:a).toMatchObject({value:{status:first?201:409}});expect(await available(f)).toBe(first?0:1);await invariant(f);
  });
  it.each([true,false])('uses current timing under a reschedule/cancellation race (cancel first=%s)',async first=>{
    const f=await fixture();choose(f);await januarySession(f);const saved=await book(f);await clock('2030-01-09T10:00:00Z');const cancel=(scope:Scope)=>studentCancel(f,saved.body.data.booking.id,randomUUID(),'Family requested cancellation',scope),move=(scope:Scope)=>http('post',`class-sessions/${f.session.id}/reschedule`,{sessionDate:'2030-01-09',startTime:'11:00',endTime:'12:00'},scope);const [a,b]=first?await ordered(cancel,move):await ordered(move,cancel);expect(a).toMatchObject({value:{status:201}});expect(b).toMatchObject({value:{status:201}});expect((await detail(saved.body.data.booking.id).expect(200)).body.data.status).toBe(first?'CANCELLED_RESTORED':'CANCELLED_FORFEITED');expect(await available(f)).toBe(first?1:0);
  });
  it.each([true,false])('serializes provider session cancellation versus booking (cancel first=%s)',async first=>{
    const f=await fixture();choose(f);const cancel=(scope:Scope)=>providerCancel(f,randomUUID(),scope),confirm=(scope:Scope)=>book(f,randomUUID(),f.session.id,scope);const [a,b]=first?await ordered(cancel,confirm):await ordered(confirm,cancel);expect(a).toMatchObject({value:{status:201}});expect(b).toMatchObject({value:{status:first?409:201}});expect((await p.classSession.findUniqueOrThrow({where:{id:f.session.id}})).status).toBe('CANCELLED');expect(await p.$queryRaw`SELECT count(*)::int n FROM make_up_bookings WHERE organization_id=${f.org.id}::uuid AND status='CONFIRMED'`).toEqual([{n:0}]);
  });
  it('rolls back all session and credit changes when the second provider restoration fails',async()=>{
    const f=await fixture(),g=await extraCredit(f);choose(f);const one=await book(f),two=await book(g);expect(one.status).toBe(201);expect(two.status).toBe(201);const before=await p.classSession.findUniqueOrThrow({where:{id:f.session.id}}),key=randomUUID();const result=await providerCancel(f,key,{label:'c3_'+randomUUID(),failRestoreAt:2});expect(result.status).toBe(500);expect(result.body.error.message).toBe('Internal server error');expect(await p.classSession.findUniqueOrThrow({where:{id:f.session.id}})).toEqual(before);expect(await p.classSessionHistory.count({where:{classSessionId:f.session.id}})).toBe(0);for(const x of[f,g]){expect(await ledger(x)).toHaveLength(2);expect(await available(x)).toBe(0);}for(const id of[one.body.data.booking.id,two.body.data.booking.id])expect((await detail(id).expect(200)).body.data.status).toBe('CONFIRMED');expect((await providerCancel(f,key)).status).toBe(201);
  });
  it('rolls back an expired student restoration failure, retaining the source consumption',async()=>{
    const f=await fixture();choose(f);const saved=await book(f),key=randomUUID();await clock('2030-01-31T00:00:00Z');const r=await studentCancel(f,saved.body.data.booking.id,key,'Family requested cancellation',{label:'c3_'+randomUUID(),failAfterRestore:true});expect(r.status).toBe(500);expect(await ledger(f)).toHaveLength(2);expect((await detail(saved.body.data.booking.id).expect(200)).body.data.status).toBe('CONFIRMED');expect((await studentCancel(f,saved.body.data.booking.id,key)).status).toBe(201);
  });
  it.each(['COMPLETED','SUBMITTED'])('blocks new cancellation for %s attendance/session state',async mode=>{
    const f=await fixture();choose(f);const saved=await book(f);
    if(mode==='COMPLETED')await p.classSession.update({where:{id:f.session.id},data:{status:'COMPLETED'}});else await p.attendanceSheet.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,classSessionId:f.session.id,status:'SUBMITTED',submittedAt:new Date('2030-01-01'),rosterSnapshottedAt:new Date('2030-01-01')}});
    const metadata=(await detail(saved.body.data.booking.id).expect(200)).body.data.cancellation;expect(metadata).toMatchObject({studentCancellationAllowed:false,studentRefundEligible:false,providerRefundEligible:false});const r=await studentCancel(f,saved.body.data.booking.id);expect(r.status).toBe(409);expect(r.body.error.reasonCode).toBe(mode==='COMPLETED'?'COMPLETED_SESSION_CANCELLATION_FORBIDDEN':'ATTENDANCE_SUBMITTED');expect((await providerCancel(f)).status).toBe(409);expect(await ledger(f)).toHaveLength(2);expect((await p.classSession.findUniqueOrThrow({where:{id:f.session.id}})).status).toBe(mode==='COMPLETED'?'COMPLETED':'SCHEDULED');
  });
  it('retains current metadata and the original receipt after a later successful use of the restored credit',async()=>{
    const f=await fixture();choose(f);const saved=await book(f),key=randomUUID(),first=await studentCancel(f,saved.body.data.booking.id,key);expect(first.status).toBe(201);expect((await book(f)).status).toBe(201);const repeated=await studentCancel(f,saved.body.data.booking.id,key);expect(repeated.status).toBe(201);expect(repeated.body.data.cancellationEvent).toEqual(first.body.data.cancellationEvent);expect(repeated.body.data.cancellationOutcome).toEqual(first.body.data.cancellationOutcome);expect(await available(f)).toBe(0);
  });
  it('enforces tenant scope, request validation and production/local-admin boundaries',async()=>{
    const f=await fixture(),g=await fixture();choose(f);const saved=await book(f);choose(g);expect((await studentCancel(g,saved.body.data.booking.id)).status).toBe(404);choose(f);process.env.NODE_ENV='production';expect((await studentCancel(f,saved.body.data.booking.id)).status).toBe(403);expect((await providerCancel(f)).status).toBe(403);process.env.NODE_ENV='test';process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='false';expect((await studentCancel(f,saved.body.data.booking.id)).status).toBe(403);expect((await providerCancel(f)).status).toBe(403);process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
    for(const payload of [{cancellationReason:'',cancellationSource:'STUDENT_REQUEST',idempotencyKey:randomUUID()},{cancellationReason:'Valid',cancellationSource:'OTHER',idempotencyKey:randomUUID()},{cancellationReason:'Valid',cancellationSource:'STUDENT_REQUEST',idempotencyKey:'invalid'},{cancellationReason:'Valid',cancellationSource:'STUDENT_REQUEST',idempotencyKey:randomUUID(),actorId:randomUUID()}])expect((await http('post',`make-up-bookings/${saved.body.data.booking.id}/cancel`,payload)).status).toBe(400);
    expect((await http('post',`class-sessions/${f.session.id}/cancel`,{reason:'Invalid key',idempotencyKey:null})).status).toBe(400);expect(await ledger(f)).toHaveLength(2);
  });
  it('rejects provider session key reuse with different semantics and supports a server-derived retry key',async()=>{
    const f=await fixture();choose(f);await book(f);const key=randomUUID();expect((await providerCancel(f,key)).status).toBe(201);const different=await http('post',`class-sessions/${f.session.id}/cancel`,{reason:'Changed provider reason',idempotencyKey:key});expect(different.status).toBe(409);expect(different.body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
    const g=await fixture();choose(g);await book(g);const request=()=>http('post',`class-sessions/${g.session.id}/cancel`,{reason:'Provider cancelled without a client key'});expect((await request()).status).toBe(201);expect((await request()).body.makeUpCancellation.duplicate).toBe(true);expect(await p.classSessionHistory.count({where:{classSessionId:g.session.id}})).toBe(1);
  });
  it('handles multiple source groups and mixed original expirations in one provider transaction',async()=>{
    const f=await fixture();choose(f);await clock('2030-01-15T00:00:00Z');const source=await p.classGroup.create({data:{organizationId:f.org.id,instructorId:f.session.instructorId,name:'Second credit source'}}),g=await extraCredit({...f,source});
    await p.$executeRaw`INSERT INTO class_group_make_up_compatibilities(id,organization_id,source_class_group_id,destination_class_group_id) VALUES(${randomUUID()}::uuid,${f.org.id}::uuid,${source.id}::uuid,${f.dest.id}::uuid)`;
    expect((await book(f)).status).toBe(201);expect((await book(g)).status).toBe(201);const enrollments=await p.enrollment.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}});await clock('2030-02-01T00:00:00Z');const response=await providerCancel(f);expect(response.status).toBe(201);expect(response.body.makeUpCancellation.eventIds).toHaveLength(2);expect(await available(f)).toBe(0);expect(await available(g)).toBe(1);expect((await ledger(f)).map(t=>String(t.transactionType)).sort()).toEqual(['ISSUE','CONSUME','RESTORE','EXPIRE'].sort());expect((await ledger(g)).map(t=>String(t.transactionType)).sort()).toEqual(['ISSUE','CONSUME','RESTORE'].sort());expect(await p.enrollment.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}})).toEqual(enrollments);
  });
  it('releases the seat without modifying draft attendance, sessions or enrollment history',async()=>{
    const f=await fixture(1),g=await extraCredit(f);choose(f);const saved=await book(f);expect(saved.status).toBe(201);const sheet=await p.attendanceSheet.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,classSessionId:f.session.id,rosterSnapshottedAt:new Date('2030-01-01')}}),session=await p.classSession.findUniqueOrThrow({where:{id:f.session.id}}),enrollments=await p.enrollment.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}}),records=await p.attendanceRecord.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}}),events=await p.attendanceEvent.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}});
    expect((await studentCancel(f,saved.body.data.booking.id)).status).toBe(201);expect((await book(g)).status).toBe(201);await invariant(f);expect(await p.classSession.findUniqueOrThrow({where:{id:f.session.id}})).toEqual(session);expect(await p.attendanceSheet.findUniqueOrThrow({where:{id:sheet.id}})).toEqual(sheet);expect(await p.enrollment.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}})).toEqual(enrollments);expect(await p.attendanceRecord.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}})).toEqual(records);expect(await p.attendanceEvent.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}})).toEqual(events);expect((await providerCancel(f)).status).toBe(409);
  });
});
