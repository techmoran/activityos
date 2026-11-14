import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClassSessionsService } from '../src/class-sessions/class-sessions.service';
import { OccurrenceResolverService } from '../src/class-groups/occurrence-resolver.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { getIsoWeekday, getTodayInTimezone } from '../src/class-sessions/session-time';
import { characterizeLegacyGeneration, LegacyTestHost } from './fixtures/legacy-generation-characterization';
const date=(s:string)=>new Date(s+'T00:00:00Z');
const shift=(s:string,n:number)=>{const d=date(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
describe('Legacy generation tombstone and risk reproduction (isolated only)',()=>{
 let app:INestApplication,p:PrismaService,service:ClassSessionsService,resolver:OccurrenceResolverService;const old=process.env.DEMO_ORGANIZATION_SLUG;
 beforeAll(async()=>{
  const db=process.env.CONTAINMENT_DATABASE;if(!db?.startsWith('activityos_8b2a_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('Fresh isolated database required');
  const m=await Test.createTestingModule({imports:[AppModule]}).compile();app=m.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();p=app.get(PrismaService);service=app.get(ClassSessionsService);resolver=app.get(OccurrenceResolverService);
  const [id]=await p.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;if(id.db!==db||id.version!=='17.11')throw Error('Wrong database');
 });
 afterAll(async()=>{if(old===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=old;await app?.close();});
 async function fixture(monthly=false){
  const today=getTodayInTimezone('America/Los_Angeles'),start=shift(today,(8-getIsoWeekday(today))%7),end=shift(start,14);
  const org=await p.organization.create({data:{name:'Synthetic containment',slug:'8b2a-'+randomUUID(),timezone:'America/Los_Angeles'}});process.env.DEMO_ORGANIZATION_SLUG=org.slug;
  const instructor=await p.instructor.create({data:{organizationId:org.id,firstName:'Assigned',lastName:'Teacher'}}),mirror=await p.instructor.create({data:{organizationId:org.id,firstName:'Mirror',lastName:'Teacher'}});
  const group=await p.classGroup.create({data:{organizationId:org.id,instructorId:mirror.id,name:'Synthetic class'}});
  const timezone=await p.organizationTimezoneVersion.create({data:{organizationId:org.id,timezone:org.timezone,effectiveFrom:new Date('2019-01-01'),provenance:'INITIAL_SNAPSHOT'}});
  await p.classGroupInstructorAssignment.create({data:{organizationId:org.id,classGroupId:group.id,instructorId:instructor.id,effectiveFrom:date('2019-01-01')}});
  const schedule=await p.recurringSchedule.create({data:{organizationId:org.id,classGroupId:group.id,dayOfWeek:1,startTime:'10:00',endTime:'11:00'}});
  await p.recurringScheduleVersion.create({data:{organizationId:org.id,classGroupId:group.id,scheduleId:schedule.id,timezoneVersionId:timezone.id,effectiveFrom:date(start),anchorLocalDate:date(start),anchorProvenance:'PROVIDER_CONFIRMED',provenance:'PROVIDER_CREATED',frequency:monthly?'MONTHLY':'WEEKLY',pattern:monthly?'MONTHLY_LAST_DAY':'WEEKLY_DAYS',interval:monthly?1:2,weekdayMask:monthly?null:1,startTime:'10:00',endTime:'11:00'}});
  return {org,group,schedule,start,end,path:`/api/v1/class-groups/${group.id}/schedules/${schedule.id}/generate`};
 }
 async function snapshot(org:string){return p.$transaction(async tx=>({groups:await tx.classGroup.findMany({where:{organizationId:org},orderBy:{id:'asc'}}),sessions:await tx.classSession.findMany({where:{organizationId:org},orderBy:{id:'asc'}}),history:await tx.classSessionHistory.findMany({where:{organizationId:org},orderBy:{id:'asc'}}),versions:await tx.recurringScheduleVersion.findMany({where:{organizationId:org},orderBy:{id:'asc'}})}));}
 it('reproduces legacy off-week and paused-date writes only through the test-only historical harness',async()=>{
  const f=await fixture();await p.recurringSchedulePause.create({data:{organizationId:f.org.id,classGroupId:f.group.id,scheduleId:f.schedule.id,startsOn:date(f.start),endsBefore:date(shift(f.start,1))}});
  const expected=await resolver.resolveOccurrences(f.group.id,f.start,f.end);expect(expected.resolvedOccurrences.map(o=>o.localDate)).toEqual([f.end]);expect(expected.pauseSuppressedOccurrences.map(o=>o.localDate)).toEqual([f.start]);
  const legacy=await characterizeLegacyGeneration.call(service as unknown as LegacyTestHost,f.group.id,f.schedule.id,{fromDate:f.start,toDate:f.end});
  expect(legacy.data.createdSessions.map(s=>s.sessionDate)).toEqual([f.start,shift(f.start,7),f.end]);
  // Production still rejects; the harness is never bound to this application's controller.
  await request(app.getHttpServer()).post(f.path).send({fromDate:f.start,toDate:f.end}).expect(410);
 });
 it('reproduces monthly/legacy weekday disagreement in isolation',async()=>{
  const f=await fixture(true),expected=await resolver.resolveOccurrences(f.group.id,f.start,f.end);
  const legacy=await characterizeLegacyGeneration.call(service as unknown as LegacyTestHost,f.group.id,f.schedule.id,{fromDate:f.start,toDate:f.end});const valid=new Set(expected.resolvedOccurrences.map(o=>o.localDate));expect(legacy.data.createdSessions.some(s=>!valid.has(s.sessionDate))).toBe(true);
 });
 it('rejects repeated and concurrent requests without rows, duplicate identities, history or mirror synchronization',async()=>{
  const f=await fixture(),before=await snapshot(f.org.id);const responses=await Promise.all([1,2,3].map(()=>request(app.getHttpServer()).post(f.path).send({fromDate:f.start,toDate:f.end})));
  for(const r of responses){expect(r.status).toBe(410);expect(r.body.error).toMatchObject({code:'HTTP_410',reasonCode:'LEGACY_SESSION_GENERATION_DISABLED'});}expect(await snapshot(f.org.id)).toEqual(before);
  const resolution=await resolver.resolveOccurrences(f.group.id,f.start,f.end);expect(resolution.resolvedOccurrences.map(o=>o.localDate)).toEqual([f.start,f.end]);
 });
 it('does not disclose tenant ownership, preserves validation and production mutation safeguards',async()=>{
  const f=await fixture(),before=await snapshot(f.org.id);await fixture();await request(app.getHttpServer()).post(f.path).send({fromDate:f.start,toDate:f.end}).expect(410);await request(app.getHttpServer()).post(f.path.replace(f.group.id,'bad')).send({fromDate:f.start,toDate:f.end}).expect(400);
  const env=process.env.NODE_ENV;try{process.env.NODE_ENV='production';await request(app.getHttpServer()).post(f.path).send({fromDate:f.start,toDate:f.end}).expect(410);}finally{process.env.NODE_ENV=env;}expect(await snapshot(f.org.id)).toEqual(before);
 });
});
