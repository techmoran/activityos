import 'reflect-metadata';
import { PrismaClient, Prisma } from '@prisma/client';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ClassSessionsService } from '../src/class-sessions/class-sessions.service';
import { MakeUpBookingsService } from '../src/bookings/make-up-bookings.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { confirmMakeUpBooking } from '../src/bookings/make-up-booking.domain';

describe('Stage7C.4 unified historical roster (isolated PostgreSQL17)', () => {
 let p: PrismaClient, app: INestApplication;
 function latch(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {resolve,promise};}
 type Scope={label:string;acquired?:ReturnType<typeof latch>;release?:ReturnType<typeof latch>;pid?:number;failSubmission?:boolean};
 const scopes=new AsyncLocalStorage<Scope>();
 const oldSlug=process.env.DEMO_ORGANIZATION_SLUG, oldAdmin=process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;
 beforeAll(async()=>{
  const db=process.env.CREDIT_TEST_DATABASE;
  if(!db?.startsWith('activityos_stage7b1_test_stage7b2_stage7b3_c1_4_') || new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`) throw Error('Dedicated C4 database required');
  p=new PrismaClient(); const [identity]=await p.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;
  if(identity.db!==db || identity.version!=='17.11') throw Error('Unexpected isolated database');
  process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
  const guarded=new Proxy(p,{get(target,key){if(key!=='$transaction')return Reflect.get(target,key);return async(work:(tx:Prisma.TransactionClient)=>Promise<unknown>,options:object={})=>target.$transaction(async tx=>{
    const scope=scopes.getStore();if(scope){await tx.$executeRawUnsafe(`SET LOCAL application_name='${scope.label}'`);const [pid]=await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() pid`;scope.pid=pid.pid;}
    let held=false;const wrapped=new Proxy(tx,{get(client,key){if(key!=='$queryRaw'&&key!=='$executeRaw')return Reflect.get(client,key);return async(...args:Parameters<typeof tx.$queryRaw>)=>{
      const query=Array.isArray(args[0])?args[0].join(' '):String(args[0]);
      const value=key==='$queryRaw'?await client.$queryRaw(...args):await client.$executeRaw(...args);
      if(scope?.failSubmission&&query.includes('INSERT INTO make_up_attendance_events')&&args.includes('SUBMITTED'))throw Error('Injected submission failure');
      if(!held&&scope?.acquired&&/FROM\s+"?organizations"?/i.test(query)&&query.includes('FOR UPDATE')){held=true;scope.acquired.resolve();await scope.release!.promise;}
      return value;
    };}});return work(wrapped);
  },{...options,timeout:15000});}});
  const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaService).useValue(guarded).compile();
  app=module.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();
 });
 afterAll(async()=>{if(oldSlug===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=oldSlug;if(oldAdmin===undefined)delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;else process.env.MAKE_UP_BOOKING_ADMIN_ENABLED=oldAdmin;await p?.$executeRawUnsafe('CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$');await app?.close();await p?.$disconnect();});
 async function clock(at:string){if(!/^20[0-9TZ:.\-]+$/.test(at))throw Error('Invalid clock');await p.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '${at}'::timestamptz $$`);}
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
 const choose=(f:Fixture)=>{process.env.DEMO_ORGANIZATION_SLUG=f.org.slug;};
 const url=(f:Fixture)=>`/api/v1/class-sessions/${f.session.id}/attendance`;
 const get=(f:Fixture)=>request(app.getHttpServer()).get(url(f));
 const init=(f:Fixture)=>request(app.getHttpServer()).post(url(f)+'/initialize').send({});
 const save=(f:Fixture,s:any,status='PRESENT')=>request(app.getHttpServer()).patch(url(f)).send({expectedRevision:s.sheet.revision,rosterVersion:s.rosterVersion,updates:s.records.map((r:any)=>({recordId:r.id,status}))});
 const submit=(f:Fixture,s:any)=>request(app.getHttpServer()).post(url(f)+'/submit').send({expectedRevision:s.sheet.revision,rosterVersion:s.rosterVersion});
 async function book(f:Fixture){return p.$transaction(tx=>confirmMakeUpBooking(tx,f.org.id,{creditId:f.credit.id,sessionId:f.session.id,compatibilityId:f.compatibilityId,idempotencyKey:randomUUID()}));}
 async function regular(f:Fixture){const student=await p.student.create({data:{organizationId:f.org.id,firstName:'Regular',lastName:'Student'}});const enrollment=await p.enrollment.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,studentId:student.id,enrolledAt:new Date('2020-01-01')}});return {student,enrollment};}
 async function replace(f:Fixture,e:{studentId:string;id:string}){await p.enrollment.update({where:{id:e.id},data:{status:'INACTIVE',endedAt:new Date('2029-01-01'),endReason:'DEACTIVATED'}});return p.enrollment.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,studentId:e.studentId,enrolledAt:new Date('2029-01-02')}});}
 const ledger=(f:Fixture)=>p.creditTransaction.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}});
 it('GET is read-only and regular-only saved identities stay exact',async()=>{const f=await fixture();choose(f);const r=await regular(f);expect((await get(f)).body.data.initialized).toBe(false);expect(await p.attendanceSheet.count({where:{classSessionId:f.session.id}})).toBe(0);const response=await init(f);expect(response.status).toBe(201);expect(response.body.data.records).toEqual([expect.objectContaining({enrollmentId:r.enrollment.id,participantKey:'REGULAR_ENROLLMENT:'+r.enrollment.id})]);const saved=await save(f,response.body.data);expect(saved.status).toBe(200);expect((await submit(f,saved.body.data)).status).toBe(201);});
 it('resolves B when A was replaced before initialization',async()=>{const f=await fixture();choose(f);const r=await regular(f);const b=await replace(f,r.enrollment);const response=await init(f);expect(response.status).toBe(201);expect(response.body.data.records[0].enrollmentId).toBe(b.id);});
 it('saved A is never replaced by B; draft writes and submission return sanitized409',async()=>{const f=await fixture();choose(f);const r=await regular(f);const first=(await init(f)).body.data;const before=await p.attendanceRecord.findMany({where:{attendanceSheetId:first.sheet.id}});await replace(f,r.enrollment);const view=(await get(f)).body.data;expect(view.rosterConflicts[0].reasonCode).toBe('HISTORICAL_ENROLLMENT_CONFLICT');for(const res of [await save(f,first),await submit(f,first),await init(f)]){expect(res.status).toBe(409);expect(res.body.error.reasonCode).toBe('HISTORICAL_ROSTER_CONFLICT');expect(JSON.stringify(res.body)).not.toMatch(/SELECT|INSERT|prisma|constraint/i);}expect(await p.attendanceRecord.findMany({where:{attendanceSheetId:first.sheet.id}})).toEqual(before);});
 it('submitted A remains readable and unchanged after eligibility changes',async()=>{const f=await fixture();choose(f);const r=await regular(f);const marked=await save(f,(await init(f)).body.data);expect((await submit(f,marked.body.data)).status).toBe(201);const before=(await get(f)).body.data;await replace(f,r.enrollment);const after=(await get(f)).body.data;expect(after.records).toEqual(before.records);expect(after.sheet).toEqual(before.sheet);expect(after.rosterConflicts).toEqual([]);expect((await save(f,after)).status).toBe(409);});
 it('mixed roster marks and atomically submits without touching enrollments or credit ledger',async()=>{const f=await fixture();choose(f);await regular(f);await book(f);const before=await ledger(f),enrollments=await p.enrollment.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}});const first=(await init(f)).body.data;expect(first.participationCounts).toEqual({regular:1,makeUp:1});expect(first.records.find((r:any)=>r.participantType==='MAKE_UP_BOOKING')).toMatchObject({enrollmentId:null,participantKey:expect.stringMatching(/^MAKE_UP_BOOKING:/)});expect((await submit(f,first)).status).toBe(400);const saved=await save(f,first);expect(saved.status).toBe(200);const done=await submit(f,saved.body.data);expect(done.status).toBe(201);expect(done.body.data.sheet.status).toBe('SUBMITTED');expect((await submit(f,done.body.data)).status).toBe(409);expect(await ledger(f)).toEqual(before);expect(await p.enrollment.findMany({where:{organizationId:f.org.id},orderBy:{id:'asc'}})).toEqual(enrollments);const [event]=await p.$queryRaw<Array<{n:bigint}>>`SELECT count(*) n FROM make_up_attendance_events WHERE attendance_sheet_id=${first.sheet.id}::uuid AND event_type='SUBMITTED'`;expect(Number(event.n)).toBe(1);await expect(p.$executeRaw`UPDATE make_up_attendance_events SET event_type='MARKED' WHERE attendance_sheet_id=${first.sheet.id}::uuid`).rejects.toThrow();await expect(p.$executeRaw`UPDATE make_up_attendance_records SET status='ABSENT' WHERE attendance_sheet_id=${first.sheet.id}::uuid`).rejects.toThrow();});
 it('stale revision and stale roster tokens reject writes without losing marks',async()=>{const f=await fixture();choose(f);await book(f);const first=(await init(f)).body.data;const saved=await save(f,first);expect(saved.status).toBe(200);expect((await save(f,first,'ABSENT')).status).toBe(409);expect((await submit(f,first)).status).toBe(409);expect((await get(f)).body.data.records[0].status).toBe('PRESENT');});
 it('new booking after workspace load requires explicit roster synchronization',async()=>{const f=await fixture();choose(f);const first=(await init(f)).body.data;await book(f);expect((await submit(f,first)).status).toBe(409);expect((await get(f)).body.data.rosterChanged).toBe(true);const synced=await init(f);expect(synced.status).toBe(201);expect(synced.body.data.participationCounts.makeUp).toBe(1);});
 it('cancelled booking is removed only by explicit sync; marks and removal event remain',async()=>{const f=await fixture();choose(f);const b=await book(f);const first=(await init(f)).body.data;const marked=(await save(f,first)).body.data;const c=await request(app.getHttpServer()).post('/api/v1/make-up-bookings/'+b.event.booking_id+'/cancel').send({cancellationSource:'STUDENT_REQUEST',cancellationReason:'Synthetic cancellation',idempotencyKey:randomUUID()});expect(c.status).toBe(201);expect((await submit(f,marked)).status).toBe(409);const synced=(await init(f)).body.data;expect(synced.records).toHaveLength(0);expect(synced.inactiveMakeUpRecords[0]).toMatchObject({status:'PRESENT',active:false});expect((await submit(f,synced)).status).toBe(201);});
 it('production denies new make-up attendance mutations, preserving sheet and ledger',async()=>{const f=await fixture();choose(f);await book(f);const before=await ledger(f),mode=process.env.NODE_ENV;try{process.env.NODE_ENV='production';expect((await init(f)).status).toBe(403);}finally{process.env.NODE_ENV=mode;}expect(await p.attendanceSheet.count({where:{classSessionId:f.session.id}})).toBe(0);expect(await ledger(f)).toEqual(before);});
 it('cross-tenant record updates cannot reach another sheet',async()=>{const f=await fixture(),g=await fixture();choose(f);await book(f);const first=(await init(f)).body.data;choose(g);await book(g);const other=(await init(g)).body.data;const r=await request(app.getHttpServer()).patch(url(g)).send({expectedRevision:other.sheet.revision,rosterVersion:other.rosterVersion,updates:[{recordId:first.records[0].id,status:'PRESENT'}]});expect(r.status).toBe(400);expect((await get(g)).body.data.records[0].status).toBe(null);});
 it('duplicate regular/make-up participation is blocked without fake enrollment repair',async()=>{const f=await fixture();choose(f);await book(f);await p.enrollment.create({data:{organizationId:f.org.id,studentId:f.student.id,classGroupId:f.dest.id,enrolledAt:new Date('2020-01-01')}});expect((await init(f)).status).toBe(409);expect(await p.attendanceSheet.count({where:{classSessionId:f.session.id}})).toBe(0);});
 async function ordered(first:()=>Promise<unknown>,second:()=>Promise<unknown>){
  const a:Scope={label:'c4_'+randomUUID(),acquired:latch(),release:latch()},b:Scope={label:'c4_'+randomUUID()};
  const one=scopes.run(a,first).then(value=>({value,error:null}),error=>({value:null,error}));await a.acquired!.promise;
  const two=scopes.run(b,second).then(value=>({value,error:null}),error=>({value:null,error}));
  try{const deadline=Date.now()+5000;let blocked=false;while(Date.now()<deadline){const [r]=await p.$queryRaw<Array<{blocked:boolean}>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=${b.label} AND ${a.pid!}::int=ANY(pg_blocking_pids(pid))) blocked`;if(r.blocked){blocked=true;break;}await new Promise<void>(r=>setImmediate(r));}expect(blocked).toBe(true);}finally{a.release!.resolve();}
  return Promise.all([one,two]);
 }
 it.each([true,false])('serializes cancellation/submission with real lock waits; submitFirst=%s',async submitFirst=>{
  const f=await fixture();choose(f);const b=await book(f);const marked=(await save(f,(await init(f)).body.data)).body.data;
  const submitting=()=>app.get(ClassSessionsService).submitAttendance(f.session.id,{expectedRevision:marked.sheet.revision,rosterVersion:marked.rosterVersion},true);
  const cancelling=()=>app.get(MakeUpBookingsService).cancel(b.event.booking_id,{cancellationSource:'STUDENT_REQUEST',cancellationReason:'Synthetic cancellation',idempotencyKey:randomUUID()});
  const [first,second]=await ordered(submitFirst?submitting:cancelling,submitFirst?cancelling:submitting);
  expect(first.error).toBe(null);expect(second.error?.getStatus()).toBe(409);
  const view=(await get(f)).body.data;expect(view.sheet.status).toBe(submitFirst?'SUBMITTED':'DRAFT');
 });
 it.each([true,false])('serializes transfer/submission without rewriting exact enrollment; submitFirst=%s',async submitFirst=>{
  const f=await fixture();choose(f);const r=await regular(f);const marked=(await save(f,(await init(f)).body.data)).body.data;
  const submitting=()=>app.get(ClassSessionsService).submitAttendance(f.session.id,{expectedRevision:marked.sheet.revision,rosterVersion:marked.rosterVersion},true);
  const transferring=()=>app.get(EnrollmentsService).transfer(r.enrollment.id,{destinationClassGroupId:f.source.id});
  const [first,second]=await ordered(submitFirst?submitting:transferring,submitFirst?transferring:submitting);
  expect(first.error).toBe(null);expect(second.error?.getStatus()??null).toBe(submitFirst?null:409);
  const view=(await get(f)).body.data;expect(view.sheet.status).toBe(submitFirst?'SUBMITTED':'DRAFT');expect(view.records[0].enrollmentId).toBe(r.enrollment.id);
 });
 it('rolls back audit insertion and sheet state after injected submission failure',async()=>{
  const f=await fixture();choose(f);await book(f);const marked=(await save(f,(await init(f)).body.data)).body.data;
  const before=await ledger(f);const [events]=await p.$queryRaw<Array<{n:bigint}>>`SELECT count(*) n FROM make_up_attendance_events WHERE attendance_sheet_id=${marked.sheet.id}::uuid`;
  await expect(scopes.run({label:'c4_'+randomUUID(),failSubmission:true},()=>app.get(ClassSessionsService).submitAttendance(f.session.id,{expectedRevision:marked.sheet.revision,rosterVersion:marked.rosterVersion},true))).rejects.toThrow('Injected submission failure');
  const after=(await get(f)).body.data;expect(after.sheet).toEqual(marked.sheet);expect(after.records).toEqual(marked.records);expect(await ledger(f)).toEqual(before);const [now]=await p.$queryRaw<Array<{n:bigint}>>`SELECT count(*) n FROM make_up_attendance_events WHERE attendance_sheet_id=${marked.sheet.id}::uuid`;expect(now.n).toBe(events.n);
 });
 it('forbids cancellation, rescheduling and new bookings after submitted attendance',async()=>{
  const f=await fixture();choose(f);await book(f);const marked=(await save(f,(await init(f)).body.data)).body.data;expect((await submit(f,marked)).status).toBe(201);
  const cancel=await request(app.getHttpServer()).post('/api/v1/class-sessions/'+f.session.id+'/cancel').send({reason:'Synthetic cancellation'});expect(cancel.status).toBe(409);
  const move=await request(app.getHttpServer()).post('/api/v1/class-sessions/'+f.session.id+'/reschedule').send({sessionDate:'2030-02-11',startTime:'10:00',endTime:'11:00'});expect(move.status).toBe(409);
  // Existing receipt retries remain idempotent; new commands cannot change the snapshot.
  await expect(book(f)).rejects.toThrow('submitted attendance roster');
 });

 it.each(['PRESENT','ABSENT','LATE','EXCUSED'])('supports make-up status %s without credit side effects',async status=>{const f=await fixture();choose(f);await book(f);const before=await ledger(f);const first=(await init(f)).body.data;const saved=await save(f,first,status);expect(saved.status).toBe(200);expect(saved.body.data.records[0].status).toBe(status);expect((await submit(f,saved.body.data)).status).toBe(201);expect(await ledger(f)).toEqual(before);});
 it('excludes a booking cancelled before initialization',async()=>{const f=await fixture();choose(f);const b=await book(f);expect((await request(app.getHttpServer()).post('/api/v1/make-up-bookings/'+b.event.booking_id+'/cancel').send({cancellationSource:'STUDENT_REQUEST',cancellationReason:'Synthetic cancellation',idempotencyKey:randomUUID()})).status).toBe(201);const view=(await init(f)).body.data;expect(view.records).toHaveLength(0);});
 it('uses canonical booking identity after permitted pre-attendance rescheduling',async()=>{const f=await fixture();choose(f);const b=await book(f);const moved=await request(app.getHttpServer()).post('/api/v1/class-sessions/'+f.session.id+'/reschedule').send({sessionDate:'2030-02-11',startTime:'10:00',endTime:'11:00'});expect(moved.status).toBe(201);const replacement=await p.classSession.findFirstOrThrow({where:{rescheduledFromSessionId:f.session.id}});f.session=replacement;const view=(await init(f)).body.data;expect(view.records[0].participantKey).toBe('MAKE_UP_BOOKING:'+b.event.booking_id);expect(view.records[0].bookingId).toBe(b.event.booking_id);expect(view.session.id).toBe(replacement.id);});
 it('database rejects cross-tenant booking sources and a regular/make-up duplicate',async()=>{const f=await fixture(),g=await fixture();choose(f);await book(f);const view=(await init(f)).body.data;const r=view.records[0];choose(g);await book(g);const other=(await init(g)).body.data;
  await expect(p.$executeRaw`INSERT INTO make_up_attendance_records(id,organization_id,attendance_sheet_id,class_session_id,class_group_id,student_id,booking_id) VALUES(${randomUUID()}::uuid,${g.org.id}::uuid,${other.sheet.id}::uuid,${g.session.id}::uuid,${g.dest.id}::uuid,${r.studentId}::uuid,${r.bookingId}::uuid)`).rejects.toThrow();
  const enrollment=await p.enrollment.create({data:{organizationId:f.org.id,studentId:f.student.id,classGroupId:f.dest.id,enrolledAt:new Date('2020-01-01')}});
  await expect(p.attendanceRecord.create({data:{organizationId:f.org.id,attendanceSheetId:view.sheet.id,classSessionId:f.session.id,classGroupId:f.dest.id,studentId:f.student.id,enrollmentId:enrollment.id}})).rejects.toThrow();
 });
 it('make-up draft saves and submission remain forbidden in production',async()=>{const f=await fixture();choose(f);await book(f);const first=(await init(f)).body.data;const mode=process.env.NODE_ENV;try{process.env.NODE_ENV='production';expect((await save(f,first)).status).toBe(403);expect((await submit(f,first)).status).toBe(403);}finally{process.env.NODE_ENV=mode;}expect((await get(f)).body.data.records[0].status).toBeNull();});
 it('official regular report totals remain separate from make-up counts',async()=>{const f=await fixture();choose(f);await regular(f);await book(f);const marked=(await save(f,(await init(f)).body.data)).body.data;expect((await submit(f,marked)).status).toBe(201);
  // Future submitted sessions are not official, for either participant scope.
  const response=await request(app.getHttpServer()).get('/api/v1/attendance/reports/summary').query({fromDate:'2030-02-01',toDate:'2030-02-28'});
  expect(response.status).toBe(200);expect(response.body.data.regularAttendanceScope).toBe('REGULAR_ENROLLMENT');expect(response.body.data.totalAttendanceRecords).toBe(0);expect(response.body.data.makeUpAttendance).toMatchObject({scope:'MAKE_UP_BOOKING',totalAttendanceRecords:0});
 });

 it('submitted regular-only sheets are excluded from eligibility and reject new booking commands',async()=>{const f=await fixture();choose(f);const first=(await init(f)).body.data;expect((await submit(f,first)).status).toBe(201);const before=await ledger(f);
  const eligible=await request(app.getHttpServer()).get('/api/v1/make-up-bookings/eligible-sessions').query({studentId:f.student.id,creditId:f.credit.id,fromDate:'2030-02-01',toDate:'2030-02-28'});expect(eligible.status).toBe(200);expect(eligible.body.data).toEqual([]);
  const created=await request(app.getHttpServer()).post('/api/v1/make-up-bookings').send({studentId:f.student.id,creditId:f.credit.id,destinationSessionId:f.session.id,idempotencyKey:randomUUID()});expect(created.status).toBe(409);expect(created.body.error.reasonCode).toBe('ATTENDANCE_SUBMITTED');expect(await ledger(f)).toEqual(before);
 });

});
