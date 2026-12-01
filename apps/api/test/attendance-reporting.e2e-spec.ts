import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AttendanceReportingService } from '../src/attendance/attendance-reporting.service';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

describe('Stage 6C read-only attendance reports (isolated PostgreSQL, retained fixtures)', () => {
  let app: INestApplication, prisma: PrismaService;
  const oldSlug = process.env.DEMO_ORGANIZATION_SLUG;
  beforeAll(async () => {
    const expected = process.env.ATTENDANCE_REPORTING_TEST_DATABASE;
    if (!expected?.startsWith('activityos_stage6c_test_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${expected}`) throw new Error('Explicit isolated Stage 6C database required; no fixtures created.');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, exceptionFactory: (errors) => new BadRequestException({ message: 'Validation failed', fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')])) }) }));
    app.useGlobalFilters(new HttpExceptionFilter()); await app.init(); prisma = app.get(PrismaService);
    const [identity] = await prisma.$queryRaw<Array<{ db: string; version: string }>>`SELECT current_database() db,current_setting('server_version') version`;
    if (identity.db !== expected || !identity.version.startsWith('17.')) throw new Error('Unexpected database identity; no fixtures created.');
  });
  afterAll(async () => { if (oldSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG; else process.env.DEMO_ORGANIZATION_SLUG = oldSlug; await app?.close(); });
  async function fixture(zone = 'America/Los_Angeles') {
    const org = await prisma.organization.create({ data: { name: 'Synthetic Reporting Academy', slug: `stage6c-${randomUUID()}`, timezone: zone } }); process.env.DEMO_ORGANIZATION_SLUG = org.slug;
    const instructor = await prisma.instructor.create({ data: { organizationId: org.id, firstName: 'Maya', lastName: 'Teacher' } });
    const group = await prisma.classGroup.create({ data: { organizationId: org.id, instructorId: instructor.id, name: 'Synthetic Group' } });
    return { org, instructor, group };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  async function session(f: Fixture, options: { marks?: Array<'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED' | null>; sheet?: 'DRAFT' | 'SUBMITTED'; cancelled?: boolean; starts?: string; ends?: string; groupId?: string } = {}) {
    const groupId = options.groupId ?? f.group.id;
    const starts = options.starts ?? '2024-01-08T18:00:00Z', ends = options.ends ?? new Date(Date.parse(starts)+3600000).toISOString();
    const s = await prisma.classSession.create({ data: { organizationId: f.org.id, classGroupId: groupId, instructorId: f.instructor.id, sessionDate: new Date(starts.slice(0,10)), startTime: '10:00', endTime: '11:00', timeZone: 'America/Los_Angeles', startsAt: new Date(starts), endsAt: new Date(ends), status: options.cancelled ? 'CANCELLED' : 'SCHEDULED' } });
    if (!options.sheet) return { session: s, sheet: null, records: [] };
    const sheet = await prisma.attendanceSheet.create({ data: { organizationId: f.org.id, classSessionId: s.id, classGroupId: groupId, status: options.sheet, rosterSnapshottedAt: new Date(), submittedAt: options.sheet === 'SUBMITTED' ? new Date() : null } });
    const records = [];
    for (const status of options.marks ?? []) {
      const student = await prisma.student.create({ data: { organizationId: f.org.id, firstName: 'Synthetic', lastName: randomUUID() } });
      const enrollment = await prisma.enrollment.create({ data: { organizationId: f.org.id, classGroupId: groupId, studentId: student.id, enrolledAt: new Date('2023-01-01') } });
      records.push(await prisma.attendanceRecord.create({ data: { organizationId: f.org.id, classSessionId: s.id, classGroupId: groupId, attendanceSheetId: sheet.id, studentId: student.id, enrollmentId: enrollment.id, status } }));
    }
    await prisma.attendanceEvent.create({ data: { organizationId: f.org.id, attendanceSheetId: sheet.id, eventType: 'ROSTER_INITIALIZED' } });
    if (options.sheet === 'SUBMITTED') await prisma.attendanceEvent.create({ data: { organizationId: f.org.id, attendanceSheetId: sheet.id, eventType: 'ROSTER_SUBMITTED' } });
    return { session: s, sheet, records };
  }
  const range = 'fromDate=2024-01-01&toDate=2024-01-31';
  const get = (path: string, query = range) => request(app.getHttpServer()).get(`/api/v1/${path}?${query}`);
  it('aggregates statuses without multiplying sessions, excludes drafts/cancelled and weights provider records', async () => {
    const f = await fixture();
    await session(f, { sheet: 'SUBMITTED', marks: ['PRESENT','PRESENT','PRESENT','LATE','ABSENT','EXCUSED'] });
    const group2 = await prisma.classGroup.create({ data: { organizationId: f.org.id, instructorId: f.instructor.id, name: 'Second Group', status: 'INACTIVE' } });
    await session(f, { sheet: 'SUBMITTED', marks: ['ABSENT'], groupId: group2.id });
    await session(f, { sheet: 'DRAFT', marks: ['PRESENT',null] }); await session(f);
    const cancelled=await session(f, { sheet: 'SUBMITTED', marks: ['PRESENT'], cancelled: true });
    const cancelledHistory=(await get(`students/${cancelled.records[0].studentId}/attendance/history`).expect(200)).body.data;expect(cancelledHistory.entries[0]).toMatchObject({sessionStatus:'CANCELLED',sheetStatus:'SUBMITTED',official:false});expect(cancelledHistory.summary.attendance.rate).toBeNull();
    const r = (await get('attendance/reports/summary').expect(200)).body.data;
    expect(r).toMatchObject({ sessionCount: 5, submittedSessions: 3, dueSessions: 4, submittedDueSessions: 2, sessionsRequiringAttendance: 2, presentCount: 3, lateCount: 1, absentCount: 2, excusedCount: 1, totalAttendanceRecords: 7, cancelledSubmittedSessions: 1, attendance: { numerator: 4, denominator: 6, rate: 4/6 }, submissionCompletion: { numerator: 2, denominator: 4, rate: .5 } });
    const groups = (await get('attendance/reports/class-groups').expect(200)).body.data;
    expect(groups.items).toHaveLength(2); expect(groups.items.reduce((n: number,g: { presentCount: number }) => n+g.presentCount,0)).toBe(r.presentCount);
    expect(groups.items.some((g: { id: string }) => g.id===group2.id)).toBe(true);
    const trends = (await get('attendance/reports/trends').expect(200)).body.data;
    expect(trends.buckets.reduce((n: number,b: { denominator: number; attendance: { denominator: number } }) => n+b.attendance.denominator,0)).toBe(6);
  });
  it('excludes early submissions from official rates/completion but exposes them operationally', async () => {
    const f = await fixture(); await session(f, { sheet: 'SUBMITTED', marks: ['PRESENT'], starts: '2035-01-08T18:00:00Z' });
    const r = (await get('attendance/reports/summary','fromDate=2035-01-01&toDate=2035-01-31').expect(200)).body.data;
    expect(r).toMatchObject({ submittedSessions: 1, earlySubmittedSessions: 1, dueSessions: 0, presentCount: 0, attendance: { denominator: 0, rate: null }, submissionCompletion: { rate: null } });
  });
  it('counts empty submitted rosters as complete and reports zero denominators/empty periods as null', async () => {
    const f = await fixture(); await session(f, { sheet: 'SUBMITTED', marks: [] });
    const r = (await get('attendance/reports/summary').expect(200)).body.data; expect(r.attendance.rate).toBeNull(); expect(r.submissionCompletion.rate).toBe(1);
    const empty = (await get('attendance/reports/trends','fromDate=2024-02-01&toDate=2024-03-05&grouping=month').expect(200)).body.data;
    expect(empty.buckets).toHaveLength(2); expect(empty.buckets[0]).toMatchObject({ bucketStart: '2024-02-01', bucketEnd: '2024-02-29', rangeEnd: '2024-02-29', attendance: { rate: null } }); expect(empty.buckets[1].rangeEnd).toBe('2024-03-05');
  });
  it('diagnoses malformed submitted null marks without counting them as absent or publishing a misleading rate', async () => {
    const f = await fixture(); await session(f, { sheet: 'SUBMITTED', marks: ['PRESENT',null] });
    const r = (await get('attendance/reports/summary').expect(200)).body.data;
    expect(r.attendance).toMatchObject({ numerator: 1, denominator: 1, rate: null, valid: false }); expect(r.absentCount).toBe(0); expect(r.diagnostics[0]).toMatchObject({ code: 'SUBMITTED_UNMARKED_RECORDS', unmarkedCount: 1 });
  });
  it('preserves exact historical enrollment identity, inactive students and current display labels', async () => {
    const f = await fixture(); const saved = await session(f, { sheet: 'SUBMITTED', marks: ['PRESENT'] }); const record = saved.records[0];
    await prisma.enrollment.update({ where: { id: record.enrollmentId }, data: { status: 'INACTIVE', endedAt: new Date('2024-01-09'), endReason: 'DEACTIVATED' } });
    await prisma.enrollment.create({ data: { organizationId: f.org.id, studentId: record.studentId, classGroupId: f.group.id, enrolledAt: new Date('2024-01-10') } });
    await prisma.student.update({ where: { id: record.studentId }, data: { firstName: 'Renamed', status: 'INACTIVE' } });
    await prisma.classGroup.update({where:{id:f.group.id},data:{name:'Current Renamed Group'}});
    const r = (await get(`students/${record.studentId}/attendance/history`).expect(200)).body.data;
    expect(r.student).toMatchObject({ firstName: 'Renamed', status: 'INACTIVE' }); expect(r.entries[0]).toMatchObject({ enrollmentId: record.enrollmentId, classGroupName: 'Current Renamed Group', origin: 'LEGACY_UNCLASSIFIED', attendanceStatus: 'PRESENT', official: true }); expect(r.summary.attendance.rate).toBe(1);
    expect(r.entries[0].enrollmentId).not.toBe((await prisma.enrollment.findFirstOrThrow({ where: { organizationId: f.org.id, studentId: record.studentId, status: 'ACTIVE' } })).id);
  });
  it('uses reporting-zone start boundaries and handles DST / differing session zones / partial weeks', async () => {
    const f = await fixture(); await session(f, { sheet: 'SUBMITTED', marks: ['PRESENT'], starts: '2024-03-10T07:59:00Z' }); await session(f, { sheet: 'SUBMITTED', marks: ['LATE'], starts: '2024-03-10T08:00:00Z' }); await session(f, { sheet: 'SUBMITTED', marks: ['ABSENT'], starts: '2024-03-11T07:00:00Z' });
    const r = (await get('attendance/reports/summary','fromDate=2024-03-10&toDate=2024-03-10').expect(200)).body.data;
    expect(r.range).toMatchObject({ startsAt: '2024-03-10T08:00:00.000Z', endsBefore: '2024-03-11T07:00:00.000Z' }); expect(r).toMatchObject({ lateCount: 1, presentCount: 0, absentCount: 0 });
    const t = (await get('attendance/reports/trends','fromDate=2024-03-10&toDate=2024-03-10').expect(200)).body.data.buckets[0]; expect(t).toMatchObject({ bucketStart: '2024-03-04', bucketEnd: '2024-03-10', rangeStart: '2024-03-10', rangeEnd: '2024-03-10' });
    const fall = (await get('attendance/reports/summary','fromDate=2024-11-03&toDate=2024-11-03').expect(200)).body.data; expect(Date.parse(fall.range.endsBefore)-Date.parse(fall.range.startsAt)).toBe(25*3600000);
  });
  it('paginates comparison and saved student history with stable sorting and tenant scoping', async () => {
    const f = await fixture(); const original = await session(f, { sheet: 'DRAFT', marks: [null] }); const record = original.records[0];
    for (let i=0;i<26;i++) {
      const saved = await session(f, { sheet: 'SUBMITTED', marks: [], groupId: f.group.id });
      await prisma.attendanceRecord.create({ data: { organizationId: f.org.id, classSessionId: saved.session.id, attendanceSheetId: saved.sheet!.id, classGroupId: f.group.id, enrollmentId: record.enrollmentId, studentId: record.studentId, status: 'PRESENT' } });
    }
    const path = `students/${record.studentId}/attendance/history`;
    const first = (await get(path,range+'&pageSize=10&page=2').expect(200)).body.data;
    expect(first.pagination).toMatchObject({ totalRecords: 27, totalPages: 3, page: 2 }); expect(first.entries).toHaveLength(10);
    expect((await get(path,range+'&pageSize=10&page=2').expect(200)).body.data.entries).toEqual(first.entries);
    const other = await fixture(); await get(path).expect(404); expect((await get('attendance/reports/summary',range+`&classGroupId=${f.group.id}`).expect(200)).body.data.sessionCount).toBe(0); expect(other.org.id).not.toBe(f.org.id);
  });
  it('validates date ranges, UUIDs, pagination and grouping including leap-year 366-day limits', async () => {
    await fixture(); await get('attendance/reports/summary','fromDate=2024-01-01&toDate=2024-12-31').expect(200);
    for (const q of ['','fromDate=bad&toDate=2024-01-31','fromDate=2024-02-30&toDate=2024-03-01','fromDate=2024-01-01&toDate=2025-01-01','fromDate=2024-02-01&toDate=2024-01-01']) await get('attendance/reports/summary',q).expect(400);
    for (const q of ['page=0','pageSize=100','page=1.5','classGroupId=bad']) await get('attendance/reports/class-groups',range+'&'+q).expect(400);
    await get('attendance/reports/trends',range+'&grouping=day').expect(400); await get('students/bad/attendance/history').expect(400);
  });
  it('performs no writes and preserves all scoped values and append-only triggers', async () => {
    const f = await fixture(); const saved = await session(f,{ sheet: 'SUBMITTED',marks: ['PRESENT'] });
    const tables=['organizations','students','instructors','class_groups','enrollments','class_sessions','class_session_history','attendance_sheets','attendance_records','attendance_events'];
    const snapshot=()=>Promise.all(tables.map((table)=>prisma.$queryRawUnsafe(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) rows FROM "${table}" t WHERE "${table==='organizations'?'id':'organization_id'}"=$1::uuid`,f.org.id)));
    const before=await snapshot(); for(const path of ['attendance/reports/summary','attendance/reports/class-groups','attendance/reports/trends',`students/${saved.records[0].studentId}/attendance/history`]) await get(path).expect(200);
    expect(await snapshot()).toEqual(before);
    const triggers=await prisma.$queryRaw<Array<{ tgenabled: string }>>`SELECT tgenabled::text FROM pg_trigger WHERE tgrelid='attendance_events'::regclass AND NOT tgisinternal`;
    expect(triggers.every((t)=>t.tgenabled==='O')).toBe(true);
  });
  it('uses exact transfer boundary eligibility through existing initialization, without inventing source absences', async () => {
    const f=await fixture(); const dest=await prisma.classGroup.create({data:{organizationId:f.org.id,instructorId:f.instructor.id,name:'Destination'}});
    const student=await prisma.student.create({data:{organizationId:f.org.id,firstName:'Transferred',lastName:'Student'}});
    const boundary=new Date('2024-01-08T18:00:00Z');
    const next=await prisma.enrollment.create({data:{organizationId:f.org.id,studentId:student.id,classGroupId:dest.id,enrolledAt:boundary}});
    const old=await prisma.enrollment.create({data:{organizationId:f.org.id,studentId:student.id,classGroupId:f.group.id,enrolledAt:new Date('2024-01-01'),status:'INACTIVE',endedAt:boundary,endReason:'TRANSFERRED',transferToEnrollmentId:next.id}});
    const late=await prisma.student.create({data:{organizationId:f.org.id,firstName:'Later',lastName:'Joiner'}});
    await prisma.enrollment.create({data:{organizationId:f.org.id,studentId:late.id,classGroupId:dest.id,enrolledAt:new Date(boundary.getTime()+1)}});
    const source=await session(f),target=await session(f,{groupId:dest.id});
    const sourceRoster=await request(app.getHttpServer()).post(`/api/v1/class-sessions/${source.session.id}/attendance/initialize`).expect(201);expect(sourceRoster.body.data.records).toEqual([]);
    const roster=await request(app.getHttpServer()).post(`/api/v1/class-sessions/${target.session.id}/attendance/initialize`).expect(201);expect(roster.body.data.records).toHaveLength(1);expect(roster.body.data.records[0].enrollmentId).toBe(next.id);
    const preEdit = roster.body.data;
    const marked = await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${target.session.id}/attendance`)
      .send({expectedRevision:preEdit.sheet.revision,rosterVersion:preEdit.rosterVersion,updates:[{recordId:preEdit.records[0].id,status:'PRESENT'}]}).expect(200);
    for(const [id,state] of [[source.session.id,sourceRoster.body.data],[target.session.id,marked.body.data]]) {
      await request(app.getHttpServer()).post(`/api/v1/class-sessions/${id}/attendance/submit`)
        .send({expectedRevision:state.sheet.revision,rosterVersion:state.rosterVersion}).expect(201);
    }
    const report=(await get(`students/${student.id}/attendance/history`).expect(200)).body.data;expect(report.entries).toHaveLength(1);expect(report.entries[0].enrollmentId).toBe(next.id);expect(report.entries[0].enrollmentId).not.toBe(old.id);
    expect((await get('attendance/reports/summary').expect(200)).body.data).toMatchObject({dueSessions:2,submittedDueSessions:2,totalAttendanceRecords:1});
  });
  it('retains rescheduled links and assigns moved sessions to their actual reporting window', async () => {
    const f=await fixture();const source=await session(f);
    const moved=await request(app.getHttpServer()).post(`/api/v1/class-sessions/${source.session.id}/reschedule`).send({sessionDate:'2024-01-09',startTime:'10:00',endTime:'11:00'}).expect(201);
    const replacement=moved.body.data.replacement.id;
    const original=await prisma.classSession.findUniqueOrThrow({where:{id:source.session.id}});expect(original.status).toBe('CANCELLED');
    const oldDay=(await get('attendance/reports/summary','fromDate=2024-01-08&toDate=2024-01-08').expect(200)).body.data;expect(oldDay).toMatchObject({sessionCount:1,cancelledSessions:1,dueSessions:0});
    const newDay=(await get('attendance/reports/summary','fromDate=2024-01-09&toDate=2024-01-09').expect(200)).body.data;expect(newDay).toMatchObject({sessionCount:1,dueSessions:1});
    expect((await prisma.classSession.findUniqueOrThrow({where:{id:replacement}})).rescheduledFromSessionId).toBe(source.session.id);
    const unmarked=await session(f,{starts:'2024-01-10T18:00:00Z'});
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${unmarked.session.id}`).send({sessionDate:'2024-02-01'}).expect(200);
    expect((await get('attendance/reports/summary','fromDate=2024-01-10&toDate=2024-01-10').expect(200)).body.data.sessionCount).toBe(0);
    expect((await get('attendance/reports/summary','fromDate=2024-02-01&toDate=2024-02-01').expect(200)).body.data.sessionCount).toBe(1);
  });
  it('paginates and aggregates representative volumes in PostgreSQL; retains query-plan evidence', async () => {
    const f=await fixture();const org=f.org.id;
    const groups=Array.from({length:60},(_,i)=>({id:randomUUID(),organizationId:org,instructorId:f.instructor.id,name:`Performance Group ${String(i).padStart(2,'0')}`}));await prisma.classGroup.createMany({data:groups});
    const students=Array.from({length:20},(_,i)=>({id:randomUUID(),organizationId:org,firstName:'Synthetic',lastName:`Student ${i}`}));await prisma.student.createMany({data:students});
    const enrollments=groups.flatMap((g)=>students.map((st)=>({id:randomUUID(),organizationId:org,classGroupId:g.id,studentId:st.id,enrolledAt:new Date('2023-01-01')})));await prisma.enrollment.createMany({data:enrollments});
    const enrollmentMap=new Map(enrollments.map((e)=>[`${e.classGroupId}:${e.studentId}`,e.id]));
    const sessions=groups.flatMap((g)=>Array.from({length:10},(_,i)=>({id:randomUUID(),organizationId:org,classGroupId:g.id,instructorId:f.instructor.id,sessionDate:new Date('2024-01-08'),startTime:'10:00',endTime:'11:00',timeZone:'America/Los_Angeles',startsAt:new Date(Date.parse('2024-01-08T18:00:00Z')+i*86400000),endsAt:new Date(Date.parse('2024-01-08T19:00:00Z')+i*86400000)})));await prisma.classSession.createMany({data:sessions});
    const sheets=sessions.map((s)=>({id:randomUUID(),organizationId:org,classGroupId:s.classGroupId,classSessionId:s.id,status:'SUBMITTED' as const,rosterSnapshottedAt:new Date(),submittedAt:new Date()}));await prisma.attendanceSheet.createMany({data:sheets});
    for(const sheet of sheets){await prisma.attendanceRecord.createMany({data:students.map((st,index)=>({organizationId:org,classGroupId:sheet.classGroupId,classSessionId:sheet.classSessionId,attendanceSheetId:sheet.id,studentId:st.id,enrollmentId:enrollmentMap.get(`${sheet.classGroupId}:${st.id}`)!,status:index%2===0?'PRESENT':'ABSENT'}))});}
    await prisma.attendanceEvent.createMany({data:sheets.flatMap((s)=>(['ROSTER_INITIALIZED','ROSTER_SUBMITTED'] as const).map((eventType)=>({organizationId:org,attendanceSheetId:s.id,eventType})))});
    // Statistics changes are confined to the explicitly guarded isolated database.
    for(const table of ['class_sessions','class_groups','instructors','attendance_sheets','attendance_records'])await prisma.$executeRawUnsafe(`ANALYZE "${table}"`);
    const started=Date.now();const summary=(await get('attendance/reports/summary').expect(200)).body.data;
    const elapsedMs=Date.now()-started;expect(summary).toMatchObject({dueSessions:600,submittedDueSessions:600,presentCount:6000,absentCount:6000,totalAttendanceRecords:12000,attendance:{rate:.5}});
    for(const pageSize of [10,25,50]){const r=(await get('attendance/reports/class-groups',range+`&pageSize=${pageSize}&page=2`).expect(200)).body.data;expect(r.pagination).toMatchObject({totalRecords:60,totalPages:Math.ceil(60/pageSize)});expect(r.items).toHaveLength(Math.min(pageSize,60-pageSize));}
    const service=app.get(AttendanceReportingService);
    const context={organization:{id:org,name:f.org.name,timezone:f.org.timezone},reportingTimezone:f.org.timezone,range:{fromDate:'2024-01-01',toDate:'2024-01-31',startsAt:'2024-01-01T08:00:00Z',endsBefore:'2024-02-01T08:00:00Z'},asOf:new Date().toISOString(),metricPolicy:'ENDED_SUBMITTED_NONCANCELLED_V1'};
    // EXPLAIN the same shared cohort used by production aggregation, with no writes.
    const plan=await prisma.$transaction(async(tx)=>{await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');return tx.$queryRaw(Prisma.sql`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${service['cohort'](context,{fromDate:'2024-01-01',toDate:'2024-01-31'})} SELECT COUNT(*) FILTER (WHERE official),SUM(p),SUM(a) FROM cohort`);},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
    const evidence={sessionCount:600,recordCount:12000,groups:60,summaryHttpMs:elapsedMs,plan};
    const dir=process.env.REPORT_EVIDENCE_DIR;if(dir&&dir.includes('/ActivityOS-backups/attendance-stage6c-'))writeFileSync(join(dir,`query-plan-${Date.now()}.json`),JSON.stringify(evidence,null,2),{flag:'wx'});
    console.log(`Reporting performance fixture: 600 sessions / 12,000 records; summary HTTP ${elapsedMs} ms.`);
  },30000);

  it('keeps count and list in one snapshot while another connection submits attendance', async () => {
    const f=await fixture();const saved=await session(f,{sheet:'DRAFT',marks:[]});
    const originalTransaction=prisma.$transaction.bind(prisma);let interleaved=false;
    const run=async (work:(tx:Prisma.TransactionClient)=>Promise<unknown>,options?:{isolationLevel?:Prisma.TransactionIsolationLevel;timeout?:number})=>originalTransaction(async(tx)=>{
      const raw=tx.$queryRaw.bind(tx);
      const wrapped=async(query:TemplateStringsArray|Prisma.Sql,...values:unknown[])=>{
        const rows=await raw(query,...values);
        if(!interleaved&&'sql' in query&&query.sql.includes('COUNT(DISTINCT class_group_id)')){
          interleaved=true;
          await prisma.attendanceSheet.update({where:{id:saved.sheet!.id},data:{status:'SUBMITTED',submittedAt:new Date()}});
          await prisma.attendanceEvent.create({data:{organizationId:f.org.id,attendanceSheetId:saved.sheet!.id,eventType:'ROSTER_SUBMITTED'}});
        }
        return rows;
      };
      return work(new Proxy(tx,{get:(target,key,receiver)=>key==='$queryRaw'?wrapped:Reflect.get(target,key,receiver)}));
    },options);
    const spy=jest.spyOn(prisma,'$transaction').mockImplementation(run as typeof prisma.$transaction);
    try{const result=(await get('attendance/reports/class-groups').expect(200)).body.data;expect(interleaved).toBe(true);expect(result.items[0].submittedDueSessions).toBe(0);expect(result.pagination.totalRecords).toBe(1);}
    finally{spy.mockRestore();}
    expect((await get('attendance/reports/class-groups').expect(200)).body.data.items[0].submittedDueSessions).toBe(1);
  });

  it('uses reporting dates rather than stored effective-local dates, and assigns leap-day occurrences correctly', async () => {
    const f=await fixture('UTC');const saved=await session(f,{sheet:'SUBMITTED',marks:['PRESENT'],starts:'2024-01-08T04:00:00Z'});
    await prisma.classSession.update({where:{id:saved.session.id},data:{sessionDate:new Date('2024-01-07'),startTime:'20:00',endTime:'21:00'}});
    const report=(await get('attendance/reports/summary','fromDate=2024-01-08&toDate=2024-01-08').expect(200)).body.data;expect(report.presentCount).toBe(1);expect(report.reportingTimezone).toBe('UTC');
    const history=(await get(`students/${saved.records[0].studentId}/attendance/history`,'fromDate=2024-01-08&toDate=2024-01-08').expect(200)).body.data.entries[0];expect(history).toMatchObject({sessionDate:'2024-01-07',timeZone:'America/Los_Angeles'});
    const local=await fixture();await session(local,{sheet:'SUBMITTED',marks:['LATE'],starts:'2024-03-01T07:30:00Z'});
    const trend=(await get('attendance/reports/trends','fromDate=2024-02-01&toDate=2024-02-29&grouping=month').expect(200)).body.data;expect(trend.buckets[0]).toMatchObject({bucketStart:'2024-02-01',bucketEnd:'2024-02-29',lateCount:1});
  });
  it('excludes an ongoing early submission until its end instant',async()=>{
    const f=await fixture();const now=Date.now();await session(f,{sheet:'SUBMITTED',marks:['PRESENT'],starts:new Date(now-1800000).toISOString(),ends:new Date(now+1800000).toISOString()});
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:f.org.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));const yesterday=new Date(Date.parse(`${today}T00:00:00Z`)-86400000).toISOString().slice(0,10);
    const report=(await get('attendance/reports/summary',`fromDate=${yesterday}&toDate=${today}`).expect(200)).body.data;expect(report).toMatchObject({submittedSessions:1,earlySubmittedSessions:1,dueSessions:0,presentCount:0,attendance:{rate:null}});
  });

});
