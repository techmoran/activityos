import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

describe('Stage 7B.3 lifecycle (dedicated isolated PostgreSQL only)', () => {
  let app: INestApplication, p: PrismaService;
  const oldSlug = process.env.DEMO_ORGANIZATION_SLUG;
  beforeAll(async () => {
    const db = process.env.CREDIT_TEST_DATABASE;
    if (!db?.startsWith('activityos_stage7b1_test_stage7b2_stage7b3_') || new URL(process.env.DATABASE_URL ?? '').pathname !== `/${db}`) throw new Error('Dedicated lifecycle database required');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api/v1'); app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); app.useGlobalFilters(new HttpExceptionFilter()); await app.init(); p = app.get(PrismaService);
    const [r] = await p.$queryRaw<Array<{ db: string; version: string }>>`SELECT current_database() db,current_setting('server_version') version`;
    if (r.db !== db || r.version !== '17.11') throw new Error('Unexpected database');
  });
  afterEach(async () => { await realClock(); });
  afterAll(async () => { if (oldSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG; else process.env.DEMO_ORGANIZATION_SLUG = oldSlug; await app?.close(); });
  // Test clock changes are restricted to this positively identified disposable database.
  const realClock = () => p.$executeRawUnsafe('CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$');
  const clock = (at: string) => {
    if (!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$/.test(at)) throw new Error('Invalid synthetic clock');
    return p.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '${at}'::timestamptz $$`);
  };
  async function fixture(options: { state?: 'ACKNOWLEDGED' | 'RECORDED'; mark?: 'ABSENT' | 'EXCUSED' | 'PRESENT' | 'LATE' | null; sheet?: 'SUBMITTED' | 'DRAFT' | 'NONE'; enabled?: boolean; future?: boolean; legacy?: { org: string; policy: string } } = {}) {
    const org = options.legacy ? await p.organization.findUniqueOrThrow({ where: { id: options.legacy.org } }) : await p.organization.create({ data: { name: 'Synthetic Issuance Academy', slug: `credit-issue-${randomUUID()}` } }); process.env.DEMO_ORGANIZATION_SLUG = org.slug;
    const policy = options.legacy ? await p.organizationMakeUpPolicyVersion.findUniqueOrThrow({ where: { id: options.legacy.policy } }) : await p.organizationMakeUpPolicyVersion.create({ data: { organizationId: org.id, version: 1, effectiveFrom: new Date('2019-01-01'), creditsEnabled: options.enabled ?? true } });
    const instructor = await p.instructor.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Instructor' } });
    const group = await p.classGroup.create({ data: { organizationId: org.id, instructorId: instructor.id, name: 'Synthetic Issuance Class' } });
    const student = await p.student.create({ data: { organizationId: org.id, firstName: 'Synthetic', lastName: 'Student' } });
    const enrollment = await p.enrollment.create({ data: { organizationId: org.id, studentId: student.id, classGroupId: group.id, enrolledAt: new Date('2020-01-01') } });
    const start = options.future ? new Date(Date.now() + 86400000) : new Date('2020-01-02T10:00:00Z');
    const session = await p.classSession.create({ data: { organizationId: org.id, classGroupId: group.id, instructorId: instructor.id, origin: 'MANUAL_ONE_TIME', sessionDate: new Date(start.toISOString().slice(0, 10)), startTime: '10:00', endTime: '11:00', timeZone: 'UTC', startsAt: start, endsAt: new Date(start.getTime() + 3600000) } });
    const sheet = options.sheet === 'NONE' ? null : await p.attendanceSheet.create({ data: { organizationId: org.id, classSessionId: session.id, classGroupId: group.id, status: options.sheet ?? 'SUBMITTED', submittedAt: options.sheet === 'DRAFT' ? null : new Date(), rosterSnapshottedAt: new Date() } });
    const mark = sheet ? await p.attendanceRecord.create({ data: { organizationId: org.id, attendanceSheetId: sheet.id, classSessionId: session.id, classGroupId: group.id, studentId: student.id, enrollmentId: enrollment.id, status: options.mark === undefined ? 'ABSENT' : options.mark } }) : null;
    const absence = await p.absenceRequest.create({ data: { organizationId: org.id, studentId: student.id, enrollmentId: enrollment.id, classGroupId: group.id, sourceKind: 'SESSION', rootSessionId: session.id, resolvedSessionId: session.id, startsAt: session.startsAt, endsAt: session.endsAt, timeZone: session.timeZone, instructorId: instructor.id, policyVersionId: policy.id, recordedAt: new Date('2019-12-31'), noticeEvaluation: { creditIssued: false }, state: options.state ?? 'ACKNOWLEDGED', eligibility: 'ELIGIBLE_PENDING_ATTENDANCE', reason: 'Synthetic notice', reviewReason: 'Synthetic review', reviewedAt: new Date() } });
    return { org, policy, group, student, enrollment, session, sheet, mark, absence };
  }

  const endpoint = '/api/v1/make-up-credits';
  const post = (id: string, action: 'expire' | 'revoke', key: string = randomUUID(), reason: unknown = 'Reviewed revocation', extra = {}) => request(app.getHttpServer()).post(`${endpoint}/${id}/${action}`).send({ idempotencyKey: key, ...(action === 'revoke' ? { reason } : {}), ...extra });
  const balance = (id: string) => request(app.getHttpServer()).get(`/api/v1/students/${id}/make-up-credit-balance`);
  const detail = (id: string) => request(app.getHttpServer()).get(`${endpoint}/${id}`);
  async function issued(at = '2020-01-03T00:00:00.000000Z') {
    const f = await fixture(); await clock(at);
    const issueKey = randomUUID();
    const result = (await request(app.getHttpServer()).post(`/api/v1/absence-requests/${f.absence.id}/credit`).send({ idempotencyKey: issueKey }).expect(201)).body.data;
    return { ...f, credit: result.credit, issue: result.transaction, issueKey };
  }
  async function snapshot() {
    return p.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const tables = await tx.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
      return Promise.all(tables.map(({ tablename }) => tx.$queryRawUnsafe(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) rows FROM "${tablename}" t`)));
    });
  }
  it('returns a ledger-derived balance, immutable detail and bounded history without GET writes', async () => {
    const f = await issued(); const before = await snapshot();
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({ studentId: f.student.id, organizationId: f.org.id, totalIssued: 1, totalExpired: 0, totalRevoked: 0, availableQuantity: 1, expiryPostingPendingCount: 0 });
    expect((await detail(f.credit.id).expect(200)).body.data).toMatchObject({ id: f.credit.id, status: 'AVAILABLE', availableQuantity: 1, expiryPostingPending: false, policyVersion: { id: f.policy.id }, absenceRequest: { id: f.absence.id }, qualifyingAttendanceRecord: { id: f.mark!.id }, transactions: [f.issue], issuanceEvidence: f.credit.issuanceEvidence });
    expect((await request(app.getHttpServer()).get(endpoint).expect(200)).body).toMatchObject({ data: [{ id: f.credit.id, absenceRequestId: f.absence.id, status: 'AVAILABLE' }], pagination: { page: 1, pageSize: 25, totalRecords: 1, totalPages: 1 } });
    expect(await snapshot()).toEqual(before);
  });
  it('uses the exact microsecond expiry boundary without requiring a posting', async () => {
    const f = await issued('2020-01-03T00:00:00.123456Z');
    await clock('2020-02-02T00:00:00.123455Z');
    expect((await balance(f.student.id).expect(200)).body.data.availableQuantity).toBe(1);
    expect((await post(f.credit.id, 'expire').expect(409)).body.error.reasonCode).toBe('CREDIT_NOT_EXPIRED');
    await clock('2020-02-02T00:00:00.123456Z'); const before = await snapshot();
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({ totalIssued: 1, totalExpired: 1, totalRevoked: 0, availableQuantity: 0, expiryPostingPendingCount: 1 });
    expect((await detail(f.credit.id).expect(200)).body.data).toMatchObject({ status: 'EXPIRED', expiryPostingPending: true });
    expect(await snapshot()).toEqual(before);
    expect((await post(f.credit.id, 'revoke').expect(409)).body.error.reasonCode).toBe('CREDIT_EXPIRED');
    const r = (await post(f.credit.id, 'expire').expect(201)).body.data; expect(r.transaction.transactionType).toBe('EXPIRE');
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({ totalExpired: 1, availableQuantity: 0, expiryPostingPendingCount: 0 });
    const [raw] = await p.$queryRaw<Array<{ exact: boolean }>>`SELECT occurred_at='2020-02-02T00:00:00.123456Z'::timestamptz AS exact FROM credit_transactions WHERE id=${r.transaction.id}::uuid`; expect(raw.exact).toBe(true);
  });
  it.each(['expire','revoke'] as const)('replays identical %s commands and rejects different-key duplicates', async action => {
    const f = await issued(); if (action === 'expire') await clock('2020-02-02T00:00:00Z');
    const key = randomUUID(); const first = (await post(f.credit.id.toUpperCase(), action, key, '  Reviewed  ').expect(201)).body.data;
    const retry = (await post(f.credit.id, action, key, 'Reviewed').expect(201)).body.data;
    expect(retry).toEqual({ ...first, duplicate: true });
    expect(first.transaction).toMatchObject({ quantity: 1, transactionType: action.toUpperCase(), createdByActorId: null, reason: action === 'revoke' ? 'Reviewed' : null });
    expect((await post(f.credit.id, action).expect(409)).body.error.reasonCode).toBe(action === 'expire' ? 'CREDIT_ALREADY_EXPIRED' : 'CREDIT_ALREADY_REVOKED');
    expect(await p.creditTransaction.count({ where: { creditId: f.credit.id } })).toBe(2);
    expect(await p.makeUpCredit.findUniqueOrThrow({ where: { id: f.credit.id } })).toEqual({ ...f.credit, issuedAt: new Date(f.credit.issuedAt), expiresAt: new Date(f.credit.expiresAt) });
    expect(await p.creditTransaction.findUniqueOrThrow({ where: { id: f.issue.id } })).toEqual({ ...f.issue, occurredAt: new Date(f.issue.occurredAt) });
    expect(await p.absenceRequest.findUniqueOrThrow({ where: { id: f.absence.id } })).toEqual(f.absence);
  });
  it('keeps revocation replay stable after expiry and rejects changed reasons and operations', async () => {
    const f = await issued(); const key = randomUUID(); const first = (await post(f.credit.id, 'revoke', key, 'Reason').expect(201)).body.data;
    expect((await post(f.credit.id, 'revoke', key, 'Different').expect(409)).body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await post(f.credit.id, 'expire', key).expect(409)).body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
    await clock('2020-03-01T00:00:00Z');
    expect((await post(f.credit.id, 'revoke', key, 'Reason').expect(201)).body.data).toEqual({ ...first, duplicate: true });
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({ totalExpired: 0, totalRevoked: 1, availableQuantity: 0, expiryPostingPendingCount: 0 });
  });
  it('preserves issuance idempotency and the withdrawal guard after a terminal posting', async () => {
    const f = await issued(); await post(f.credit.id, 'revoke').expect(201);
    expect((await post(f.credit.id, 'revoke', f.issueKey).expect(409)).body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
    const path = `/api/v1/absence-requests/${f.absence.id}/credit`;
    expect((await request(app.getHttpServer()).post(path).send({ idempotencyKey: f.issueKey }).expect(201)).body.data.duplicate).toBe(true);
    await request(app.getHttpServer()).post(path).send({ idempotencyKey: randomUUID() }).expect(409);
    expect((await request(app.getHttpServer()).post(`/api/v1/absence-requests/${f.absence.id}/withdraw`).send({ reason: 'Synthetic' }).expect(409)).body.error.reasonCode).toBe('CREDIT_ALREADY_ISSUED');
  });
  it.each(['expire','revoke'] as const)('serializes concurrent identical-key %s requests', async action => {
    const f = await issued(); if (action === 'expire') await clock('2020-02-02T00:00:00Z'); const key = randomUUID();
    const responses = await Promise.all([post(f.credit.id,action,key),post(f.credit.id,action,key),post(f.credit.id,action,key)]);
    expect(responses.map(r=>r.status)).toEqual([201,201,201]); expect(responses.filter(r=>r.body.data.duplicate)).toHaveLength(2);
    expect(new Set(responses.map(r=>r.body.data.transaction.id)).size).toBe(1);
  });
  it.each(['expire','revoke'] as const)('serializes concurrent different-key %s commands', async action => {
    const f = await issued(); if (action === 'expire') await clock('2020-02-02T00:00:00Z');
    const responses = await Promise.all([post(f.credit.id,action),post(f.credit.id,action),post(f.credit.id,action)]);
    expect(responses.filter(r=>r.status===201)).toHaveLength(1); expect(responses.filter(r=>r.status===409)).toHaveLength(2);
    expect(await p.creditTransaction.count({ where: { creditId: f.credit.id } })).toBe(2);
  });
  it.each([['2020-02-01T23:59:59.999999Z','REVOKE'],['2020-02-02T00:00:00Z','EXPIRE']] as const)('resolves expiration/revocation races at %s using locked database time', async (at, winner) => {
    const f = await issued(); await clock(at);
    const replies = await Promise.all([post(f.credit.id,'expire'),post(f.credit.id,'revoke')]);
    expect(replies.filter(r=>r.status===201)).toHaveLength(1); expect(replies.filter(r=>r.status===409)).toHaveLength(1);
    const ledger = await p.creditTransaction.findMany({ where: { creditId: f.credit.id } });
    expect(ledger).toHaveLength(2); expect(ledger.find(t=>t.transactionType!=='ISSUE')!.transactionType).toBe(winner);
    expect(ledger.reduce((sum,t)=>sum+(t.transactionType==='ISSUE'?t.quantity:-t.quantity),0)).toBe(0);
  });
  it('rejects missing, cross-tenant and malformed identities without disclosure', async () => {
    const f = await issued(); const second = await issued();
    for (const id of [f.credit.id,randomUUID()]) { await detail(id).expect(404); await post(id,'expire').expect(404); await post(id,'revoke').expect(404); }
    await balance(f.student.id).expect(404); await balance(randomUUID()).expect(404);
    expect((await request(app.getHttpServer()).get(endpoint).query({studentId:f.student.id}).expect(200)).body.data).toEqual([]);
    await detail('bad').expect(400); await balance('bad').expect(400); await post('bad','revoke').expect(400);
    expect((await request(app.getHttpServer()).get(endpoint).expect(200)).body.data.map((c:{id:string})=>c.id)).toEqual([second.credit.id]);
  });
  it('rejects invalid reasons, forbidden fields and unauthorized production mutations', async () => {
    const f = await issued();
    for(const reason of ['', '   ', null, 3, 'x'.repeat(1001)]) await post(f.credit.id,'revoke',randomUUID(),reason).expect(400);
    for(const extra of [{organizationId:f.org.id},{studentId:f.student.id},{actorId:randomUUID()},{quantity:1},{occurredAt:'2020-01-03'}]) { await post(f.credit.id,'expire',randomUUID(),undefined,extra).expect(400); await post(f.credit.id,'revoke',randomUUID(),'Reason',extra).expect(400); }
    await post(f.credit.id,'revoke','bad').expect(400);
    const before=await snapshot(), prior=process.env.NODE_ENV;
    try { process.env.NODE_ENV='production'; await post(f.credit.id,'revoke').expect(403); await post(f.credit.id,'expire').expect(403); } finally { process.env.NODE_ENV=prior; }
    expect(await snapshot()).toEqual(before);
  });
  it('paginates multiple credits deterministically and derives aggregate balances without double-counting', async () => {
    const f=await issued();
    for(let i=1;i<31;i++) {
      const {id: _session, ...sessionData}=f.session; void _session;
      const session=await p.classSession.create({data:sessionData});
      const sheet=await p.attendanceSheet.create({data:{organizationId:f.org.id,classSessionId:session.id,classGroupId:f.group.id,status:'SUBMITTED',submittedAt:new Date(),rosterSnapshottedAt:new Date()}});
      await p.attendanceRecord.create({data:{organizationId:f.org.id,attendanceSheetId:sheet.id,classSessionId:session.id,classGroupId:f.group.id,studentId:f.student.id,enrollmentId:f.enrollment.id,status:'ABSENT'}});
      const {id: _absence, ...absenceData}=f.absence; void _absence;
      const absence=await p.absenceRequest.create({data:{...absenceData,rootSessionId:session.id,resolvedSessionId:session.id,noticeEvaluation:{}}});
      await request(app.getHttpServer()).post(`/api/v1/absence-requests/${absence.id}/credit`).send({idempotencyKey:randomUUID()}).expect(201);
    }
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({totalIssued:31,availableQuantity:31});
    const list=(page:number,pageSize:number)=>request(app.getHttpServer()).get(endpoint).query({studentId:f.student.id,page,pageSize});
    const expected=(await p.makeUpCredit.findMany({where:{organizationId:f.org.id},orderBy:[{issuedAt:'asc'},{id:'asc'}]})).map(c=>c.id);
    for(const pageSize of [10,25,50]) {
      const all:string[]=[];
      for(let page=1;page<=Math.ceil(31/pageSize);page++) {
        const r=(await list(page,pageSize).expect(200)).body;
        expect(r.pagination).toEqual({page,pageSize,totalRecords:31,totalPages:Math.ceil(31/pageSize)});
        expect(r.data.length).toBeLessThanOrEqual(pageSize);all.push(...r.data.map((c:{id:string})=>c.id));
      }
      expect(all).toEqual(expected);
    }
    expect((await list(999,10).expect(200)).body.pagination.page).toBe(4);
    expect((await request(app.getHttpServer()).get(endpoint).expect(200)).body.data).toHaveLength(25);
    expect((await request(app.getHttpServer()).get(endpoint).query({studentId:randomUUID()}).expect(200)).body.pagination.totalRecords).toBe(0);
    const key=randomUUID();await post(f.credit.id,'revoke',key).expect(201);
    expect((await post(expected.find(id=>id!==f.credit.id)!,'revoke',key).expect(409)).body.error.reasonCode).toBe('IDEMPOTENCY_KEY_REUSED');
    await clock('2020-02-02T00:00:00Z');
    await post(expected.find(id=>id!==f.credit.id)!,'expire').expect(201);
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({totalIssued:31,totalExpired:30,totalRevoked:1,availableQuantity:0,expiryPostingPendingCount:29});
  });
  it('reads the database clock after waiting for the student lock', async () => {
    const f=await issued(); let release!:()=>void, held!:()=>void;
    const locked=new Promise<void>(resolve=>{held=resolve;}), unlock=new Promise<void>(resolve=>{release=resolve;});
    const holder=p.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM students WHERE id=${f.student.id}::uuid FOR UPDATE`;held();await unlock;
      await tx.$executeRawUnsafe("CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT '2020-02-02T00:00:00Z'::timestamptz $$");
    },{timeout:15000});
    await locked; const pending=post(f.credit.id,'revoke').then(r=>r);
    try {
      const deadline=Date.now()+4000;let waiting=false;
      while(Date.now()<deadline) {
        const [r]=await p.$queryRaw<Array<{waiting:boolean}>>`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%SELECT id FROM students%') waiting`;
        if(r.waiting){waiting=true;break;}
      }
      expect(waiting).toBe(true);
    } finally {release();await holder;}
    const response=await pending;expect(response.status).toBe(409);expect(response.body.error.reasonCode).toBe('CREDIT_EXPIRED');
    expect(await p.creditTransaction.count({where:{creditId:f.credit.id}})).toBe(1);
  });
  it('maps expiry crossed inside the INSERT trigger to CREDIT_EXPIRED and rolls back', async () => {
    const f=await issued();
    // Dedicated clock sequence makes the precheck precede expiry and the trigger land
    // exactly on expiry, without sleeping or accepting a client-supplied timestamp.
    // A public sequence is needed because the API transaction may use another connection.
    const sequence='credit_lifecycle_clock_'+randomUUID().replace(/-/g,'');
    await p.$executeRawUnsafe(`CREATE SEQUENCE "${sequence}"`);
    await p.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION credit_command_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT CASE WHEN nextval('${sequence}')=1 THEN '2020-02-01T23:59:59.999999Z'::timestamptz ELSE '2020-02-02T00:00:00Z'::timestamptz END $$`);
    const r=await post(f.credit.id,'revoke');
    expect(r.status).toBe(409);expect(r.body.error.reasonCode).toBe('CREDIT_EXPIRED');
    expect(await p.creditTransaction.count({where:{creditId:f.credit.id}})).toBe(1);
  });
  it('returns empty balances and validates bounded list parameters', async () => {
    const f=await fixture();
    expect((await balance(f.student.id).expect(200)).body.data).toMatchObject({totalIssued:0,totalExpired:0,totalRevoked:0,availableQuantity:0,expiryPostingPendingCount:0});
    expect((await request(app.getHttpServer()).get(endpoint).expect(200)).body).toMatchObject({data:[],pagination:{page:1,pageSize:25,totalRecords:0,totalPages:0}});
    for(const query of [{page:0},{page:1.5},{pageSize:100},{pageSize:1},{studentId:'bad'},{sortOrder:'bad'},{organizationId:f.org.id}]) await request(app.getHttpServer()).get(endpoint).query(query).expect(400);
  });
  it('rolls back the real terminal INSERT when subsequent constraint validation fails', async () => {
    const f=await issued(); const before=await snapshot();
    type Run = (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number }) => Promise<unknown>;
    const actual=p.$transaction.bind(p) as Run; const spy=jest.spyOn(p,'$transaction'); let inserted=false;
    spy.mockImplementationOnce(((work,options)=>actual(tx=>work(new Proxy(tx,{get(target,key){
      if(key==='$executeRawUnsafe') return (sql:string)=>{if(sql.startsWith('SET CONSTRAINTS')) {inserted=true;throw new Error('Synthetic post-INSERT failure');} return target.$executeRawUnsafe(sql);};
      return Reflect.get(target,key);
    }})),options)) as Run as typeof p.$transaction);
    try { await post(f.credit.id,'revoke').expect(500); expect(inserted).toBe(true); } finally {spy.mockRestore();}
    expect(await snapshot()).toEqual(before);
  });
  it('database barriers reject ledger edits, deletion and a second terminal debit', async () => {
    const f=await issued(); await post(f.credit.id,'revoke').expect(201);
    await expect(p.creditTransaction.update({where:{id:f.issue.id},data:{quantity:2}})).rejects.toThrow();
    await expect(p.creditTransaction.delete({where:{id:f.issue.id}})).rejects.toThrow();
    await expect(p.creditTransaction.create({data:{organizationId:f.org.id,studentId:f.student.id,creditId:f.credit.id,transactionType:'REVOKE',quantity:1,reason:'Duplicate',idempotencyKey:randomUUID(),commandFingerprint:'a'.repeat(64)}})).rejects.toThrow();
    expect(await p.creditTransaction.count({where:{creditId:f.credit.id}})).toBe(2);
  });
});
