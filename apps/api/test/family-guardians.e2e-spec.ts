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
});
