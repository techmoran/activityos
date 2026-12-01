import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { BillingService } from '../src/billing/billing.service';
import { addDays, dateKey, localDate, period } from '../src/billing/billing-calendar';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { ClerkIdentityService } from '../src/identity/clerk-identity.service';
import { installIdentityBoundary } from '../src/identity/identity-boundary';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Holiday calendar and Phase 1 billing against disposable PostgreSQL', () => {
  let app: INestApplication;
  let db: PrismaService;
  const issuer = 'https://billing-fixture.invalid';
  const adminId = randomUUID();
  const parentId = randomUUID();
  const api = () => request(app.getHttpServer());
  const billing = '/api/v1/billing';
  const parent = (id: string) => '/api/v1/family/students/' + id + '/billing';
  const headers = (org: string) => ({Authorization: 'Bearer ' + adminId, 'X-ActivityOS-Organization': org});
  const parentHeaders = {Authorization: 'Bearer ' + parentId};

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (url.pathname !== '/activityos_billing_test' || url.port === '5432') throw new Error('Use the disposable billing fixture database.');
    Object.assign(process.env, {RECURRING_SCHEDULING_ENABLED: 'true', SCHEDULING_SAFETY_ENABLED: 'true'});
    const module = await Test.createTestingModule({imports: [AppModule]}).overrideProvider(ClerkIdentityService).useValue({
      authenticate: async (authorization?: string) => {
        const subject = authorization?.slice(7);
        if (subject !== adminId && subject !== parentId) throw new UnauthorizedException();
        return {provider: 'clerk', issuer, subject};
      },
      verifiedEmail: async () => 'billing-fixture@example.test'
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    installIdentityBoundary(app);
    app.useGlobalPipes(new ValidationPipe({whitelist: true, forbidNonWhitelisted: true, transform: true}));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    db = app.get(PrismaService);
  });
  afterAll(async () => {await app?.close();});

  it('projects six months, consolidates quarterly charges and protects authorization, snapshots and ledger balances', async () => {
    const org = await db.organization.create({data: {name: 'Fixture Studio', slug: randomUUID(), timezone: 'UTC'}});
    const other = await db.organization.create({data: {name: 'Other studio', slug: randomUUID(), timezone: 'UTC'}});
    const admin = await db.userAccount.create({data: {identities: {create: {provider: 'clerk', issuer, subject: adminId, verifiedEmail: 'admin@example.test'}}}});
    await db.organizationMembership.create({data: {organizationId: org.id, accountId: admin.id, roles: {create: {role: 'OWNER'}}}});
    const family = await db.userAccount.create({data: {identities: {create: {provider: 'clerk', issuer, subject: parentId, verifiedEmail: 'billing-fixture@example.test'}}}});
    const first = await db.student.create({data: {organizationId: org.id, firstName: 'First', lastName: 'Fixture'}});
    const second = await db.student.create({data: {organizationId: org.id, firstName: 'Second', lastName: 'Fixture'}});
    const stranger = await db.student.create({data: {organizationId: other.id, firstName: 'Other', lastName: 'Fixture'}});
    const guardian = await db.guardian.create({data: {organizationId: org.id, firstName: 'Fixture', lastName: 'Parent'}});
    const link = await db.guardianStudent.create({data: {organizationId: org.id, guardianId: guardian.id, studentId: first.id, relationship: 'Parent'}});
    await db.guardianStudentGrant.create({data: {organizationId: org.id, accountId: family.id, relationshipId: link.id}});
    const instructor = await db.instructor.create({data: {organizationId: org.id, firstName: 'Fixture', lastName: 'Instructor'}});
    const semi = await db.classGroup.create({data: {organizationId: org.id, instructorId: instructor.id, name: 'Semi-annual Ballet', capacity: 10}});
    const quarter = await db.classGroup.create({data: {organizationId: org.id, instructorId: instructor.id, name: 'Quarterly Jazz', capacity: 10}});
    const timezone = await db.organizationTimezoneVersion.create({data: {organizationId: org.id, timezone: 'UTC', effectiveFrom: new Date('2020-01-01'), provenance: 'INITIAL_SNAPSHOT'}});
    const schedule = await db.recurringSchedule.create({data: {organizationId: org.id, classGroupId: semi.id, dayOfWeek: 1, startTime: '10:00', endTime: '11:00'}});
    await db.recurringScheduleVersion.create({data: {organizationId: org.id, classGroupId: semi.id, scheduleId: schedule.id, timezoneVersionId: timezone.id,
      effectiveFrom: new Date('2025-01-06'), anchorLocalDate: new Date('2025-01-06'), anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED',
      frequency: 'WEEKLY', pattern: 'WEEKLY_DAYS', interval: 1, weekdayMask: 1, startTime: '10:00', endTime: '11:00',
      ambiguousTimeResolution: 'EARLIER', sessionSettings: {instructorId: instructor.id}}});
    for (const [student, group] of [[first, semi], [second, semi], [first, quarter]]) {
      await db.enrollment.create({data: {organizationId: org.id, studentId: student.id, classGroupId: group.id, enrolledAt: new Date('2024-01-01')}});
    }
    const oneTime = (date: string) => db.classSession.create({data: {organizationId: org.id, classGroupId: quarter.id, instructorId: instructor.id,
      origin: 'MANUAL_ONE_TIME', sessionDate: new Date(date), timeZone: 'UTC', startTime: '15:00', endTime: '16:00',
      startsAt: new Date(date + 'T15:00:00Z'), endsAt: new Date(date + 'T16:00:00Z')}});
    await oneTime('2025-01-10');
    const cancelled = await oneTime('2025-02-14');
    await db.classSession.update({where: {id: cancelled.id}, data: {status: 'CANCELLED', cancellationReason: 'Fixture cancellation'}});

    const header = headers(org.id);
    await api().get(billing + '/overview').set(headers(other.id)).expect(403);
    await api().get(billing + '/overview').set({...parentHeaders, 'X-ActivityOS-Organization': org.id}).expect(403);
    await api().post(billing + '/holidays/import').set(header).send({year: 2025}).expect(201);
    await api().post(billing + '/holidays/import').set(header).send({year: 2025}).expect(201);
    const holidays = await db.holidayClosure.findMany({where: {organizationId: org.id}});
    expect(holidays).toHaveLength(11);
    for (const holiday of holidays.filter(h => ['2025:mlk', '2025:washington', '2025:memorial'].includes(h.federalKey!))) {
      const date = dateKey(holiday.startsOn);
      await api().put(billing + '/holidays/' + holiday.id).set(header).send({name: holiday.name, startsOn: date, endsOn: date, enabled: true}).expect(200);
    }

    const future = dateKey(addDays(new Date(), 20));
    const impacted = await oneTime(future);
    const closure = {name: 'Fixture closure', startsOn: future, endsOn: future, enabled: true};
    const blocked = await api().post(billing + '/holidays').set(header).send(closure).expect(201);
    expect(blocked.body.data).toMatchObject({saved: false, impacts: [{id: impacted.id, bookings: []}]});
    await api().post('/api/v1/class-sessions/' + impacted.id + '/cancel').set(header).send({reason: 'Fixture closure'}).expect(201);
    const savedClosure = await api().post(billing + '/holidays').set(header).send(closure).expect(201);
    expect(savedClosure.body.data.saved).toBe(true);
    await expect(oneTime(future)).rejects.toThrow('organization is closed');
    const blockedSeries = await api().post('/api/v1/recurring-classes').set(header).send({
      classGroupId: quarter.id, instructorId: instructor.id, sessionDate: future, startTime: '15:00', endTime: '16:00',
      weekdays: [new Date(future + 'T12:00:00Z').getUTCDay() || 7], intervalWeeks: 1, endType: 'COUNT', occurrenceCount: 1,
      idempotencyKey: randomUUID()
    }).expect(201);
    expect(blockedSeries.body.data).toMatchObject({id: null, generatedCount: 0, holidayCount: 1});
    expect(await db.classSession.count({where: {recurringScheduleId: blockedSeries.body.data.recurringScheduleId}})).toBe(0);


    await api().put(billing + '/settings').set(header).send({frequency: 6, currency: 'USD', leadDays: 0, dueDays: 14,
      siblingBasisPoints: 1000, siblingPolicy: 'ADDITIONAL', zelleRecipient: 'billing@example.test',
      zelleMemo: 'Include the invoice number', automatic: false}).expect(200);
    await api().post(billing + '/groups/' + semi.id + '/prices').set(header).send({effectiveFrom: '2025-01-01', mode: 'PER_CLASS', amount: 2500}).expect(201);
    await api().post(billing + '/groups/' + quarter.id + '/prices').set(header).send({effectiveFrom: '2025-01-01', mode: 'FIXED', amount: 5000, frequency: 3}).expect(201);
    const savedSettings = await api().get(billing + '/settings').set(header).expect(200);
    expect(savedSettings.body.data.settings).toMatchObject({frequency: 6, dueDays: 14, siblingBasisPoints: 1000});
    const savedPricing = await api().get(billing + '/groups/' + quarter.id).set(header).expect(200);
    expect(savedPricing.body.data.prices).toEqual([expect.objectContaining({frequency: 3, mode: 'FIXED', amount: 5000})]);
    const quarterly = await api().get(billing + '/groups/' + quarter.id + '/preview?date=2025-02-01').set(header).expect(200);
    expect(quarterly.body.data).toMatchObject({start: '2025-01-01', end: '2025-03-31', pricing: [{amount: 5000}],
      lines: [{amount: 5000, billableCount: 1}]});
    expect(quarterly.body.data.slots).toContainEqual(expect.objectContaining({date: '2025-02-14', exclusion: 'CANCELLED'}));
    const accountDto = {name: 'Fixture Family', responsibleId: guardian.id, studentIds: [first.id, second.id], viewerIds: []};
    const created = await api().post(billing + '/accounts').set(header).send(accountDto).expect(201);
    const accountId = created.body.data.id;
    await api().post(billing + '/accounts').set(header).send(accountDto).expect(409);
    await api().post(billing + '/accounts').set(header).send({...accountDto, studentIds: [stranger.id]}).expect(400);
    expect((await api().get(parent(first.id)).set(parentHeaders).expect(200)).body.data).toBeNull();
    await api().get(parent(stranger.id)).set(parentHeaders).expect(404);

    const preview = await api().get(billing + '/groups/' + semi.id + '/preview?date=2025-01-01').set(header).expect(200);
    expect(preview.body.data.warnings).toEqual([]);
    expect(preview.body.data.slots).toHaveLength(26);
    expect(preview.body.data.slots.filter((slot: {excluded?: string}) => slot.excluded)).toHaveLength(3);
    expect(preview.body.data.lines).toEqual(Array(2).fill(expect.objectContaining({amount: 57500, billableCount: 23, end: '2025-06-30'})));
    expect(await db.classSession.count({where: {organizationId: org.id, classGroupId: semi.id}})).toBe(0);

    const run = {date: '2025-01-01', accountId};
    await Promise.all([api().post(billing + '/runs').set(header).send(run).expect(201), api().post(billing + '/runs').set(header).send(run).expect(201)]);
    const [invoice] = await db.billingInvoice.findMany({where: {organizationId: org.id}});
    expect(invoice.total).toBe(114250);
    expect(await db.billingInvoice.count({where: {organizationId: org.id}})).toBe(1);
    expect(await db.billingCharge.count({where: {invoiceId: invoice.id}})).toBe(3);
    await api().put(billing + '/accounts/' + accountId).set(header).send({...accountDto, viewerIds: [guardian.id]}).expect(200);
    expect((await api().get(parent(first.id)).set(parentHeaders).expect(200)).body.data.invoices).toEqual([]);
    await api().post(billing + '/invoices/' + invoice.id + '/issue').set(header).expect(201);
    await expect(db.billingInvoice.update({where: {id: invoice.id}, data: {total: 1}})).rejects.toThrow('immutable');
    await api().post(billing + '/groups/' + semi.id + '/prices').set(header).send({effectiveFrom: '2025-01-01', mode: 'PER_CLASS', amount: 3000}).expect(201);

    const payment = {accountId, amount: 30000, currency: 'USD', paidOn: dateKey(new Date()), method: 'ZELLE',
      reference: 'fixture-' + randomUUID(), notes: 'Staff only', allocations: [{invoiceId: invoice.id, amount: 20000}]};
    await Promise.all([api().post(billing + '/payments').set(header).send(payment).expect(201), api().post(billing + '/payments').set(header).send(payment).expect(201)]);
    const [transaction] = await db.billingPayment.findMany({where: {organizationId: org.id}});
    expect(await db.billingPayment.count({where: {organizationId: org.id}})).toBe(1);
    const portal = await api().get(parent(first.id)).set(parentHeaders).expect(200);
    expect(portal.body.data.invoices[0]).toMatchObject({status: 'PARTIALLY_PAID', total: 114250, outstanding: 94250, overdue: true});
    expect(portal.body.data.payments[0]).toMatchObject({unapplied: 10000});
    expect(portal.body.data.payments[0].notes).toBeUndefined();
    await api().post(billing + '/invoices/' + invoice.id + '/credits').set(header).send({commandId: randomUUID(), amount: 2500, reason: 'Explicit tuition credit'}).expect(201);
    await api().post(billing + '/payments/' + transaction.id + '/reverse').set(header).send({reason: 'Fixture reversal'}).expect(201);
    const after = await api().get(parent(first.id)).set(parentHeaders).expect(200);
    expect(after.body.data.invoices[0]).toMatchObject({status: 'ISSUED', total: 114250, outstanding: 111750});
    const today = localDate(new Date(), 'UTC');
    const next = period(today, 1).next;
    await api().put(billing + '/settings').set(header).send({frequency: 1, currency: 'USD', leadDays: (+next - +today) / 86400000, dueDays: 14,
      siblingBasisPoints: 1000, siblingPolicy: 'ADDITIONAL', zelleRecipient: '', zelleMemo: '', automatic: true}).expect(200);
    const service = app.get(BillingService);
    await Promise.all([service.automatic(org.id), service.automatic(org.id)]);
    expect(await db.billingInvoice.count({where: {organizationId: org.id, issuedAt: null}})).toBe(1);
    expect((await db.billingSettings.findUniqueOrThrow({where: {organizationId: org.id}})).lastGeneratedOn).toEqual(today);
    expect((await api().get(parent(first.id)).set(parentHeaders).expect(200)).body.data.invoices).toHaveLength(1);

    const reports = '/api/v1/reporting';
    const nowDay = dateKey(today);
    const endedDay = dateKey(addDays(today, -2));
    const officialSession = await oneTime(endedDay);
    const enrollment = await db.enrollment.findFirstOrThrow({where: {organizationId: org.id, studentId: first.id, classGroupId: quarter.id}});
    const sheet = await db.attendanceSheet.create({data: {organizationId: org.id, classGroupId: quarter.id,
      classSessionId: officialSession.id, status: 'SUBMITTED', rosterSnapshottedAt: new Date(), submittedAt: new Date()}});
    await db.attendanceRecord.create({data: {organizationId: org.id, classGroupId: quarter.id, classSessionId: officialSession.id,
      attendanceSheetId: sheet.id, studentId: first.id, enrollmentId: enrollment.id, status: 'LATE'}});
    await oneTime(dateKey(addDays(today, -1)));
    const upcoming = await oneTime(dateKey(addDays(today, 1)));
    await db.classSession.update({where: {id: upcoming.id}, data: {location: 'Studio A'}});
    const liveSummary = await api().get('/api/v1/dashboard/summary').set(header).expect(200);
    expect(liveSummary.body.data.counts).toEqual({students: 2, instructors: 1, classGroups: 2});
    const dashboard = await api().get(reports + '/dashboard').set(header).expect(200);
    expect(dashboard.body.data).toMatchObject({pendingAttendance: 1, expiringMakeUps: 0,
      attendance: {rate: 1, numerator: 1, denominator: 1}, financial: {draftCount: 1, overdueCount: 1}});
    expect(dashboard.body.data.upcoming).toContainEqual(expect.objectContaining({sessionId: upcoming.id, location: 'Studio A', tutor: 'Fixture Instructor', timezone: 'UTC'}));
    const enrollmentReport = await api().get(reports + '/enrollment?from=2024-01-01&to=2024-01-31').set(header).expect(200);
    expect(enrollmentReport.body.data).toMatchObject({active: 3, entered: 3, ended: 0, trends: [{month: '2024-01', entered: 3, ended: 0}]});
    const financial = await api().get(reports + '/financial?from=2025-01-01&to=2025-01-31').set(header).expect(200);
    expect(financial.body.data.groups).toEqual([expect.objectContaining({billed: 114250, discounts: -5750, outstanding: 111750, overdue: 111750, unapplied: 0})]);
    const received = await api().get(reports + '/financial?from=' + nowDay + '&to=' + nowDay).set(header).expect(200);
    expect(received.body.data.groups[0]).toMatchObject({collected: 0, creditNotes: 2500, unapplied: 0});
    const attendance = await api().get('/api/v1/attendance/reports/summary').query({fromDate: endedDay, toDate: nowDay, studentId: first.id, instructorId: instructor.id}).set(header).expect(200);
    expect(attendance.body.data).toMatchObject({lateCount: 1, attendance: {rate: 1}});
    for (const path of ['/dashboard', '/enrollment', '/financial', '/make-ups']) {
      await api().get(reports + path).set(headers(other.id)).expect(403);
      await api().get(reports + path).set({...parentHeaders, 'X-ActivityOS-Organization': org.id}).expect(403);
    }
    const noEntitlements = await api().get(reports + '/make-ups').set(header).expect(200);
    expect(noEntitlements.body.data).toMatchObject({rows: [], counts: [], total: 0});

    await api().put(billing + '/accounts/' + accountId).set(header).send(accountDto).expect(200);
    expect((await api().get(parent(first.id)).set(parentHeaders).expect(200)).body.data).toBeNull();
  }, 45000);
});
