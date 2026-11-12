import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Attendance database foundation (isolated PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let foreignOrganizationId: string;
  let groupId: string;
  let otherGroupId: string;
  let foreignGroupId: string;
  let studentId: string;
  let otherStudentId: string;
  let arrivalStudentId: string;
  let foreignStudentId: string;
  let enrollmentId: string;
  let otherEnrollmentId: string;
  let arrivalEnrollmentId: string;
  let foreignEnrollmentId: string;
  let sessionId: string;
  let integritySessionId: string;
  let lifecycleSessionId: string;
  let instructorEditSessionId: string;
  let foreignSessionId: string;
  let historicalRosterSessionId: string;
  let emptyRosterSessionId: string;
  let cancelledRosterSessionId: string;
  let ambiguousRosterSessionId: string;
  let legacyRosterSessionId: string;
  let manualRosterSessionId: string;
  let recurringRosterSessionId: string;
  let originalSlug: string | undefined;
  const organizationIds: string[] = [];

  beforeAll(async () => {
    originalSlug = process.env.DEMO_ORGANIZATION_SLUG;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) => new BadRequestException({
        message: 'Validation failed',
        fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]))
      })
    }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const organization = await prisma.organization.create({ data: { name: 'Temporary Attendance Test', slug: `integration-attendance-${suffix}` } });
    organizationId = organization.id;
    organizationIds.push(organization.id);
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;
    const foreignOrganization = await prisma.organization.create({ data: { name: 'Temporary Foreign Attendance Test', slug: `integration-attendance-foreign-${suffix}` } });
    foreignOrganizationId = foreignOrganization.id;
    organizationIds.push(foreignOrganization.id);

    const [instructor, otherInstructor, foreignInstructor] = await Promise.all([
      prisma.instructor.create({ data: { organizationId, firstName: 'Attendance', lastName: 'Primary' } }),
      prisma.instructor.create({ data: { organizationId, firstName: 'Attendance', lastName: 'Other' } }),
      prisma.instructor.create({ data: { organizationId: foreignOrganizationId, firstName: 'Attendance', lastName: 'Foreign' } })
    ]);
    const [group, otherGroup, foreignGroup] = await Promise.all([
      prisma.classGroup.create({ data: { organizationId, instructorId: instructor.id, name: 'Attendance Group' } }),
      prisma.classGroup.create({ data: { organizationId, instructorId: otherInstructor.id, name: 'Other Attendance Group' } }),
      prisma.classGroup.create({ data: { organizationId: foreignOrganizationId, instructorId: foreignInstructor.id, name: 'Foreign Attendance Group' } })
    ]);
    groupId = group.id;
    otherGroupId = otherGroup.id;
    foreignGroupId = foreignGroup.id;
    const [student, otherStudent, arrivalStudent, foreignStudent] = await Promise.all([
      prisma.student.create({ data: { organizationId, firstName: 'Attendance', lastName: 'Student' } }),
      prisma.student.create({ data: { organizationId, firstName: 'Other', lastName: 'Student' } }),
      prisma.student.create({ data: { organizationId, firstName: 'Late', lastName: 'Student' } }),
      prisma.student.create({ data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Student' } })
    ]);
    studentId = student.id;
    otherStudentId = otherStudent.id;
    arrivalStudentId = arrivalStudent.id;
    foreignStudentId = foreignStudent.id;
    // Fixture writes share the C1 occupancy locks; serialize setup in one transaction.
    // The explicit concurrent API scenarios below remain concurrent.
    const [enrollment, otherEnrollment, arrivalEnrollment, foreignEnrollment] = await prisma.$transaction([
      prisma.enrollment.create({ data: { organizationId, studentId, classGroupId: groupId } }),
      prisma.enrollment.create({ data: { organizationId, studentId: otherStudentId, classGroupId: otherGroupId } }),
      prisma.enrollment.create({ data: { organizationId, studentId: arrivalStudentId, classGroupId: groupId } }),
      prisma.enrollment.create({ data: { organizationId: foreignOrganizationId, studentId: foreignStudentId, classGroupId: foreignGroupId } })
    ]);
    enrollmentId = enrollment.id;
    otherEnrollmentId = otherEnrollment.id;
    arrivalEnrollmentId = arrivalEnrollment.id;
    foreignEnrollmentId = foreignEnrollment.id;
    const [session, integritySession, lifecycleSession, instructorEditSession, foreignSession] = await prisma.$transaction([
      ...['2030-01-07', '2030-01-14', '2030-01-21', '2030-01-28'].map((date) => prisma.classSession.create({ data: {
        organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date(`${date}T00:00:00.000Z`),
        startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles',
        startsAt: new Date(`${date}T01:00:00.000Z`), endsAt: new Date(`${date}T02:00:00.000Z`)
      } })),
      prisma.classSession.create({ data: {
        organizationId: foreignOrganizationId, classGroupId: foreignGroupId, instructorId: foreignInstructor.id,
        sessionDate: new Date('2030-01-07T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles',
        startsAt: new Date('2030-01-08T01:00:00.000Z'), endsAt: new Date('2030-01-08T02:00:00.000Z')
      } })
    ]);
    sessionId = session.id;
    integritySessionId = integritySession.id;
    lifecycleSessionId = lifecycleSession.id;
    instructorEditSessionId = instructorEditSession.id;
    foreignSessionId = foreignSession.id;

    const historicalStudent = await prisma.student.create({ data: { organizationId, firstName: 'Reenrolled', lastName: 'Student', status: 'INACTIVE' } });
    const boundaryStart = new Date('2030-02-04T17:00:00.000Z');
    const historicalFirst = await prisma.enrollment.create({ data: {
      organizationId, studentId: historicalStudent.id, classGroupId: groupId, status: 'INACTIVE',
      enrolledAt: new Date('2029-01-01T00:00:00.000Z'), endedAt: new Date('2030-01-01T00:00:00.000Z'), endReason: 'DEACTIVATED'
    } });
    const historicalCurrent = await prisma.enrollment.create({ data: {
      organizationId, studentId: historicalStudent.id, classGroupId: groupId, status: 'INACTIVE',
      enrolledAt: new Date('2030-01-15T00:00:00.000Z'), endedAt: new Date('2030-03-01T00:00:00.000Z'), endReason: 'DEACTIVATED'
    } });
    const historicalFutureStudent = await prisma.student.create({ data: { organizationId, firstName: 'Future', lastName: 'Student' } });
    await prisma.enrollment.create({ data: { organizationId, studentId: historicalFutureStudent.id, classGroupId: groupId, enrolledAt: new Date('2030-03-01T00:00:00.000Z') } });
    const boundaryStudent = await prisma.student.create({ data: { organizationId, firstName: 'Boundary', lastName: 'Included' } });
    await prisma.enrollment.create({ data: { organizationId, studentId: boundaryStudent.id, classGroupId: groupId, enrolledAt: boundaryStart } });
    const endedAtBoundaryStudent = await prisma.student.create({ data: { organizationId, firstName: 'Boundary', lastName: 'Excluded' } });
    await prisma.enrollment.create({ data: { organizationId, studentId: endedAtBoundaryStudent.id, classGroupId: groupId, status: 'INACTIVE', enrolledAt: new Date('2030-01-01T00:00:00.000Z'), endedAt: boundaryStart, endReason: 'DEACTIVATED' } });
    const ambiguityStudent = await prisma.student.create({ data: { organizationId, firstName: 'Ambiguous', lastName: 'Student' } });
    await prisma.enrollment.createMany({ data: [
      { organizationId, studentId: ambiguityStudent.id, classGroupId: groupId, status: 'INACTIVE', enrolledAt: new Date('2030-02-06T16:00:00.000Z'), endedAt: new Date('2030-02-06T17:30:00.000Z'), endReason: 'DEACTIVATED' },
      { organizationId, studentId: ambiguityStudent.id, classGroupId: groupId, status: 'INACTIVE', enrolledAt: new Date('2030-02-06T16:30:00.000Z'), endedAt: new Date('2030-02-06T18:30:00.000Z'), endReason: 'DEACTIVATED' }
    ] });
    const recurring = await prisma.recurringSchedule.create({ data: {
      organizationId, classGroupId: groupId, dayOfWeek: 1, startTime: '17:00', endTime: '18:00'
    } });
    const timezoneVersion = await prisma.organizationTimezoneVersion.create({ data: {
      organizationId, timezone: 'America/Los_Angeles', effectiveFrom: new Date('2020-01-01T00:00:00.000Z'), provenance: 'INITIAL_SNAPSHOT'
    } });
    const instructorAssignment = await prisma.classGroupInstructorAssignment.create({ data: {
      organizationId, classGroupId: groupId, instructorId: instructor.id, effectiveFrom: new Date('2030-01-01T00:00:00.000Z')
    } });
    const scheduleVersion = await prisma.recurringScheduleVersion.create({ data: {
      scheduleId: recurring.id, organizationId, classGroupId: groupId, timezoneVersionId: timezoneVersion.id,
      effectiveFrom: new Date('2030-01-01T00:00:00.000Z'), anchorLocalDate: new Date('2030-02-11T00:00:00.000Z'),
      anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED', frequency: 'WEEKLY', interval: 1,
      pattern: 'WEEKLY_DAYS', weekdayMask: 1, startTime: '17:00', endTime: '18:00'
    } });
    const [historicalRosterSession, emptyRosterSession, cancelledRosterSession, ambiguousRosterSession, legacyRosterSession, manualRosterSession, recurringRosterSession] = await prisma.$transaction([
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date('2030-02-04T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: boundaryStart, endsAt: new Date('2030-02-04T18:00:00.000Z') } }),
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date('2020-02-04T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: new Date('2020-02-04T17:00:00.000Z'), endsAt: new Date('2020-02-04T18:00:00.000Z') } }),
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date('2030-02-05T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: new Date('2030-02-05T17:00:00.000Z'), endsAt: new Date('2030-02-05T18:00:00.000Z'), status: 'CANCELLED' } }),
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date('2030-02-06T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: new Date('2030-02-06T17:00:00.000Z'), endsAt: new Date('2030-02-06T18:00:00.000Z') } }),
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date('2030-02-07T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: new Date('2030-02-07T17:00:00.000Z'), endsAt: new Date('2030-02-07T18:00:00.000Z'), origin: 'LEGACY_UNCLASSIFIED' } }),
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, sessionDate: new Date('2030-02-08T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: new Date('2030-02-08T17:00:00.000Z'), endsAt: new Date('2030-02-08T18:00:00.000Z'), origin: 'MANUAL_ONE_TIME' } }),
      prisma.classSession.create({ data: { organizationId, classGroupId: groupId, instructorId: instructor.id, recurringScheduleId: recurring.id, recurringScheduleVersionId: scheduleVersion.id, instructorAssignmentId: instructorAssignment.id, sessionDate: new Date('2030-02-11T00:00:00.000Z'), startTime: '17:00', endTime: '18:00', timeZone: 'America/Los_Angeles', startsAt: new Date('2030-02-11T17:00:00.000Z'), endsAt: new Date('2030-02-11T18:00:00.000Z'), origin: 'GENERATED' } })
    ]);
    historicalRosterSessionId = historicalRosterSession.id;
    emptyRosterSessionId = emptyRosterSession.id;
    cancelledRosterSessionId = cancelledRosterSession.id;
    ambiguousRosterSessionId = ambiguousRosterSession.id;
    legacyRosterSessionId = legacyRosterSession.id;
    manualRosterSessionId = manualRosterSession.id;
    recurringRosterSessionId = recurringRosterSession.id;
    expect(historicalFirst.id).toBeTruthy();
    expect(historicalCurrent.id).toBeTruthy();
  });

  afterAll(async () => {
    if (prisma && organizationIds.length) {
      await prisma.$transaction(async (tx) => {
        // Attendance audit events are immutable in normal operation. This narrowly scoped
        // cleanup runs only against the isolated integration database's synthetic tenants.
        await tx.$executeRaw`ALTER TABLE "attendance_events" DISABLE TRIGGER "attendance_events_no_update_or_delete"`;
        await tx.attendanceEvent.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.attendanceRecord.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.attendanceSheet.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classSessionHistory.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.enrollment.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroupInstructorAssignment.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedulePause.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringScheduleVersion.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.student.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.organization.deleteMany({ where: { id: { in: organizationIds } } });
        await tx.$executeRaw`ALTER TABLE "attendance_events" ENABLE TRIGGER "attendance_events_no_update_or_delete"`;
      });
    }
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app?.close();
  });

  async function createSheet(classSessionId = sessionId, classGroupId = groupId, organization = organizationId) {
    return prisma.attendanceSheet.create({ data: {
      organizationId: organization, classSessionId, classGroupId, rosterSnapshottedAt: new Date()
    } });
  }

  it('enforces one sheet per organization/session and one record per student/session; null is unmarked', async () => {
    const sheet = await createSheet();
    const record = await prisma.attendanceRecord.create({ data: {
      organizationId, attendanceSheetId: sheet.id, classSessionId: sessionId, classGroupId: groupId,
      studentId, enrollmentId
    } });
    expect(record.status).toBeNull();
    await expect(prisma.attendanceRecord.create({ data: {
      organizationId, attendanceSheetId: sheet.id, classSessionId: sessionId, classGroupId: groupId,
      studentId: arrivalStudentId, enrollmentId: arrivalEnrollmentId, arrivalAt: new Date()
    } })).rejects.toThrow(/attendance_records_arrival_status_check/);
    await expect(createSheet()).rejects.toMatchObject({ code: 'P2002' });
    await expect(prisma.attendanceRecord.create({ data: {
      organizationId, attendanceSheetId: sheet.id, classSessionId: sessionId, classGroupId: groupId,
      studentId, enrollmentId
    } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects attendance sheets whose tenant or class-group scope differs from the persisted session', async () => {
    await expect(prisma.attendanceSheet.create({ data: {
      organizationId, classSessionId: foreignSessionId, classGroupId: foreignGroupId, rosterSnapshottedAt: new Date()
    } })).rejects.toMatchObject({ code: 'P2003' });
    await expect(prisma.attendanceSheet.create({ data: {
      organizationId, classSessionId: instructorEditSessionId, classGroupId: otherGroupId, rosterSnapshottedAt: new Date()
    } })).rejects.toMatchObject({ code: 'P2003' });
    expect(await prisma.attendanceSheet.count({ where: { organizationId } })).toBe(1);
  });

  it('rejects cross-tenant and mismatched enrollment, student, group, and session references', async () => {
    const sheet = await createSheet(integritySessionId);
    const attempts = [
      { organizationId, attendanceSheetId: sheet.id, classSessionId: integritySessionId, classGroupId: groupId, studentId: foreignStudentId, enrollmentId },
      { organizationId, attendanceSheetId: sheet.id, classSessionId: integritySessionId, classGroupId: groupId, studentId, enrollmentId: otherEnrollmentId },
      { organizationId, attendanceSheetId: sheet.id, classSessionId: integritySessionId, classGroupId: otherGroupId, studentId: otherStudentId, enrollmentId: otherEnrollmentId },
      { organizationId, attendanceSheetId: sheet.id, classSessionId: foreignSessionId, classGroupId: groupId, studentId: otherStudentId, enrollmentId: otherEnrollmentId },
      { organizationId, attendanceSheetId: sheet.id, classSessionId: integritySessionId, classGroupId: groupId, studentId: foreignStudentId, enrollmentId: foreignEnrollmentId }
    ];
    for (const data of attempts) {
      await expect(prisma.attendanceRecord.create({ data })).rejects.toMatchObject({ code: 'P2003' });
    }
    expect(await prisma.attendanceRecord.count({ where: { organizationId } })).toBe(1);
  });

  it('rejects changing roster-defining session time, cancellation, and rescheduling after sheet initialization', async () => {
    await createSheet(lifecycleSessionId);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${lifecycleSessionId}`).send({ sessionDate: '2030-01-22' }).expect(409);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${lifecycleSessionId}/cancel`).send({ reason: 'Test cancellation' }).expect(409);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${lifecycleSessionId}/reschedule`).send({
      sessionDate: '2030-01-09', startTime: '17:00', endTime: '18:00'
    }).expect(409);
    const unchanged = await prisma.classSession.findUniqueOrThrow({ where: { id: lifecycleSessionId } });
    expect(unchanged.sessionDate.toISOString().slice(0, 10)).toBe('2030-01-21');
    expect(unchanged.status).toBe('SCHEDULED');
    expect(unchanged.rescheduledFromSessionId).toBeNull();
  });

  it('keeps instructor-only updates available because they do not change roster eligibility', async () => {
    const sheet = await createSheet(instructorEditSessionId);
    await prisma.attendanceRecord.create({ data: {
      organizationId, attendanceSheetId: sheet.id, classSessionId: instructorEditSessionId, classGroupId: groupId,
      studentId, enrollmentId
    } });
    const updated = await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${instructorEditSessionId}`).send({
      instructorId: (await prisma.instructor.findFirstOrThrow({ where: { organizationId, lastName: 'Other' } })).id
    }).expect(200);
    expect(updated.body.data.instructorId).not.toBeNull();
    expect(await prisma.attendanceRecord.count({ where: { organizationId, classSessionId: instructorEditSessionId, studentId } })).toBe(1);
  });

  it('keeps audit events append-only through database update and delete paths', async () => {
    const sheet = await prisma.attendanceSheet.findFirstOrThrow({ where: { organizationId } });
    await expect(prisma.$transaction(async (tx) => {
      const event = await tx.attendanceEvent.create({ data: { organizationId, attendanceSheetId: sheet.id, eventType: 'ROSTER_INITIALIZED' } });
      await tx.$executeRawUnsafe('SAVEPOINT attendance_event_update_attempt');
      await expect(tx.attendanceEvent.update({ where: { id: event.id }, data: { reason: 'changed' } })).rejects.toThrow();
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT attendance_event_update_attempt');
      await tx.$executeRawUnsafe('SAVEPOINT attendance_event_delete_attempt');
      await expect(tx.attendanceEvent.delete({ where: { id: event.id } })).rejects.toThrow();
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT attendance_event_delete_attempt');
      throw new Error('rollback test-only attendance event');
    })).rejects.toThrow('rollback test-only attendance event');
    expect(await prisma.attendanceEvent.count({ where: { organizationId } })).toBe(0);
  });

  it('GET attendance is read-only and distinguishes an uninitialized sheet', async () => {
    const before = {
      sheets: await prisma.attendanceSheet.count({ where: { organizationId } }),
      records: await prisma.attendanceRecord.count({ where: { organizationId } }),
      events: await prisma.attendanceEvent.count({ where: { organizationId } })
    };
    const response = await request(app.getHttpServer()).get(`/api/v1/class-sessions/${emptyRosterSessionId}/attendance`).expect(200);
    expect(response.body.data).toMatchObject({ initialized: false, sheet: null, records: [], summary: { total: 0, marked: 0, unmarked: 0 } });
    const after = {
      sheets: await prisma.attendanceSheet.count({ where: { organizationId } }),
      records: await prisma.attendanceRecord.count({ where: { organizationId } }),
      events: await prisma.attendanceEvent.count({ where: { organizationId } })
    };
    expect(after).toEqual(before);
  });

  it('initializes a historical roster once using exact enrollment periods at startsAt', async () => {
    const response = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance/initialize`).send({}).expect(201);
    expect(response.body.alreadyInitialized).toBe(false);
    expect(response.body.data.initialized).toBe(true);
    expect(response.body.data.sheet.status).toBe('DRAFT');
    expect(response.body.data.records.every((record: { status: unknown }) => record.status === null)).toBe(true);
    const historicalStudentRecord = response.body.data.records.find((record: { student: { firstName: string } }) => record.student.firstName === 'Reenrolled');
    expect(historicalStudentRecord.enrollmentId).toBe(await prisma.enrollment.findFirstOrThrow({ where: { organizationId, student: { firstName: 'Reenrolled' }, enrolledAt: new Date('2030-01-15T00:00:00.000Z') } }).then((row) => row.id));
    expect(response.body.data.records.some((record: { student: { firstName: string } }) => record.student.firstName === 'Future')).toBe(false);
    const persisted = await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: historicalRosterSessionId } });
    expect(persisted).toHaveLength(4);
    expect(response.body.data.records.some((record: { student: { lastName: string } }) => record.student.lastName === 'Included')).toBe(true);
    expect(response.body.data.records.some((record: { student: { lastName: string } }) => record.student.lastName === 'Excluded')).toBe(false);
    expect(await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: response.body.data.sheet.id, eventType: 'ROSTER_INITIALIZED' } })).toBe(1);
  });

  it('serializes concurrent initialization and returns the existing roster unchanged on retry', async () => {
    const [first, second] = await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/class-sessions/${legacyRosterSessionId}/attendance/initialize`).send({}),
      request(app.getHttpServer()).post(`/api/v1/class-sessions/${legacyRosterSessionId}/attendance/initialize`).send({})
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.data.sheet.id).toBe(second.body.data.sheet.id);
    expect([first.body.alreadyInitialized, second.body.alreadyInitialized].sort()).toEqual([false, true]);
    expect(await prisma.attendanceSheet.count({ where: { organizationId, classSessionId: legacyRosterSessionId } })).toBe(1);
    expect(await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheet: { classSessionId: legacyRosterSessionId } } })).toBe(1);
  });

  it('rejects cancelled sessions and ambiguous historical enrollment periods without partial writes', async () => {
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${cancelledRosterSessionId}/attendance/initialize`).send({}).expect(409);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${ambiguousRosterSessionId}/attendance/initialize`).send({}).expect(409);
    expect(await prisma.attendanceSheet.count({ where: { organizationId, classSessionId: { in: [cancelledRosterSessionId, ambiguousRosterSessionId] } } })).toBe(0);
    expect(await prisma.attendanceRecord.count({ where: { organizationId, classSessionId: { in: [cancelledRosterSessionId, ambiguousRosterSessionId] } } })).toBe(0);
  });

  it('supports empty, one-time, recurring, and legacy persisted sessions and scopes both routes', async () => {
    const empty = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${emptyRosterSessionId}/attendance/initialize`).send({}).expect(201);
    expect(empty.body.data.records).toEqual([]);
    for (const id of [manualRosterSessionId, recurringRosterSessionId]) {
      await request(app.getHttpServer()).post(`/api/v1/class-sessions/${id}/attendance/initialize`).send({}).expect(201);
      const read = await request(app.getHttpServer()).get(`/api/v1/class-sessions/${id}/attendance`).expect(200);
      expect(read.body.data.initialized).toBe(true);
    }
    await request(app.getHttpServer()).get(`/api/v1/class-sessions/${foreignSessionId}/attendance`).expect(404);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${foreignSessionId}/attendance/initialize`).send({}).expect(404);
    await request(app.getHttpServer()).get('/api/v1/class-sessions/projection-virtual/attendance').expect(400);
    expect(await prisma.attendanceSheet.count({ where: { organizationId, classSessionId: emptyRosterSessionId } })).toBe(1);
  });

  it('validates draft update identity and rejects duplicate, unknown, out-of-sheet, and malformed updates', async () => {
    const roster = await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: historicalRosterSessionId }, orderBy: { id: 'asc' } });
    const otherRecord = await prisma.attendanceRecord.findFirstOrThrow({ where: { organizationId, classSessionId: sessionId } });
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({ updates: [
      { recordId: roster[0].id, status: 'PRESENT' }, { recordId: roster[0].id, status: 'ABSENT' }
    ] }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({ updates: [
      { recordId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'PRESENT' }
    ] }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({ updates: [
      { recordId: otherRecord.id, status: 'PRESENT' }
    ] }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({ updates: [
      { recordId: roster[0].id, status: 'ON_TIME' }
    ] }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({ updates: [
      { recordId: roster[0].id, status: 'PRESENT', studentId }
    ] }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${foreignSessionId}/attendance`).send({ updates: [
      { recordId: foreignEnrollmentId, status: 'PRESENT' }
    ] }).expect(404);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${foreignSessionId}/attendance/submit`).send({}).expect(404);
    expect((await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: historicalRosterSessionId } })).every((record) => record.status === null)).toBe(true);
  });

  it('supports all attendance statuses, null, partial updates, and idempotent audit behavior', async () => {
    const roster = await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: historicalRosterSessionId }, orderBy: { id: 'asc' } });
    const statuses = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];
    const first = await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({
      updates: roster.map((record, index) => ({ recordId: record.id, status: statuses[index] }))
    }).expect(200);
    expect(first.body.changedCount).toBe(4);
    expect(first.body.data.summary).toEqual({ total: 4, marked: 4, unmarked: 0 });
    const sheetId = first.body.data.sheet.id;
    const revision = first.body.data.sheet.revision;
    const markedEvents = await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: sheetId, eventType: 'MARKED' } });
    expect(markedEvents).toBe(4);

    const noOp = await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({
      updates: [{ recordId: roster[0].id, status: 'PRESENT' }]
    }).expect(200);
    expect(noOp.body.changedCount).toBe(0);
    expect(noOp.body.data.sheet.revision).toBe(revision);
    expect(await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: sheetId } })).toBe(5); // one initialization + four MARKED events

    const partial = await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({
      updates: [{ recordId: roster[0].id, status: null }]
    }).expect(200);
    expect(partial.body.data.summary).toEqual({ total: 4, marked: 3, unmarked: 1 });
    expect(partial.body.data.records.find((record: { id: string }) => record.id === roster[1].id).status).toBe('ABSENT');
    expect(await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: sheetId, eventType: 'CORRECTED' } })).toBe(1);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({
      updates: [{ recordId: roster[0].id, status: 'PRESENT' }]
    }).expect(200);
  });

  it('rejects incomplete submission without changing the sheet, records, or audit history', async () => {
    const before = await prisma.attendanceSheet.findFirstOrThrow({ where: { organizationId, classSessionId: legacyRosterSessionId } });
    const recordsBefore = await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: legacyRosterSessionId }, orderBy: { id: 'asc' } });
    const eventsBefore = await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: before.id } });
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${legacyRosterSessionId}/attendance/submit`).send({}).expect(400);
    const after = await prisma.attendanceSheet.findUniqueOrThrow({ where: { id: before.id } });
    const recordsAfter = await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: legacyRosterSessionId }, orderBy: { id: 'asc' } });
    expect(after.status).toBe('DRAFT');
    expect(after.submittedAt).toBeNull();
    expect(after.revision).toBe(before.revision);
    expect(recordsAfter.map((record) => record.status)).toEqual(recordsBefore.map((record) => record.status));
    expect(await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: before.id } })).toBe(eventsBefore);
  });

  it('submits a fully marked draft with metadata and rejects repeats and later edits', async () => {
    const roster = await prisma.attendanceRecord.findMany({ where: { organizationId, classSessionId: historicalRosterSessionId } });
    const response = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance/submit`).send({}).expect(201);
    expect(response.body.submitted).toBe(true);
    expect(response.body.data.sheet).toMatchObject({ status: 'SUBMITTED', submittedByActorId: null });
    expect(response.body.data.sheet.submittedAt).toBeTruthy();
    expect(response.body.data.summary.unmarked).toBe(0);
    expect(await prisma.attendanceEvent.count({ where: { organizationId, attendanceSheetId: response.body.data.sheet.id, eventType: 'ROSTER_SUBMITTED' } })).toBe(1);
    await request(app.getHttpServer()).post(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance/submit`).send({}).expect(409);
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).send({
      updates: [{ recordId: roster[0].id, status: 'ABSENT' }]
    }).expect(409);
    const read = await request(app.getHttpServer()).get(`/api/v1/class-sessions/${historicalRosterSessionId}/attendance`).expect(200);
    expect(read.body.data.sheet.status).toBe('SUBMITTED');
    expect(read.body.data.sheet.submittedAt).toBeTruthy();
  });

  it('serializes a concurrent status update against submission', async () => {
    const initialized = await request(app.getHttpServer()).post(`/api/v1/class-sessions/${manualRosterSessionId}/attendance/initialize`).send({}).expect(201);
    const records = initialized.body.data.records as Array<{ id: string; status: string | null }>;
    await request(app.getHttpServer()).patch(`/api/v1/class-sessions/${manualRosterSessionId}/attendance`).send({
      updates: records.map((record) => ({ recordId: record.id, status: 'PRESENT' }))
    }).expect(200);
    const [update, submit] = await Promise.all([
      request(app.getHttpServer()).patch(`/api/v1/class-sessions/${manualRosterSessionId}/attendance`).send({ updates: [{ recordId: records[0].id, status: 'ABSENT' }] }),
      request(app.getHttpServer()).post(`/api/v1/class-sessions/${manualRosterSessionId}/attendance/submit`).send({})
    ]);
    expect(submit.status).toBe(201);
    expect([200, 409]).toContain(update.status);
    const state = await request(app.getHttpServer()).get(`/api/v1/class-sessions/${manualRosterSessionId}/attendance`).expect(200);
    expect(state.body.data.sheet.status).toBe('SUBMITTED');
    expect(state.body.data.summary.unmarked).toBe(0);
    const markedRecord = state.body.data.records.find((record: { id: string }) => record.id === records[0].id);
    expect(markedRecord.status).toBe(update.status === 200 ? 'ABSENT' : 'PRESENT');
  });
});
