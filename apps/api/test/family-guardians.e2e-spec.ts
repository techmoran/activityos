import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { GuardianMailAdapter, GuardianMailWorker } from '../src/families/guardian-mail.service';
import { invitationLink } from '../src/families/guardian-invitation';
import { ClerkIdentityService } from '../src/identity/clerk-identity.service';
import { installIdentityBoundary } from '../src/identity/identity-boundary';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Guardian invitation and student permissions (isolated PostgreSQL)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let organizationId: string;
  let otherOrganizationId: string;
  const run = randomUUID();
  const owner = 'owner-' + run;
  const outsider = 'outsider-' + run;
  const parent = 'parent-' + run;
  const recipient = 'guardian@example.test';
  const emails = { [owner]: 'owner@example.test', [outsider]: 'outsider@example.test', [parent]: recipient };
  const mail = jest.fn(async () => {});
  const api = () => request(app.getHttpServer());
  const headers = (subject: string, organization?: string) => ({
    Authorization: 'Bearer ' + subject, ...(organization ? { 'X-ActivityOS-Organization': organization } : {})
  });
  const admin = () => headers(owner, organizationId);
  const inviteCode = (id: string) => new URL(invitationLink(id)).hash.slice(1);

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (url.pathname !== '/activityos_family_test' || url.port === '5432') throw new Error('Use the dedicated family fixture database.');
    Object.assign(process.env, {
      NODE_ENV: 'test', GUARDIAN_MAIL_MODE: 'fixture',
      GUARDIAN_INVITATION_ORIGIN: 'https://activityos-family-fixture.invalid',
      GUARDIAN_INVITATION_SECRET: 'fixture-signing-material-for-family-tests-only',
      ACTIVITYOS_TERMS_URL: 'https://activityos-family-fixture.invalid/terms', ACTIVITYOS_TERMS_VERSION: 'terms-1',
      ACTIVITYOS_PRIVACY_URL: 'https://activityos-family-fixture.invalid/privacy', ACTIVITYOS_PRIVACY_VERSION: 'privacy-1',
      DEMO_ORGANIZATION_SLUG: 'missing-fixture'
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GuardianMailAdapter).useValue({ send: mail })
      .overrideProvider(ClerkIdentityService).useValue({
        authenticate: async (authorization?: string) => {
          const subject = authorization?.slice('Bearer '.length);
          if (!subject || !emails[subject]) throw new UnauthorizedException();
          return { provider: 'clerk', issuer: 'https://family-fixture.invalid', subject };
        },
        verifiedEmail: async (subject: string) => emails[subject]
      }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    installIdentityBoundary(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    db = app.get(PrismaService);

    for (const [subject, name] of [[owner, 'Family fixture'], [outsider, 'Foreign fixture']]) {
      const response = await api().post('/api/v1/workspaces').set(headers(subject)).send({
        commandKey: randomUUID(), name, organizationType: 'Dance studio', businessEmail: 'studio@example.test',
        businessPhone: '+1 555 555 0101', businessAddress: '100 Fixture Road', country: 'US', currency: 'USD',
        timezone: 'America/Chicago', acceptedTerms: true, acceptedPrivacy: true, termsVersion: 'terms-1', privacyVersion: 'privacy-1'
      }).expect(201);
      if (subject === owner) organizationId = response.body.data.id;
      else otherOrganizationId = response.body.data.id;
    }
  });
  afterAll(async () => { await app?.close(); });

  it('links a guardian to multiple students, requires explicit consent, and revokes one child without affecting siblings', async () => {
    const initialCount = await db.student.count({ where: { organizationId } });
    await api().post('/api/v1/students').set(admin()).send({
      firstName: 'Missing', lastName: 'Email',
      guardians: [{ firstName: 'Test', lastName: 'Guardian', relationship: 'Parent' }]
    }).expect(400);
    expect(await db.student.count({ where: { organizationId } })).toBe(initialCount);

    const first = (await api().post('/api/v1/students').set(admin()).send({
      firstName: 'First', lastName: 'Child',
      guardians: [
        { firstName: 'Fixture', lastName: 'Guardian', email: recipient.toUpperCase(), relationship: 'Parent', primaryContact: true },
        { firstName: 'Emergency', lastName: 'Contact', relationship: 'Relative', loginEnabled: false }
      ]
    }).expect(201)).body.data;
    const second = (await api().post('/api/v1/students').set(admin())
      .send({ firstName: 'Second', lastName: 'Child' }).expect(201)).body.data;
    const savedFamily = (await api().get('/api/v1/families?studentId=' + first.id).set(admin()).expect(200)).body.data;
    expect(savedFamily.guardians.flatMap((item: { links: { status: string }[] }) => item.links.map(link => link.status)).sort())
      .toEqual(['INVITATION_PENDING', 'LOGIN_DISABLED']);
    const guardian = await db.guardian.findFirstOrThrow({ where: { organizationId, email: recipient } });
    const originalInvite = await db.guardianInvitation.findFirstOrThrow({ where: { guardianId: guardian.id } });
    await api().post('/api/v1/students/' + second.id + '/guardians').set(admin())
      .send({ guardianId: guardian.id, relationship: 'Parent' }).expect(201);
    await api().post('/api/v1/students/' + second.id + '/guardians').set(admin())
      .send({ guardianId: guardian.id, relationship: 'Parent' }).expect(409);
    const invitations = await db.guardianInvitation.findMany({ where: { guardianId: guardian.id, revokedAt: null }, include: { notification: true } });
    expect(invitations).toHaveLength(1);
    expect(invitations[0].notification).not.toBeNull();

    const token = inviteCode(invitations[0].id);
    const review = (auth: string, value = token) => api().post('/api/v1/family/invitation/review').set(headers(auth)).send({ token: value });
    await review(outsider).expect(403);
    await review(parent, inviteCode(originalInvite.id)).expect(410);
    await review(parent, token.replace(/\.[\w-]+$/, '.' + 'x'.repeat(43))).expect(410);
    const empty = await api().get('/api/v1/family').set(headers(parent)).expect(200);
    expect(empty.body.data).toEqual([]);
    await api().get('/api/v1/students/' + first.id).set(headers(parent, organizationId)).expect(403);
    await api().get('/api/v1/family').expect(401);

    await api().put('/api/v1/organization/guardian-policy').set(admin())
      .send({ url: 'https://activityos-family-fixture.invalid/parent-policy', version: 'parent-2' }).expect(200);
    const accepted = (await review(parent).expect(201)).body.data;
    expect(accepted.students.map((item: { student: { id: string } }) => item.student.id)).toEqual(expect.arrayContaining([first.id, second.id]));
    const consent = {
      token, firstName: 'Fixture', lastName: 'Guardian', phone: '+1 555 555 0199',
      relationshipIds: accepted.students.map((item: { id: string }) => item.id),
      acceptedTerms: true, acceptedPrivacy: true, acceptedOrganizationPolicy: true,
      termsVersion: 'terms-1', privacyVersion: 'privacy-1', organizationPolicyVersion: 'parent-2'
    };
    const accept = (body: object) => api().post('/api/v1/family/invitation/accept').set(headers(parent)).send(body);
    await accept({ ...consent, acceptedTerms: false }).expect(400);
    await accept({ ...consent, organizationPolicyVersion: 'outdated' }).expect(409);
    const concurrent = await Promise.all([accept(consent), accept(consent)]);
    expect(concurrent.map(item => item.status).sort()).toEqual([201, 410]);
    const firstLink = await db.guardianStudent.findUniqueOrThrow({ where: { guardianId_studentId: { guardianId: guardian.id, studentId: first.id } } });
    const otherAdmin = headers(outsider, otherOrganizationId);
    await api().get('/api/v1/families?studentId=' + first.id).set(otherAdmin).expect(404);
    await api().patch('/api/v1/guardian-relationships/' + firstLink.id).set(otherAdmin)
      .send({ relationship: 'Parent', loginEnabled: false }).expect(404);
    await api().patch('/api/v1/families/' + guardian.id).set(otherAdmin).send({ firstName: 'Wrong' }).expect(404);
    await api().post('/api/v1/families/' + guardian.id + '/invitation/resend').set(otherAdmin).expect(404);

    const linked = (await api().get('/api/v1/family').set(headers(parent)).expect(200)).body.data;
    expect(linked.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([first.id, second.id]));
    await api().patch('/api/v1/guardian-relationships/' + firstLink.id).set(admin())
      .send({ relationship: 'Parent', loginEnabled: false }).expect(200);
    expect((await api().get('/api/v1/family').set(headers(parent)).expect(200)).body.data.map((item: { id: string }) => item.id)).toEqual([second.id]);
    await api().patch('/api/v1/guardian-relationships/' + firstLink.id).set(admin())
      .send({ relationship: 'Parent', loginEnabled: true }).expect(200);
    expect((await api().get('/api/v1/family').set(headers(parent)).expect(200)).body.data.map((item: { id: string }) => item.id)).toEqual([second.id]);
    await api().post('/api/v1/families/' + guardian.id + '/invitation/revoke').set(admin()).expect(201);
    expect(await db.guardianInvitation.count({ where: { guardianId: guardian.id, revokedAt: null, acceptedAt: null } })).toBe(0);
  });

  it('retries a failed delivery and prevents another successful dispatch of the same outbox item', async () => {
    const student = (await api().post('/api/v1/students').set(admin()).send({
      firstName: 'Delivery', lastName: 'Fixture',
      guardians: [{ firstName: 'Delivery', lastName: 'Guardian', email: 'delivery-' + run + '@example.test', relationship: 'Parent' }]
    }).expect(201)).body.data;
    const link = await db.guardianStudent.findFirstOrThrow({ where: { organizationId, studentId: student.id } });
    const invitation = await db.guardianInvitation.findFirstOrThrow({ where: { guardianId: link.guardianId } });
    const worker = app.get(GuardianMailWorker);
    mail.mockImplementationOnce(async () => { throw new Error('fixture delivery failure'); });
    await worker.drain();
    const first = await db.guardianNotification.findUniqueOrThrow({ where: { invitationId: invitation.id } });
    expect(first.attempts).toBe(1);
    expect(first.deliveredAt).toBeNull();
    expect(first.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    await db.guardianNotification.update({ where: { invitationId: invitation.id }, data: { nextAttemptAt: new Date(0) } });
    await Promise.all([worker.drain(), worker.drain()]);
    await worker.drain();
    const delivered = await db.guardianNotification.findUniqueOrThrow({ where: { invitationId: invitation.id } });
    expect(delivered.deliveredAt).not.toBeNull();
    expect(delivered.attempts).toBe(2);
    expect(mail).toHaveBeenCalledTimes(2);
    await api().post('/api/v1/families/' + link.guardianId + '/invitation/resend').set(admin()).expect(201);
    const replacement = await db.guardianInvitation.findFirstOrThrow({ where: { guardianId: link.guardianId, revokedAt: null } });
    expect(replacement.id).not.toBe(invitation.id);
    await db.guardianInvitation.update({ where: { id: replacement.id }, data: { expiresAt: new Date(0) } });
    const directory = await api().get('/api/v1/families?studentId=' + student.id).set(admin()).expect(200);
    expect(directory.body.data.guardians[0].links[0].status).toBe('EXPIRED');
    await api().post('/api/v1/families/' + link.guardianId + '/invitation/resend').set(admin()).expect(201);
    await api().post('/api/v1/families/' + link.guardianId + '/invitation/revoke').set(admin()).expect(201);

  });
  it('does not consume preview messages and serializes separate delivery workers', async () => {
    mail.mockClear();
    const student = (await api().post('/api/v1/students').set(admin()).send({firstName:'Concurrent',lastName:'Mail fixture',guardians:[{firstName:'Concurrent',lastName:'Guardian',email:'concurrent-'+run+'@example.test',relationship:'Parent'}]}).expect(201)).body.data;
    const link=await db.guardianStudent.findFirstOrThrow({where:{studentId:student.id}});
    const invitation=await db.guardianInvitation.findFirstOrThrow({where:{guardianId:link.guardianId}});
    const worker=app.get(GuardianMailWorker);
    Object.assign(process.env,{NODE_ENV:'development',GUARDIAN_MAIL_MODE:'preview',WEB_ORIGIN:'http://localhost:3000'});
    try {await worker.drain();expect((await db.guardianNotification.findUniqueOrThrow({where:{invitationId:invitation.id}})).attempts).toBe(0);expect(mail).not.toHaveBeenCalled();}
    finally {Object.assign(process.env,{NODE_ENV:'test',GUARDIAN_MAIL_MODE:'fixture'});}
    const second=new GuardianMailWorker(db,app.get(GuardianMailAdapter));
    await Promise.all([worker.drain(),second.drain()]);
    expect(mail).toHaveBeenCalledTimes(1);
    expect((await db.guardianNotification.findUniqueOrThrow({where:{invitationId:invitation.id}})).attempts).toBe(1);
  });
  it('requires explicit resend after an ambiguous attempt ages past the provider deduplication window', async () => {
    mail.mockClear();
    const student=(await api().post('/api/v1/students').set(admin()).send({firstName:'Aged',lastName:'Mail fixture',guardians:[{firstName:'Aged',lastName:'Guardian',email:'aged-'+run+'@example.test',relationship:'Parent'}]}).expect(201)).body.data;
    const link=await db.guardianStudent.findFirstOrThrow({where:{studentId:student.id}});
    const invitation=await db.guardianInvitation.findFirstOrThrow({where:{guardianId:link.guardianId}});
    await db.guardianInvitation.update({where:{id:invitation.id},data:{createdAt:new Date(Date.now()-24*3600000)}});
    await db.guardianNotification.update({where:{invitationId:invitation.id},data:{attempts:1}});
    process.env.GUARDIAN_MAIL_MODE='resend';
    try {await app.get(GuardianMailWorker).drain();expect(mail).not.toHaveBeenCalled();expect((await db.guardianNotification.findUniqueOrThrow({where:{invitationId:invitation.id}})).failedAt).not.toBeNull();}
    finally {process.env.GUARDIAN_MAIL_MODE='fixture';}
  });

  it('persists notification preferences, scopes history, and requires confirmation before resuming a queued email', async () => {
    mail.mockClear();
    await api().get('/api/v1/organization/notifications').expect(401);
    await api().get('/api/v1/organization/notifications').set(headers(parent)).expect(403);
    await api().patch('/api/v1/organization/notifications').set(headers(outsider,organizationId)).send({guardianInvitationsEnabled:false}).expect(403);
    const before=(await api().get('/api/v1/organization/notifications').set(admin()).expect(200)).body.data;
    expect(before.guardianInvitationsEnabled).toBe(true);expect(before.delivery.operational).toBe(false);
    await api().patch('/api/v1/organization/notifications').set(admin()).send({guardianInvitationsEnabled:false}).expect(200);
    expect((await api().get('/api/v1/organization/notifications').set(admin())).body.data.guardianInvitationsEnabled).toBe(false);
    const student=(await api().post('/api/v1/students').set(admin()).send({firstName:'Paused',lastName:'Mail fixture',guardians:[{firstName:'Paused',lastName:'Guardian',email:'paused-'+run+'@example.test',relationship:'Parent'}]}).expect(201)).body.data;
    const link=await db.guardianStudent.findFirstOrThrow({where:{studentId:student.id}}),invitation=await db.guardianInvitation.findFirstOrThrow({where:{guardianId:link.guardianId}});
    await app.get(GuardianMailWorker).drain();expect(mail).not.toHaveBeenCalled();expect((await db.guardianNotification.findUniqueOrThrow({where:{invitationId:invitation.id}})).attempts).toBe(0);
    await api().patch('/api/v1/organization/notifications').set(admin()).send({guardianInvitationsEnabled:true}).expect(409);
    await api().patch('/api/v1/organization/notifications').set(admin()).send({guardianInvitationsEnabled:true,resumePendingInvitations:true}).expect(200);
    await app.get(GuardianMailWorker).drain();expect(mail).toHaveBeenCalledTimes(1);
    const history=(await api().get('/api/v1/organization/notifications/history?page=1&pageSize=10').set(admin()).expect(200)).body;
    expect(history.data.some((row:{id:string})=>row.id===invitation.id)).toBe(true);expect(JSON.stringify(history)).not.toContain('fixture-signing');expect(JSON.stringify(history)).not.toContain('token');
    const foreign=(await api().get('/api/v1/organization/notifications/history').set(headers(outsider,otherOrganizationId)).expect(200)).body;expect(foreign.data.some((row:{id:string})=>row.id===invitation.id)).toBe(false);
    const policy=await db.organizationMakeUpPolicyVersion.findMany({where:{organizationId}});expect(policy).toEqual([]);
  });

  it('searches linked student names, guardian names, email and normalized phone numbers within the organization',async()=>{
    const suffix=randomUUID().slice(0,8),lastName='Directory'+suffix;
    const student=await db.student.create({data:{organizationId,firstName:'Aurora',lastName}});
    const guardian=await db.guardian.create({data:{organizationId,firstName:'Ana',lastName,email:'directory-'+suffix+'@example.test',phone:'+1 (425) 555-0134'}});
    await db.guardianStudent.create({data:{organizationId,guardianId:guardian.id,studentId:student.id,relationship:'Parent',loginEnabled:false}});
    await db.guardian.create({data:{organizationId:otherOrganizationId,firstName:'Ana',lastName,email:'foreign-'+suffix+'@example.test',phone:'+1 (425) 555-0134'}});
    const before=await Promise.all([db.guardianInvitation.count({where:{organizationId}}),db.guardianNotification.count(),db.guardianStudentGrant.count({where:{organizationId}})]);
    for(const search of['Aurora '+lastName,'ana '+lastName,guardian.email!,'4255550134','(425) 555-0134']){
      const response=await api().get('/api/v1/families').query({search,pageSize:10}).set(admin()).expect(200);
      expect(response.body.data.guardians.map((g:any)=>g.id)).toEqual([guardian.id]);expect(response.body.data.pagination).toMatchObject({totalRecords:1,pageSize:10,totalPages:1});
    }
    for(const search of['%',"' OR 1=1 --"]){const response=await api().get('/api/v1/families').query({search}).set(admin()).expect(200);expect(response.body.data.guardians).toHaveLength(0)}
    const after=await Promise.all([db.guardianInvitation.count({where:{organizationId}}),db.guardianNotification.count(),db.guardianStudentGrant.count({where:{organizationId}})]);expect(after).toEqual(before);
  });
  it('provides accurate bounded pagination and preserves invitation and student filters',async()=>{
    const lastName='Page'+randomUUID().slice(0,8),student=await db.student.create({data:{organizationId,firstName:'Pagination',lastName}});
    for(let i=0;i<13;i++){const guardian=await db.guardian.create({data:{organizationId,firstName:'Contact'+String(i).padStart(2,'0'),lastName}});await db.guardianStudent.create({data:{organizationId,guardianId:guardian.id,studentId:student.id,relationship:'Parent',loginEnabled:false}})}
    const first=(await api().get('/api/v1/families').query({search:lastName,pageSize:10,page:1}).set(admin()).expect(200)).body.data;
    const second=(await api().get('/api/v1/families').query({search:lastName,pageSize:10,page:2}).set(admin()).expect(200)).body.data;
    expect(first.guardians).toHaveLength(10);expect(second.guardians).toHaveLength(3);expect(first.pagination).toEqual({page:1,pageSize:10,totalRecords:13,totalPages:2});expect(first.hasNext).toBe(true);expect(second.hasNext).toBe(false);
    const again=(await api().get('/api/v1/families').query({studentId:student.id,pageSize:10,page:1}).set(admin()).expect(200)).body.data;expect(again.guardians.map((g:any)=>g.id)).toEqual(first.guardians.map((g:any)=>g.id));
    const filtered=(await api().get('/api/v1/families').query({search:lastName,invitation:'OPEN'}).set(admin()).expect(200)).body.data;expect(filtered.pagination.totalRecords).toBe(0);
    await api().get('/api/v1/families?pageSize=11').set(admin()).expect(400);
  });

  it('limits family notification visibility and retries to authorized workspace administrators',async()=>{
    const g=await db.guardian.create({data:{organizationId,firstName:'Visibility',lastName:'Fixture'}});
    const path='/api/v1/families/'+g.id+'/notifications';
    await api().get(path).set(admin()).expect(200);
    await api().get(path).set(headers(parent,organizationId)).expect(403);
    await api().get(path).set(headers(outsider,otherOrganizationId)).expect(404);
    await api().post(path+'/'+randomUUID()+'/retry').set(headers(parent,organizationId)).send({kind:'BOOKING',confirmed:true,idempotencyKey:randomUUID()}).expect(403);
  });

});
