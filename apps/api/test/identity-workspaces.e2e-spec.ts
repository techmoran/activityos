import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { shiftDate } from '../src/class-groups/scheduling-safety.service';
import { getTodayInTimezone } from '../src/class-sessions/session-time';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { ClerkIdentityService } from '../src/identity/clerk-identity.service';
import { claimExistingOrganization } from '../src/identity/claim-existing-organization';
import { installIdentityBoundary } from '../src/identity/identity-boundary';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Authenticated workspace API (isolated PostgreSQL, fixture authentication)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let tenantA: string;
  let tenantB: string;
  let alice: string;
  let bob: string;
  const sessionA = 'fixture-user-a-' + randomUUID();
  const sessionB = 'fixture-user-b-' + randomUUID();
  const issuer = 'https://activityos-auth-test.invalid';
  const api = () => request(app.getHttpServer());
  const path = (route: string) => '/api/v1' + route;

  function headers(session: string, organizationId?: string) {
    return {
      Authorization: 'Bearer ' + session,
      ...(organizationId ? { 'X-ActivityOS-Organization': organizationId } : {})
    };
  }

  function registration(name: string) {
    return {
      commandKey: randomUUID(), name, organizationType: 'Dance studio', businessEmail: 'studio@example.test',
      businessPhone: '+1 555 555 0101', businessAddress: '10 Fixture Street', country: 'US',
      currency: 'USD', timezone: 'America/Chicago', acceptedTerms: true, termsVersion: 'fixture-terms-1',
      acceptedPrivacy: true, privacyVersion: 'fixture-privacy-1'
    };
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (url.pathname !== '/activityos_identity_test' || url.port === '5432') throw new Error('Use the dedicated identity fixture database.');
    Object.assign(process.env, {
      NODE_ENV: 'test', MAKE_UP_BOOKING_ADMIN_ENABLED: 'true', RECURRING_SCHEDULING_ENABLED: 'true',
      SCHEDULING_SAFETY_ENABLED: 'true', ACTIVITYOS_TERMS_URL: 'https://activityos-auth-test.invalid/terms',
      ACTIVITYOS_TERMS_VERSION: 'fixture-terms-1', ACTIVITYOS_PRIVACY_URL: 'https://activityos-auth-test.invalid/privacy',
      ACTIVITYOS_PRIVACY_VERSION: 'fixture-privacy-1', DEMO_ORGANIZATION_SLUG: 'missing-fixture-slug'
    });
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ClerkIdentityService)
      .useValue({
        authenticate: async (value?: string) => {
          const subject = value?.slice('Bearer '.length);
          if (value !== 'Bearer ' + sessionA && value !== 'Bearer ' + sessionB) throw new UnauthorizedException();
          return { provider: 'clerk', issuer, subject };
        },
        // Two identities sharing a verified address still get different internal accounts.
        verifiedEmail: async () => 'shared@example.test'
      }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    installIdentityBoundary(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    db = app.get(PrismaService);
  });

  afterAll(async () => { await app?.close(); });

  it('denies unauthenticated and unscoped operations without granting existing organization ownership', async () => {
    await api().get(path('/health')).expect(200);
    await api().get(path('/students')).expect(401);
    await api().get(path('/students')).set(headers('untrusted', randomUUID())).expect(401);
    await api().get(path('/students')).set(headers(sessionA)).expect(403);
    const [first, replay, other] = await Promise.all([
      api().get(path('/workspaces')).set(headers(sessionA)).expect(200),
      api().get(path('/workspaces')).set(headers(sessionA)).expect(200),
      api().get(path('/workspaces')).set(headers(sessionB)).expect(200)
    ]);
    alice = first.body.data.accountId;
    bob = other.body.data.accountId;
    expect(first.body.data.workspaces).toEqual([]);
    expect(replay.body.data.accountId).toBe(alice);
    expect(bob).not.toBe(alice);
    const demo = await db.organization.findUniqueOrThrow({ where: { slug: 'demo-dance-academy' } });
    await api().get(path('/organization')).set(headers(sessionA, demo.id)).expect(403);
  });

  it('provisions organization, timezone snapshot and owner atomically across concurrent retries', async () => {
    const payload = registration('Fixture Workspace A');
    const [created, replay] = await Promise.all([1, 2].map(() =>
      api().post(path('/workspaces')).set(headers(sessionA)).send(payload).expect(201)));
    tenantA = created.body.data.id;
    expect(replay.body.data.id).toBe(tenantA);
    await api().post(path('/workspaces')).set(headers(sessionA)).send({ ...payload, name: 'Changed retry' }).expect(409);
    await api().post(path('/workspaces')).set(headers(sessionA)).send({ ...registration('Invalid'), timezone: 'Invalid/Zone' }).expect(400);
    expect(await db.organizationRegistration.count({ where: { accountId: alice } })).toBe(1);
    const fresh = { organizationId: tenantA };
    const recordCounts = await Promise.all([
      db.student.count({ where: fresh }), db.instructor.count({ where: fresh }),
      db.classGroup.count({ where: fresh }), db.classSession.count({ where: fresh }),
      db.attendanceSheet.count({ where: fresh }), db.attendanceRecord.count({ where: fresh }),
      db.absenceRequest.count({ where: fresh }), db.makeUpCredit.count({ where: fresh }),
      db.makeUpBooking.count({ where: fresh })
    ]);
    expect(recordCounts).toEqual(new Array(recordCounts.length).fill(0));
    const dashboard = await api().get(path('/dashboard/summary')).set(headers(sessionA, tenantA)).expect(200);
    expect(dashboard.body.data.counts).toEqual({ students: 0, instructors: 0, classGroups: 0 });
    expect(await db.organizationTimezoneVersion.count({ where: { organizationId: tenantA, timezone: payload.timezone } })).toBe(1);
    const second = await api().post(path('/workspaces')).set(headers(sessionB)).send(registration('Fixture Workspace B')).expect(201);
    tenantB = second.body.data.id;
    await api().get(path('/organization')).set(headers(sessionA, tenantA)).expect(200);
    await api().get(path('/organization')).set(headers(sessionA, tenantB)).expect(403);
  });

  it('switches an account between workspaces, enforces owner and administrator boundaries, and revokes access', async () => {
    const a = headers(sessionA, tenantA);
    const b = headers(sessionB, tenantB);
    await api().put(path('/organization/memberships/' + alice)).set(b).send({ roles: ['OWNER'] }).expect(400);
    await api().put(path('/organization/memberships/' + alice)).set(b).send({ roles: ['INSTRUCTOR', 'FINANCE_MANAGER'] }).expect(200);
    await api().get(path('/dashboard/summary')).set(headers(sessionA, tenantB)).expect(403);
    await api().put(path('/organization/memberships/' + alice)).set(b).send({ roles: ['ADMINISTRATOR', 'INSTRUCTOR'] }).expect(200);
    const directory = await api().get(path('/workspaces')).set(a).expect(200);
    expect(directory.body.data.workspaces).toEqual([
      expect.objectContaining({ id: tenantA, roles: ['OWNER'], access: true }),
      expect.objectContaining({ id: tenantB, roles: expect.arrayContaining(['ADMINISTRATOR', 'INSTRUCTOR']), access: true })
    ]);
    const [home, other] = await Promise.all([
      api().get(path('/organization')).set(a).expect(200),
      api().get(path('/organization')).set(headers(sessionA, tenantB)).expect(200)
    ]);
    expect(home.body.data.id).toBe(tenantA);
    expect(other.body.data.id).toBe(tenantB);
    await api().get(path('/organization/memberships')).set(headers(sessionA, tenantB)).expect(403);
    await api().delete(path('/organization/memberships/' + alice)).set(b).expect(200);
    await api().get(path('/organization')).set(headers(sessionA, tenantB)).expect(403);
    await api().get(path('/organization')).set(a).expect(200);
  });

  it('rejects foreign record IDs across directories, enrollments, scheduling, attendance, absences, credits and bookings', async () => {
    const a = headers(sessionA, tenantA);
    const b = headers(sessionB, tenantB);
    const teacher = await db.instructor.create({ data: { organizationId: tenantB, firstName: 'Tenant B', lastName: 'Teacher' } });
    const group = await db.classGroup.create({ data: { organizationId: tenantB, name: 'Tenant B group', instructorId: teacher.id, capacity: 5 } });
    const student = await db.student.create({ data: { organizationId: tenantB, firstName: 'Tenant B', lastName: 'Student' } });
    const enrollment = await db.enrollment.create({ data: { organizationId: tenantB, studentId: student.id, classGroupId: group.id } });
    const date = shiftDate(getTodayInTimezone('America/Chicago'), 3);
    const session = (await api().post(path('/class-sessions')).set(b).send({
      classGroupId: group.id, instructorId: teacher.id, sessionDate: date, startTime: '10:00', endTime: '11:00'
    }).expect(201)).body.data;
    const attendance = await api().post(path('/class-sessions/' + session.id + '/attendance/initialize')).set(b).expect(201);
    expect(attendance.body.data.records).toHaveLength(1);

    const reads = [
      '/students/' + student.id, '/instructors/' + teacher.id, '/class-groups/' + group.id,
      '/enrollments/' + enrollment.id, '/class-sessions/' + session.id, '/class-sessions/' + session.id + '/attendance',
      '/class-groups/' + group.id + '/attendance-sections',
      '/students/' + student.id + '/attendance/history?fromDate=' + date + '&toDate=' + date,
      '/students/' + student.id + '/make-up-credit-balance'
    ];
    for (const route of reads) await api().get(path(route)).set(a).expect(404);
    await api().patch(path('/students/' + student.id)).set(a).send({ firstName: 'Wrong tenant' }).expect(404);
    await api().patch(path('/instructors/' + teacher.id)).set(a).send({ lastName: 'Wrong tenant' }).expect(404);
    await api().post(path('/class-sessions/' + session.id + '/cancel')).set(a).send({ reason: 'Wrong tenant' }).expect(404);
    await api().post(path('/class-sessions/' + session.id + '/attendance/initialize')).set(a).expect(404);
    await api().post(path('/absence-requests')).set(a)
      .send({ studentId: student.id, sessionId: session.id, reason: 'Fixture absence', idempotencyKey: randomUUID() }).expect(404);
    const absence = (await api().post(path('/absence-requests')).set(b)
      .send({ studentId: student.id, sessionId: session.id, reason: 'Fixture absence', idempotencyKey: randomUUID() }).expect(201)).body.data;
    await api().get(path('/absence-requests/' + absence.request.id)).set(a).expect(404);
    await api().get(path('/absence-requests/' + absence.request.id + '/credit-eligibility')).set(a).expect(404);
    await api().post(path('/make-up-bookings')).set(a).send({
      studentId: student.id, creditId: randomUUID(), destinationSessionId: session.id, idempotencyKey: randomUUID()
    }).expect(404);

    const found = await db.student.findUniqueOrThrow({ where: { id: student.id } });
    expect(found.firstName).toBe('Tenant B');
    expect((await db.classSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('SCHEDULED');
    const calendar = await api().get(path('/class-sessions/calendar')).set(a).query({ fromDate: date, toDate: date }).expect(200);
    expect(calendar.body.data.entries).toEqual([]);
  });
  it('requires an explicit platform owner claim and preserves the existing organization data', async () => {
    const existing = await db.organization.create({
      data: { slug: 'existing-' + randomUUID(), name: 'Existing fixture academy', timezone: 'Pacific/Auckland' }
    });
    const student = await db.student.create({ data: { organizationId: existing.id, firstName: 'Existing', lastName: 'Student' } });
    const principal = { provider: 'clerk', issuer, subject: sessionA };
    await api().get(path('/students/' + student.id)).set(headers(sessionA, existing.id)).expect(403);
    await expect(claimExistingOrganization(db, existing.slug, principal)).resolves.toBe(existing.name);
    await expect(claimExistingOrganization(db, existing.slug, principal)).resolves.toBe(existing.name);
    await expect(claimExistingOrganization(db, existing.slug, { ...principal, subject: sessionB })).rejects.toThrow(/ownership history/);
    await api().get(path('/students/' + student.id)).set(headers(sessionA, existing.id)).expect(200);
    await api().get(path('/students/' + student.id)).set(headers(sessionB, existing.id)).expect(403);
    expect(await db.organization.findUnique({ where: { id: existing.id } })).toEqual(existing);
    expect(await db.student.findUnique({ where: { id: student.id } })).toEqual(student);
  });

  it('registers with the versioned localhost development policies and keeps them disabled in production', async () => {
    const previous = process.env;
    process.env = { ...previous, NODE_ENV: 'development', ACTIVITYOS_LOCAL_POLICIES: 'true', WEB_ORIGIN: 'http://localhost:3000' };
    for (const key of ['ACTIVITYOS_TERMS_URL', 'ACTIVITYOS_TERMS_VERSION', 'ACTIVITYOS_PRIVACY_URL', 'ACTIVITYOS_PRIVACY_VERSION']) {
      delete process.env[key];
    }
    try {
      const directory = await api().get(path('/workspaces')).set(headers(sessionA)).expect(200);
      const { terms, privacy } = directory.body.data.legal;
      expect(terms.url).toBe('http://localhost:3000/dev-policies/terms');
      expect(privacy.url).toBe('http://localhost:3000/dev-policies/privacy');
      const payload = { ...registration('Local Policy Fixture'), termsVersion: terms.version, privacyVersion: privacy.version };
      const response = await api().post(path('/workspaces')).set(headers(sessionA)).send(payload).expect(201);
      const receipt = await db.organizationRegistration.findUniqueOrThrow({ where: { organizationId: response.body.data.id } });
      expect(receipt).toMatchObject({ termsVersion: 'local-terms-v1', privacyVersion: 'local-privacy-v1' });

      process.env.NODE_ENV = 'production';
      const production = await api().get(path('/workspaces')).set(headers(sessionA)).expect(200);
      expect(production.body.data.legal).toBeNull();
      await api().post(path('/workspaces')).set(headers(sessionA)).send({ ...payload, commandKey: randomUUID() }).expect(503);
    } finally { process.env = previous; }
  });

  it('blocks unapproved pilot registration before creating an organization and checks current verified email', async () => {
    const oldMode=process.env.ACTIVITYOS_REGISTRATION_MODE, oldEmails=process.env.ACTIVITYOS_PILOT_OWNER_EMAILS;
    const count=await db.organization.count();
    try {
      process.env.ACTIVITYOS_REGISTRATION_MODE='invite-only';process.env.ACTIVITYOS_PILOT_OWNER_EMAILS='other@example.test';
      const denied=await api().post(path('/workspaces')).set(headers(sessionA)).send(registration('Blocked pilot')).expect(403);
      expect(denied.body.error.message).toContain('invite-only');
      expect(await db.organization.count()).toBe(count);
      process.env.ACTIVITYOS_PILOT_OWNER_EMAILS=' SHARED@example.test ';
      const payload=registration('Approved pilot');
      const created=await api().post(path('/workspaces')).set(headers(sessionA)).send(payload).expect(201);
      const replay=await api().post(path('/workspaces')).set(headers(sessionA)).send(payload).expect(201);
      expect(replay.body.data.id).toBe(created.body.data.id);
      expect(await db.organization.count()).toBe(count+1);
    } finally {
      if(oldMode===undefined)delete process.env.ACTIVITYOS_REGISTRATION_MODE;else process.env.ACTIVITYOS_REGISTRATION_MODE=oldMode;
      if(oldEmails===undefined)delete process.env.ACTIVITYOS_PILOT_OWNER_EMAILS;else process.env.ACTIVITYOS_PILOT_OWNER_EMAILS=oldEmails;
    }
  });


});
