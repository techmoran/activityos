import 'reflect-metadata';
import { randomUUID, createHash } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
describe('Autocomplete lookup HTTP contracts (isolated PostgreSQL only)',()=>{
 let app:INestApplication,p:PrismaService,slug:string,org:string,student:string,instructor:string,group:string,foreign:string;
 const oldSlug=process.env.DEMO_ORGANIZATION_SLUG;
 beforeAll(async()=>{
  const expected=process.env.ENTITY_LOOKUP_TEST_DATABASE;
  if(!expected?.startsWith('activityos_stage6c_test_')||new URL(process.env.DATABASE_URL??'').pathname!==`/${expected}`)throw Error('Explicit isolated lookup database required');
  const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.useGlobalFilters(new HttpExceptionFilter());await app.init();p=app.get(PrismaService);
  const [identity]=await p.$queryRaw<Array<{name:string}>>`SELECT current_database() name`;if(identity.name!==expected)throw Error('Wrong database; no fixtures created');
  slug=`autocomplete-${randomUUID()}`;const organization=await p.organization.create({data:{name:'Synthetic Autocomplete',slug,timezone:'UTC'}});org=organization.id;process.env.DEMO_ORGANIZATION_SLUG=slug;
  const teacher=await p.instructor.create({data:{organizationId:org,firstName:'Historical',lastName:'Teacher',status:'INACTIVE'}});instructor=teacher.id;
  const other=await p.instructor.create({data:{organizationId:org,firstName:'Active',lastName:'Teacher'}});
  for(let i=0;i<26;i++){
   await p.student.create({data:{organizationId:org,firstName:'Synthetic',lastName:`Student ${String(i).padStart(2,'0')}`}});
   await p.classGroup.create({data:{organizationId:org,instructorId:other.id,name:`Group ${String(i).padStart(2,'0')}`}});
  }
  student=(await p.student.create({data:{organizationId:org,firstName:'Historical',lastName:'Student',status:'INACTIVE'}})).id;
  group=(await p.classGroup.create({data:{organizationId:org,instructorId:other.id,name:'Historical Group',status:'INACTIVE'}})).id;
  foreign=(await p.organization.create({data:{name:'Foreign Synthetic',slug:`foreign-${randomUUID()}`}})).id;
 });
 afterAll(async()=>{if(oldSlug===undefined)delete process.env.DEMO_ORGANIZATION_SLUG;else process.env.DEMO_ORGANIZATION_SLUG=oldSlug;await app?.close();});
 const get=(path:string)=>request(app.getHttpServer()).get(`/api/v1/${path}`);
 it.each(['students','class-groups'] as const)('keeps %s browse/search pages bounded with existing contracts',async endpoint=>{
  const status=endpoint==='class-groups'?'&status=ALL':'';
  const first=(await get(`${endpoint}/lookup?pageSize=25${status}`).expect(200)).body;
  const next=(await get(`${endpoint}/lookup?pageSize=25&page=2${status}`).expect(200)).body;
  expect(first.data).toHaveLength(25);expect(next.data).toHaveLength(2);expect(first.pagination.totalRecords).toBe(27);
  const search=(await get(`${endpoint}/lookup?search=Historical${status}`).expect(200)).body;expect(search.data).toHaveLength(1);
 });
 it.each(['students','instructors','class-groups'] as const)('hydrates an exact inactive %s ID, retaining status and tenant scope',async endpoint=>{
  const id=endpoint==='students'?student:endpoint==='instructors'?instructor:group;
  const all=endpoint==='students'?'':'&status=ALL';
  const data=(await get(`${endpoint}/lookup?id=${id}&pageSize=25${all}`).expect(200)).body;expect(data.data.map((r:any)=>r.id)).toEqual([id]);
  expect((await get(`${endpoint}/lookup?id=${id}&status=ACTIVE`).expect(200)).body.data).toHaveLength(0);
  const original=process.env.DEMO_ORGANIZATION_SLUG;
  const other=await p.organization.findUniqueOrThrow({where:{id:foreign}});process.env.DEMO_ORGANIZATION_SLUG=other.slug;
  try{expect((await get(`${endpoint}/lookup?id=${id}${all}`).expect(200)).body.data).toHaveLength(0);}finally{process.env.DEMO_ORGANIZATION_SLUG=original;}
  await get(`${endpoint}/lookup?id=invalid`).expect(400);
 });
 it('preserves all table values across hydration, search and pagination GETs',async()=>{
  async function digest(){const tables=await p.$queryRaw<Array<{tablename:string}>>`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;const h=createHash('sha256');for(const {tablename} of tables){if(!/^[a-z_]+$/.test(tablename))throw Error('Unexpected table');h.update(JSON.stringify(await p.$queryRawUnsafe(`SELECT to_jsonb(t) FROM public."${tablename}" t ORDER BY id`)));}return h.digest('hex');}
  const before=await digest();await get(`students/lookup?id=${student}&pageSize=25`).expect(200);await get(`instructors/lookup?id=${instructor}&status=ALL`).expect(200);await get(`class-groups/lookup?id=${group}&status=ALL`).expect(200);await get('class-groups/lookup?status=ALL&page=2').expect(200);expect(await digest()).toBe(before);
 });
});
