import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

describe('Organization policy picker and state pages (isolated PostgreSQL)',()=>{
 let app:INestApplication,p:PrismaService;const previous=process.env.DEMO_ORGANIZATION_SLUG;
 beforeAll(async()=>{
  const db=process.env.POLICY_UX_TEST_DATABASE;if(!db?.startsWith('activityos_7d2c_test_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${db}`)throw Error('New isolated database required');
  const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();p=app.get(PrismaService);
  const [id]=await p.$queryRaw<Array<{db:string;version:string}>>`SELECT current_database() db,current_setting('server_version') version`;if(id.db!==db||id.version!=='17.11')throw Error('Wrong database identity');
 });
 afterAll(async()=>{if(previous===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=previous;await app?.close();});
 async function fixture(){const org=await p.organization.create({data:{name:'Policy Picker Synthetic',slug:'ux-policy-'+randomUUID(),timezone:'America/Los_Angeles'}});process.env.DEMO_ORGANIZATION_SLUG=org.slug;return org;}
 const resolve=(date:string,time:string,resolution?:string)=>request(app.getHttpServer()).get('/api/v1/organization/credit-policy/effective-instant').query({date,time,...(resolution?{resolution}:{})});
 it('resolves organization-local time independently of browser timezone without initializing any policy',async()=>{const org=await fixture();const result=(await resolve('2035-01-15','09:30').expect(200)).body.data;expect(result).toMatchObject({timeZone:'America/Los_Angeles',kind:'RESOLVED',instant:'2035-01-15T17:30:00.000Z'});expect(await p.organizationMakeUpPolicyVersion.count({where:{organizationId:org.id}})).toBe(0);});
 it('rejects spring gaps and requires an explicit fall-back choice',async()=>{await fixture();expect((await resolve('2027-03-14','02:30').expect(200)).body.data.kind).toBe('NONEXISTENT');const r=(await resolve('2027-11-07','01:30').expect(200)).body.data;expect(r).toMatchObject({kind:'AMBIGUOUS',earlier:'2027-11-07T08:30:00.000Z',later:'2027-11-07T09:30:00.000Z'});expect((await resolve('2027-11-07','01:30','LATER').expect(200)).body.data.instant).toBe(r.later);});
 it.each([{date:'2027-02-30',time:'09:00'},{date:'2027-01-01',time:'24:00'},{date:'2027-01-01',time:'09:00',resolution:'GUESS'},{date:'bad',time:'09:00'}])('validates local input %j',async q=>{await fixture();await request(app.getHttpServer()).get('/api/v1/organization/credit-policy/effective-instant').query(q).expect(400);});
 it('classifies active, scheduled and historical ranges before pagination using one server instant',async()=>{
  const org=await fixture();const past=await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:1,effectiveFrom:new Date('2019-01-01'),effectiveTo:new Date('2020-01-01')}});
  const active=await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:2,effectiveFrom:new Date('2020-01-01'),effectiveTo:new Date('2035-01-01')}});
  const scheduled=await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:3,effectiveFrom:new Date('2035-01-01')}});
  const snapshot=await p.organizationMakeUpPolicyVersion.findMany({where:{organizationId:org.id},orderBy:{id:'asc'}});
  const body=(await request(app.getHttpServer()).get('/api/v1/organization/credit-policy?historyPage=1&scheduledPage=1&pageSize=10').expect(200)).body.data;
  expect(body.current.id).toBe(active.id);expect(body.scheduled.items.map((r:{id:string})=>r.id)).toEqual([scheduled.id]);expect(body.history.items.map((r:{id:string})=>r.id)).toEqual([past.id]);expect(body.history.pagination.totalRecords).toBe(1);
  expect(await p.organizationMakeUpPolicyVersion.findMany({where:{organizationId:org.id},orderBy:{id:'asc'}})).toEqual(snapshot);
 });
 it('keeps organization creation compatible with the existing payload and future-only constraints',async()=>{const org=await fixture();await p.organizationMakeUpPolicyVersion.create({data:{organizationId:org.id,version:1,effectiveFrom:new Date('2019-01-01')}});const result=(await request(app.getHttpServer()).post('/api/v1/organization/credit-policy-versions').send({effectiveFrom:'2035-01-15T17:30:00.000Z',minimumNoticeHours:48,creditsEnabled:true,eligibleAbsenceStatuses:['ABSENT','EXCUSED'],creditQuantity:1,creditLifetimeDays:30}).expect(201)).body.data;expect(result.creditsEnabled).toBe(true);expect((await request(app.getHttpServer()).get('/api/v1/organization/credit-policy').expect(200)).body.data.scheduled.items[0].id).toBe(result.id);await request(app.getHttpServer()).post('/api/v1/organization/credit-policy-versions').send({effectiveFrom:'2020-01-01T00:00:00Z'}).expect(409);});
 it('validates bounded pagination parameters and tenant isolation',async()=>{await fixture();await request(app.getHttpServer()).get('/api/v1/organization/credit-policy?pageSize=100').expect(400);await request(app.getHttpServer()).get('/api/v1/organization/credit-policy?historyPage=0').expect(400);const data=(await request(app.getHttpServer()).get('/api/v1/organization/credit-policy').expect(200)).body.data;expect(data.current).toBeNull();expect(data.history.items).toEqual([]);expect(data.scheduled.items).toEqual([]);});
});
