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
import { installIdentityBoundary } from '../src/identity/identity-boundary';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Parent portal with real PostgreSQL rules and fixture authentication', () => {
  let app: INestApplication;
  let db: PrismaService;
  let accountId: string;
  const identity = 'parent-' + randomUUID();
  const adminIdentity = 'instructor-fixture-' + randomUUID();
  const admin = { Authorization: 'Bearer ' + adminIdentity };
  const auth = { Authorization: 'Bearer ' + identity };
  const api = () => request(app.getHttpServer());
  const parent = (studentId: string, path: string) => '/api/v1/family/students/' + studentId + path;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (url.pathname !== '/activityos_parent_test' || url.port === '5432') throw new Error('Use the dedicated parent fixture database.');
    Object.assign(process.env, { NODE_ENV: 'test', GUARDIAN_MAIL_MODE: 'fixture', DEMO_ORGANIZATION_SLUG: 'parent-test-missing-demo' });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ClerkIdentityService).useValue({
        authenticate: async (value?: string) => {
          if (value !== auth.Authorization && value !== admin.Authorization) throw new UnauthorizedException();
          return { provider: 'clerk', issuer: 'https://parent-fixture.invalid', subject: value === auth.Authorization ? identity : adminIdentity };
        },
        verifiedEmail: async () => 'parent-portal@example.test'
      }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    installIdentityBoundary(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    db = app.get(PrismaService);
    const result = await api().get('/api/v1/workspaces').set(auth).expect(200);
    accountId = result.body.data.accountId;
  });
  afterAll(async () => { await app?.close(); });

  async function fixture(label: string, authorize = true) {
    const org = await db.organization.create({
      data: { slug: 'parent-fixture-' + randomUUID(), name: label, timezone: 'UTC', businessEmail: 'studio@example.test' }
    });
    const student = await db.student.create({ data: { organizationId: org.id, firstName: label, lastName: 'Student' } });
    const contact = await db.guardian.create({ data: { organizationId: org.id, firstName: 'Fixture', lastName: 'Parent', email: 'parent-portal@example.test' } });
    const link = await db.guardianStudent.create({ data: { organizationId: org.id, guardianId: contact.id, studentId: student.id, relationship: 'Parent' } });
    if (authorize) await db.guardianStudentGrant.create({ data: { relationshipId: link.id, organizationId: org.id, accountId } });
    const instructor = await db.instructor.create({ data: { organizationId: org.id, firstName: 'Fixture', lastName: 'Teacher' } });
    const group = await db.classGroup.create({ data: { organizationId: org.id, instructorId: instructor.id, name: 'Fixture class', capacity: 10 } });
    await db.enrollment.create({ data: { organizationId: org.id, studentId: student.id, classGroupId: group.id, enrolledAt: new Date('2020-01-01') } });
    const session = async (days: number) => {
      const day = shiftDate(getTodayInTimezone('UTC'), days);
      return db.classSession.create({ data: { organizationId: org.id, classGroupId: group.id, instructorId: instructor.id,
        origin: 'MANUAL_ONE_TIME', sessionDate: new Date(day), startTime: '15:00', endTime: '16:00',
        timeZone: 'UTC', startsAt: new Date(day + 'T15:00:00Z'), endsAt: new Date(day + 'T16:00:00Z'),
        location: 'Studio A', acceptMakeUpBookings: true } });
    };
    return { org, student, instructor, group, link, session };
  }

  it('scopes children across organizations, rejects arbitrary IDs, and immediately enforces revocation', async () => {
    const home = await fixture('First organization');
    const sibling = await fixture('Second organization');
    const stranger = await fixture('Unrelated organization', false);
    const session = await home.session(4);
    await stranger.session(4);
    const response = await api().get('/api/v1/family').set(auth).expect(200);
    expect(response.body.data.map((student: { id: string }) => student.id).sort()).toEqual([home.student.id, sibling.student.id].sort());
    await api().get(parent(home.student.id, '/dashboard')).expect(401);
    for (const path of ['/dashboard', '/attendance', '/makeups', '/account', '/contact', '/policies', '/preferences']) {
      await api().get(parent(stranger.student.id, path)).set(auth).expect(404);
    }
    await api().get('/api/v1/students/' + home.student.id).set({ ...auth, 'X-ActivityOS-Organization': home.org.id }).expect(403);
    const scoped = await api().get(parent(home.student.id, '/dashboard')).set({ ...auth, 'X-ActivityOS-Organization': stranger.org.id }).expect(200);
    expect(scoped.body.data.organization.id).toBe(home.org.id);
    expect(scoped.body.data.sessions).toEqual([expect.objectContaining({ key: session.id, location: 'Studio A', attending: null })]);
    await api().put(parent(home.student.id, '/participation')).set(auth).send({ occurrenceKey: session.id, attending: false }).expect(200);
    const after = await api().get(parent(home.student.id, '/dashboard')).set(auth).expect(200);
    expect(after.body.data.sessions[0].attending).toBe(false);
    expect(await db.attendanceRecord.count({ where: { organizationId: home.org.id } })).toBe(0);
    await api().put(parent(home.student.id, '/preferences')).set(auth).send({ emailReminders: true, bookingNotifications: false }).expect(200);
    const settings = await api().get(parent(sibling.student.id, '/preferences')).set(auth).expect(200);
    expect(settings.body.data).toEqual({ emailReminders: true, bookingNotifications: false, scheduleChanges:false });
    await api().put(parent(home.student.id, '/preferences')).set(auth).send({emailReminders:true,bookingNotifications:false,scheduleChanges:true}).expect(200);
    await api().put(parent(home.student.id, '/preferences')).set(auth).send({emailReminders:false,bookingNotifications:true}).expect(200);
    const readback=await api().get(parent(sibling.student.id, '/preferences')).set(auth).expect(200);
    expect(readback.body.data).toEqual({emailReminders:false,bookingNotifications:true,scheduleChanges:true});
    await api().put(parent(home.student.id, '/preferences')).set(auth).send({emailReminders:false,bookingNotifications:true,scheduleChanges:null}).expect(400);
    const account = await api().get(parent(home.student.id, '/account')).set(auth).expect(200);
    expect(account.body.data.verifiedEmail).toBe('parent-portal@example.test');
    await api().patch(parent(home.student.id, '/account')).set(auth).send({ firstName: 'Fixture', lastName: 'Parent', email: 'other@example.test' }).expect(400);

    await db.guardianStudent.update({ where: { id: home.link.id }, data: { loginEnabled: false } });
    await api().get(parent(home.student.id, '/dashboard')).set(auth).expect(404);
    await api().put(parent(home.student.id, '/participation')).set(auth).send({ occurrenceKey: session.id, attending: true }).expect(404);
    await api().get(parent(sibling.student.id, '/dashboard')).set(auth).expect(200);
  });

  it('reports absence and books or cancels earlier replacements using the existing policy and ledger', async () => {
    const own = await fixture('Make-up organization');
    const other = await fixture('Other make-up organization');
    const [source, replacement, foreign] = await Promise.all([own.session(8), own.session(4), other.session(4)]);
    const policy = await db.organizationMakeUpPolicyVersion.create({
      data: { organizationId: own.org.id, version: 1, effectiveFrom: new Date('2020-01-01'), creditsEnabled: true }
    });
    await db.$executeRaw`INSERT INTO make_up_policy_rules(organization_id,policy_version_id,minimum_notice_hours,enabled)
      VALUES (${own.org.id}::uuid,${policy.id}::uuid,24,true)`;
    const report = (key: string) => api().post(parent(own.student.id, '/absences')).set(auth)
      .send({ occurrenceKey: key, reason: 'Fixture absence', idempotencyKey: randomUUID() });
    await report(foreign.id).expect(404);
    const notice = await report(source.id).expect(201);
    expect(notice.body.data).toMatchObject({ eligibility: 'ELIGIBLE_PENDING_ATTENDANCE', availableQuantity: 1, notice: 'ON_TIME' });
    const list = await api().get(parent(own.student.id, '/makeups')).set(auth).expect(200);
    expect(list.body.data.availableQuantity).toBe(1);
    const creditId = list.body.data.notices[0].creditId;
    await api().get(parent(other.student.id, '/makeups/' + creditId + '/eligible')).set(auth).expect(404);
    const options = await api().get(parent(own.student.id, '/makeups/' + creditId + '/eligible')).set(auth).expect(200);
    expect(options.body.data.sessions.map((row: { session: { id: string } }) => row.session.id)).toEqual([replacement.id]);
    const book = (destinationSessionId: string) => api().post(parent(own.student.id, '/makeups/bookings')).set(auth)
      .send({ creditId, destinationSessionId, idempotencyKey: randomUUID() });
    const rejected = await book(foreign.id);
    expect([404, 409]).toContain(rejected.status);
    const confirmed = await book(replacement.id).expect(201);
    const bookingId = confirmed.body.data.id;
    const upcoming = await api().get(parent(own.student.id, '/makeups?upcoming=true')).set(auth).expect(200);
    expect(upcoming.body.data.bookings[0]).toMatchObject({ id: bookingId,
      source: { absenceId: notice.body.data.id, classGroupName: own.group.name },
      currentSession: { id: replacement.id, location: 'Studio A' } });
    const cancellation = { cancellationReason: 'Fixture cancellation', idempotencyKey: randomUUID() };
    await api().post(parent(other.student.id, '/makeups/bookings/' + bookingId + '/cancel')).set(auth).send(cancellation).expect(404);
    await api().post(parent(own.student.id, '/makeups/bookings/' + bookingId + '/cancel')).set(auth).send(cancellation).expect(201);
    expect((await api().get(parent(own.student.id, '/makeups')).set(auth).expect(200)).body.data.availableQuantity).toBe(1);
    const history = await api().get(parent(own.student.id, '/attendance')).set(auth).expect(200);
    expect(history.body.data.entries).toEqual([]);
    await api().get(parent(own.student.id, '/attendance?fromDate=2026-99-99')).set(auth).expect(400);
  });
  it('returns submitted attendance in the requested date range and excludes draft sheets', async () => {
    const own = await fixture('Official attendance organization');
    const operator = await api().get('/api/v1/workspaces').set(admin).expect(200);
    await db.organizationMembership.create({ data: {
      organizationId: own.org.id, accountId: operator.body.data.accountId, roles: { create: { role: 'OWNER' } }
    } });
    const adminScope = { ...admin, 'X-ActivityOS-Organization': own.org.id };
    const [official, draft] = await Promise.all([own.session(-2), own.session(-1)]);
    const sessionPath = (id: string) => '/api/v1/class-sessions/' + id + '/attendance';
    const saved = await api().post(sessionPath(official.id) + '/initialize').set(adminScope).expect(201);
    await api().post(sessionPath(draft.id) + '/initialize').set(adminScope).expect(201);
    const state = saved.body.data;
    await api().patch(sessionPath(official.id)).set(adminScope).send({
      expectedRevision: state.sheet.revision, rosterVersion: state.rosterVersion,
      updates: [{ recordId: state.records[0].id, status: 'PRESENT' }]
    }).expect(200);
    const updated = (await api().get(sessionPath(official.id)).set(adminScope).expect(200)).body.data;
    await api().post(sessionPath(official.id) + '/submit').set(adminScope)
      .send({ expectedRevision: updated.sheet.revision, rosterVersion: updated.rosterVersion }).expect(201);
    const history = await api().get(parent(own.student.id, '/attendance')).set(auth).expect(200);
    expect(history.body.data.entries).toEqual([expect.objectContaining({ attendanceStatus: 'PRESENT' })]);
    expect(history.body.data.summary.presentCount).toBe(1);
    const day = draft.sessionDate.toISOString().slice(0, 10);
    const filtered = await api().get(parent(own.student.id, '/attendance')).query({ fromDate: day, toDate: day }).set(auth).expect(200);
    expect(filtered.body.data.entries).toEqual([]);
  });

});
