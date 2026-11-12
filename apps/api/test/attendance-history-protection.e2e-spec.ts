import 'reflect-metadata';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { confirmMakeUpBooking } from '../src/bookings/make-up-booking.domain';
import { attendanceFixture } from './helpers/make-up-attendance-fixture';

describe('Make-up attendance history protection (isolated PG17, retained audit fixtures)',()=>{
 let p:PrismaClient,app:INestApplication;
 const oldSlug=process.env.DEMO_ORGANIZATION_SLUG,oldFlag=process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;
 beforeAll(async()=>{
  const db=process.env.ATTENDANCE_PROTECTION_TEST_DATABASE;
  if(!db?.startsWith('activityos_stage7c6r_test_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('Explicit isolated history-protection database required');
  p=new PrismaClient();const [i]=await p.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;
  if(i.db!==db||i.version!=='17.11')throw Error('Wrong test database');
  process.env.MAKE_UP_BOOKING_ADMIN_ENABLED='true';
  const m=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaService).useValue(p).compile();app=m.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();
 });
 afterAll(async()=>{if(oldSlug===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=oldSlug;if(oldFlag===undefined)delete process.env.MAKE_UP_BOOKING_ADMIN_ENABLED;else process.env.MAKE_UP_BOOKING_ADMIN_ENABLED=oldFlag;await app?.close();await p?.$disconnect();});
 async function subject(){const f=await attendanceFixture(p);process.env.DEMO_ORGANIZATION_SLUG=f.org.slug;const b=await p.$transaction(tx=>confirmMakeUpBooking(tx,f.org.id,{creditId:f.credit.id,sessionId:f.session.id,compatibilityId:f.compatibilityId,idempotencyKey:randomUUID()}));const sheet=await p.attendanceSheet.create({data:{organizationId:f.org.id,classGroupId:f.dest.id,classSessionId:f.session.id,rosterSnapshottedAt:new Date()}});return{...f,sheet,booking:b.event.booking_id};}
 const rolledBack=Symbol('rollback role/grants/fixtures');
 async function sandbox(run:(tx:Prisma.TransactionClient)=>Promise<void>){try{await p.$transaction(async tx=>{await run(tx);throw rolledBack;},{timeout:20000});}catch(e){if(e!==rolledBack)throw e;}}
 async function denied(tx:Prisma.TransactionClient,sql:Prisma.Sql,code:string){await tx.$executeRawUnsafe('SAVEPOINT protection_check');let failure:unknown;try{await tx.$executeRaw(sql);}catch(e){failure=e;}await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT protection_check');await tx.$executeRawUnsafe('RELEASE SAVEPOINT protection_check');expect(failure).toMatchObject({code:'P2010',meta:{code}});}
 it.each(['runtime','owner','superuser'] as const)('retains inserts/draft edits and rejects history erasure for %s',async kind=>{
  const f=await subject(),id=randomUUID(),event=randomUUID();
  const before=await p.$queryRaw`SELECT id FROM make_up_attendance_records WHERE attendance_sheet_id=${f.sheet.id}::uuid`;
  await sandbox(async tx=>{
   if(kind!=='superuser'){
    const role='c6r_'+kind+'_'+randomUUID().replaceAll('-','');
    await tx.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await tx.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
    await tx.$executeRawUnsafe(`GRANT UPDATE ON attendance_sheets TO ${role}`);
    await tx.$executeRawUnsafe(`GRANT INSERT,UPDATE,DELETE,TRUNCATE ON make_up_attendance_records,make_up_attendance_events TO ${role}`);
    if(kind==='owner'){
     await tx.$executeRawUnsafe(`ALTER TABLE make_up_attendance_records OWNER TO ${role}`);await tx.$executeRawUnsafe(`ALTER TABLE make_up_attendance_events OWNER TO ${role}`);
    }
    await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
   }
   const [role]=await tx.$queryRaw<Array<{superuser:boolean}>>`SELECT rolsuper superuser FROM pg_roles WHERE rolname=current_user`;expect(role.superuser).toBe(kind==='superuser');
   await tx.$executeRaw`INSERT INTO make_up_attendance_records(id,organization_id,attendance_sheet_id,class_session_id,class_group_id,student_id,booking_id) VALUES(${id}::uuid,${f.org.id}::uuid,${f.sheet.id}::uuid,${f.session.id}::uuid,${f.dest.id}::uuid,${f.student.id}::uuid,${f.booking}::uuid)`;
   await tx.$executeRaw`INSERT INTO make_up_attendance_events(id,organization_id,attendance_sheet_id,attendance_record_id,event_type) VALUES(${event}::uuid,${f.org.id}::uuid,${f.sheet.id}::uuid,${id}::uuid,'INITIALIZED')`;
   await tx.$executeRaw`UPDATE make_up_attendance_records SET status='PRESENT' WHERE id=${id}::uuid`;
   await denied(tx,Prisma.sql`DELETE FROM make_up_attendance_events WHERE id=${event}::uuid`,'55000');
   await denied(tx,Prisma.sql`UPDATE make_up_attendance_events SET event_type='MARKED' WHERE id=${event}::uuid`,'55000');
   await denied(tx,Prisma.sql`DELETE FROM make_up_attendance_records WHERE id=${id}::uuid`,'23514');
   await denied(tx,Prisma.sql`UPDATE make_up_attendance_records SET student_id=${randomUUID()}::uuid WHERE id=${id}::uuid`,'23514');
   await tx.$executeRaw`INSERT INTO make_up_attendance_events(id,organization_id,attendance_sheet_id,attendance_record_id,event_type,previous_status,new_status) VALUES(${randomUUID()}::uuid,${f.org.id}::uuid,${f.sheet.id}::uuid,${id}::uuid,'SUBMITTED','PRESENT','PRESENT')`;
   await tx.$executeRaw`UPDATE attendance_sheets SET status='SUBMITTED',submitted_at=clock_timestamp(),revision=revision+1 WHERE id=${f.sheet.id}::uuid`;
   await denied(tx,Prisma.sql`UPDATE make_up_attendance_records SET status='ABSENT' WHERE id=${id}::uuid`,'23514');
   await denied(tx,Prisma.sql`INSERT INTO make_up_attendance_events(id,organization_id,attendance_sheet_id,attendance_record_id,event_type) VALUES(${randomUUID()}::uuid,${f.org.id}::uuid,${f.sheet.id}::uuid,${id}::uuid,'MARKED')`,'23514');
   // PostgreSQL rejects a referenced table before BEFORE TRUNCATE triggers unless its dependents are included.
   await denied(tx,Prisma.sql`TRUNCATE make_up_attendance_records`,'0A000');
   for(const sql of [Prisma.sql`TRUNCATE make_up_attendance_events`,Prisma.sql`TRUNCATE make_up_attendance_events,make_up_attendance_records`,Prisma.sql`TRUNCATE make_up_attendance_records CASCADE`,Prisma.sql`TRUNCATE make_up_attendance_events CASCADE`])await denied(tx,sql,'55000');
   const [rows]=await tx.$queryRaw<Array<{n:bigint}>>`SELECT count(*) n FROM make_up_attendance_records WHERE id=${id}::uuid`;expect(Number(rows.n)).toBe(1);
  });
  expect(await p.$queryRaw`SELECT id FROM make_up_attendance_records WHERE attendance_sheet_id=${f.sheet.id}::uuid`).toEqual(before);
 });
 it('retains ordinary API initialize, mark and submit behavior without ledger changes',async()=>{
  const f=await attendanceFixture(p);process.env.DEMO_ORGANIZATION_SLUG=f.org.slug;await p.$transaction(tx=>confirmMakeUpBooking(tx,f.org.id,{creditId:f.credit.id,sessionId:f.session.id,compatibilityId:f.compatibilityId,idempotencyKey:randomUUID()}));const ledger=await p.$queryRaw`SELECT to_jsonb(t) FROM credit_transactions t WHERE organization_id=${f.org.id}::uuid ORDER BY id`;
  const url=`/api/v1/class-sessions/${f.session.id}/attendance`;const initial=(await request(app.getHttpServer()).post(url+'/initialize').send({}).expect(201)).body.data;
  const saved=(await request(app.getHttpServer()).patch(url).send({expectedRevision:initial.sheet.revision,rosterVersion:initial.rosterVersion,updates:initial.records.map((r:{id:string})=>({recordId:r.id,status:'PRESENT'}))}).expect(200)).body.data;
  const done=await request(app.getHttpServer()).post(url+'/submit').send({expectedRevision:saved.sheet.revision,rosterVersion:saved.rosterVersion}).expect(201);expect(done.body.data.sheet.status).toBe('SUBMITTED');expect(await p.$queryRaw`SELECT to_jsonb(t) FROM credit_transactions t WHERE organization_id=${f.org.id}::uuid ORDER BY id`).toEqual(ledger);
 });
 it('marks both new guards ALWAYS while preserving old row and event guards',async()=>{const guards=await p.$queryRaw<Array<{name:string;mode:string}>>`SELECT tgname name,tgenabled::text mode FROM pg_trigger WHERE tgname IN ('make_up_attendance_records_no_truncate','make_up_attendance_events_no_truncate','makeup_attendance_guard','makeup_attendance_events_immutable','attendance_events_no_truncate') ORDER BY tgname`;expect(guards).toHaveLength(5);expect(guards.filter(g=>g.name.startsWith('make_up_attendance_')).every(g=>g.mode==='A')).toBe(true);expect(guards.filter(g=>!g.name.startsWith('make_up_attendance_')).every(g=>g.mode==='O')).toBe(true);});
 it('enforces installed guards in replication role without claiming protection from administrative removal',async()=>{await sandbox(async tx=>{await tx.$executeRawUnsafe("SET LOCAL session_replication_role='replica'");await denied(tx,Prisma.sql`TRUNCATE make_up_attendance_events`,'55000');await denied(tx,Prisma.sql`TRUNCATE make_up_attendance_records CASCADE`,'55000');});});
});
