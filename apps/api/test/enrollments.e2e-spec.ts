import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Enrollment API (PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let instructorId: string;
  let foreignOrganizationId: string;
  let foreignInstructorId: string;
  let originalSlug: string | undefined;
  const studentIds: string[] = [];
  const classGroupIds: string[] = [];
  const enrollmentIds: string[] = [];
  const foreignStudentIds: string[] = [];
  const foreignGroupIds: string[] = [];
  const foreignEnrollmentIds: string[] = [];

  beforeAll(async () => {
    originalSlug = process.env.DEMO_ORGANIZATION_SLUG;
    const suffix = Date.now();
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true, transform: true, forbidNonWhitelisted: true,
      exceptionFactory: (errors) => new BadRequestException({
        message: 'Validation failed', fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]))
      })
    }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const organization = await prisma.organization.create({ data: { name: 'Temporary Enrollment Test Org', slug: `integration-enrollment-${suffix}` } });
    organizationId = organization.id;
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;
    const instructor = await prisma.instructor.create({ data: { organizationId, firstName: 'Test', lastName: 'Instructor' } });
    instructorId = instructor.id;
    const foreignOrganization = await prisma.organization.create({ data: { name: 'Temporary Foreign Enrollment Org', slug: `integration-enrollment-foreign-${suffix}` } });
    foreignOrganizationId = foreignOrganization.id;
    const foreignInstructor = await prisma.instructor.create({ data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Instructor' } });
    foreignInstructorId = foreignInstructor.id;
  });

  afterAll(async () => {
    if (organizationId) {
      await prisma.enrollment.updateMany({ where: { organizationId, transferToEnrollmentId: { not: null } }, data: { transferToEnrollmentId: null, endReason: 'DEACTIVATED' } });
      await prisma.enrollment.deleteMany({ where: { organizationId } });
    }
    if (foreignOrganizationId) {
      await prisma.enrollment.updateMany({ where: { organizationId: foreignOrganizationId, transferToEnrollmentId: { not: null } }, data: { transferToEnrollmentId: null, endReason: 'DEACTIVATED' } });
      await prisma.enrollment.deleteMany({ where: { organizationId: foreignOrganizationId } });
    }
    if (enrollmentIds.length) {
      await prisma.enrollment.updateMany({ where: { organizationId, id: { in: enrollmentIds }, transferToEnrollmentId: { not: null } }, data: { transferToEnrollmentId: null, endReason: 'DEACTIVATED' } });
      await prisma.enrollment.deleteMany({ where: { organizationId, id: { in: enrollmentIds } } });
    }
    if (foreignEnrollmentIds.length) {
      await prisma.enrollment.updateMany({ where: { organizationId: foreignOrganizationId, id: { in: foreignEnrollmentIds }, transferToEnrollmentId: { not: null } }, data: { transferToEnrollmentId: null, endReason: 'DEACTIVATED' } });
      await prisma.enrollment.deleteMany({ where: { organizationId: foreignOrganizationId, id: { in: foreignEnrollmentIds } } });
    }
    if (classGroupIds.length) await prisma.classGroup.deleteMany({ where: { organizationId, id: { in: classGroupIds } } });
    if (studentIds.length) await prisma.student.deleteMany({ where: { organizationId, id: { in: studentIds } } });
    if (instructorId) await prisma.instructor.deleteMany({ where: { organizationId, id: instructorId } });
    if (organizationId) await prisma.organization.deleteMany({ where: { id: organizationId } });
    if (foreignGroupIds.length) await prisma.classGroup.deleteMany({ where: { organizationId: foreignOrganizationId, id: { in: foreignGroupIds } } });
    if (foreignStudentIds.length) await prisma.student.deleteMany({ where: { organizationId: foreignOrganizationId, id: { in: foreignStudentIds } } });
    if (foreignInstructorId) await prisma.instructor.deleteMany({ where: { organizationId: foreignOrganizationId, id: foreignInstructorId } });
    if (foreignOrganizationId) await prisma.organization.deleteMany({ where: { id: foreignOrganizationId } });
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app.close();
  });

  async function makeStudent(name = 'Enrollment Student', organization = organizationId) {
    const student = await prisma.student.create({ data: { organizationId: organization, firstName: 'Test', lastName: `${name} ${studentIds.length}` } });
    if (organization === organizationId) studentIds.push(student.id); else foreignStudentIds.push(student.id);
    return student;
  }
  async function makeGroup(name: string, capacity = 10, organization = organizationId, instructor = instructorId) {
    const group = await prisma.classGroup.create({ data: { organizationId: organization, instructorId: instructor, name, capacity } });
    if (organization === organizationId) classGroupIds.push(group.id); else foreignGroupIds.push(group.id);
    return group;
  }
  async function holdStudentRowLock(studentId: string) {
    let unlock!: () => void;
    let signalLocked!: () => void;
    const barrier = new Promise<void>((resolve) => { unlock = resolve; });
    const locked = new Promise<void>((resolve) => { signalLocked = resolve; });
    const done = prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT "id" FROM "students" WHERE "id" = $1::uuid AND "organization_id" = $2::uuid FOR UPDATE', studentId, organizationId);
      signalLocked();
      await barrier;
    });
    await locked;
    return { unlock, done };
  }
  async function holdClassGroupRowLock(classGroupId: string) {
    let unlock!: () => void;
    let signalLocked!: () => void;
    const barrier = new Promise<void>((resolve) => { unlock = resolve; });
    const locked = new Promise<void>((resolve) => { signalLocked = resolve; });
    const done = prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT "id" FROM "class_groups" WHERE "id" = $1::uuid AND "organization_id" = $2::uuid FOR UPDATE', classGroupId, organizationId);
      signalLocked();
      await barrier;
    });
    await locked;
    return { unlock, done };
  }
  async function waitForLockWait(table: 'students' | 'class_groups', expectedCount: number) {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const rows = await prisma.$queryRawUnsafe<Array<{ count: number }>>(
        'SELECT COUNT(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = \'Lock\' AND cardinality(pg_blocking_pids(pid)) > 0'
      );
      if (rows[0].count >= expectedCount) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for ' + expectedCount + ' API queries to block on the ' + table + ' row lock');
  }

  it('creates, retrieves, and lists an enrollment by class group and student', async () => {
    const student = await makeStudent();
    const group = await makeGroup('Enrollment API Group');
    const created = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: group.id }).expect(201);
    const enrollmentId = created.body.data.id as string;
    enrollmentIds.push(enrollmentId);
    expect(created.body.data.status).toBe('ACTIVE');
    expect(created.body.data.classGroup.activeEnrollmentCount).toBe(1);
    await request(app.getHttpServer()).get(`/api/v1/enrollments/${enrollmentId}`).expect(200).expect(({ body }) => expect(body.data.student.id).toBe(student.id));
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${group.id}/enrollments`).expect(200).expect(({ body }) => expect(body.data.map((row: { id: string }) => row.id)).toContain(enrollmentId));
    await request(app.getHttpServer()).get(`/api/v1/students/${student.id}/enrollments`).expect(200).expect(({ body }) => expect(body.data.map((row: { id: string }) => row.id)).toContain(enrollmentId));
    await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: group.id }).expect(409).expect(({body})=>expect(body.error.reasonCode).toBe('ENROLLMENT_ALREADY_ACTIVE'));
    await request(app.getHttpServer()).get('/api/v1/enrollments/not-a-uuid').expect(400);
  });

  it('deactivates and re-enrolls as a new historical period, retaining dates and preventing duplicate active rows', async () => {
    const student = await makeStudent('History');
    const group = await makeGroup('History Group');
    const first = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: group.id }).expect(201);
    enrollmentIds.push(first.body.data.id);
    const inactive = await request(app.getHttpServer()).patch(`/api/v1/enrollments/${first.body.data.id}`).send({ status: 'INACTIVE' }).expect(200);
    expect(inactive.body.data.status).toBe('INACTIVE');
    expect(inactive.body.data.endedAt).toBeTruthy();
    expect(inactive.body.data.endReason).toBe('DEACTIVATED');
    await request(app.getHttpServer()).patch(`/api/v1/enrollments/${first.body.data.id}`).send({ status: 'ACTIVE' }).expect(400);
    const second = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: group.id }).expect(201);
    enrollmentIds.push(second.body.data.id);
    expect(second.body.data.id).not.toBe(first.body.data.id);
    const history = await request(app.getHttpServer()).get(`/api/v1/students/${student.id}/enrollments`).query({ status: 'ALL' }).expect(200);
    expect(history.body.data).toHaveLength(2);
    expect(await prisma.enrollment.count({ where: { studentId: student.id, classGroupId: group.id, status: 'ACTIVE' } })).toBe(1);
  });

  it('filters enrollment history by status and search term', async () => {
    const student = await makeStudent('Searchable');
    const group = await makeGroup('Searchable Piano Group');
    const created = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: group.id }).expect(201);
    enrollmentIds.push(created.body.data.id);
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${group.id}/enrollments`).query({ status: 'ACTIVE', search: 'Searchable' }).expect(200).expect(({ body }) => expect(body.data).toHaveLength(1));
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${group.id}/enrollments`).query({ status: 'INACTIVE' }).expect(200).expect(({ body }) => expect(body.data).toHaveLength(0));
  });

  it('rejects inactive student/group and validates capacity against PostgreSQL', async () => {
    const inactiveStudent = await makeStudent('Inactive');
    await prisma.student.update({ where: { id: inactiveStudent.id }, data: { status: 'INACTIVE' } });
    const group = await makeGroup('Capacity Group', 1);
    await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: inactiveStudent.id, classGroupId: group.id }).expect(400);
    const inactiveGroup = await makeGroup('Inactive Group');
    await prisma.classGroup.update({ where: { id: inactiveGroup.id }, data: { status: 'INACTIVE' } });
    const activeStudent = await makeStudent('Capacity');
    await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: activeStudent.id, classGroupId: inactiveGroup.id }).expect(400);
    const firstStudent = await makeStudent('Seat One');
    const secondStudent = await makeStudent('Seat Two');
    const first = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: firstStudent.id, classGroupId: group.id }).expect(201);
    enrollmentIds.push(first.body.data.id);
    await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: secondStudent.id, classGroupId: group.id }).expect(400);
    expect(await prisma.enrollment.count({ where: { classGroupId: group.id, status: 'ACTIVE' } })).toBe(1);
  });

  it('serializes simultaneous enrollment requests and capacity changes with the class-group row lock', async () => {
    const group = await makeGroup('Concurrent Enrollment Group', 1);
    const students = await Promise.all([makeStudent('Concurrent One'), makeStudent('Concurrent Two')]);
    const outcomes = await Promise.all(students.map((student) => request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: group.id }))) as Array<{ status: number; body: { data?: { id: string } } }>;
    for (const response of outcomes) if (response.body.data?.id) enrollmentIds.push(response.body.data.id);
    expect(outcomes.map((response) => response.status).sort()).toEqual([201, 400]);

    const secondGroup = await makeGroup('Capacity Race Group', 2);
    const initialStudent = await makeStudent('Race Initial');
    const contender = await makeStudent('Race Contender');
    const initial = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: initialStudent.id, classGroupId: secondGroup.id }).expect(201);
    enrollmentIds.push(initial.body.data.id);
    const race = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: contender.id, classGroupId: secondGroup.id }),
      request(app.getHttpServer()).patch(`/api/v1/class-groups/${secondGroup.id}`).send({ capacity: 1 })
    ]);
    const persistedGroup = await prisma.classGroup.findUniqueOrThrow({ where: { id: secondGroup.id }, select: { capacity: true } });
    const activeCount = await prisma.enrollment.count({ where: { classGroupId: secondGroup.id, status: 'ACTIVE' } });
    expect(persistedGroup.capacity).toBeGreaterThanOrEqual(activeCount);
    expect(race.some((response) => response.status === 200 || response.status === 201)).toBe(true);
    expect(race.some((response) => response.status === 400)).toBe(true);
    const contenderEnrollment = await prisma.enrollment.findFirst({ where: { studentId: contender.id, classGroupId: secondGroup.id } });
    if (contenderEnrollment) enrollmentIds.push(contenderEnrollment.id);
  });

  it('serializes student deactivation and enrollment creation in student-first lock order', async () => {
    const group = await makeGroup('Student Status Lock Group');
    const deactivationFirstStudent = await makeStudent('Deactivate First');
    const heldFirst = await holdStudentRowLock(deactivationFirstStudent.id);
    try {
      const deactivate = request(app.getHttpServer()).patch('/api/v1/students/' + deactivationFirstStudent.id).send({ status: 'INACTIVE' }).then((response) => response);
      await waitForLockWait('students', 1);
      const create = request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: deactivationFirstStudent.id, classGroupId: group.id }).then((response) => response);
      await waitForLockWait('students', 2);
      heldFirst.unlock();
      const [deactivated, rejected] = await Promise.all([deactivate, create]);
      expect(deactivated.status).toBe(200);
      expect(rejected.status).toBe(400);
      expect(await prisma.enrollment.count({ where: { studentId: deactivationFirstStudent.id, classGroupId: group.id } })).toBe(0);
    } finally { heldFirst.unlock(); await heldFirst.done; }

    const createFirstStudent = await makeStudent('Create First');
    const heldSecond = await holdStudentRowLock(createFirstStudent.id);
    try {
      const create = request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: createFirstStudent.id, classGroupId: group.id }).then((response) => response);
      await waitForLockWait('students', 1);
      const deactivate = request(app.getHttpServer()).patch('/api/v1/students/' + createFirstStudent.id).send({ status: 'INACTIVE' }).then((response) => response);
      await waitForLockWait('students', 2);
      heldSecond.unlock();
      const [created, deactivated] = await Promise.all([create, deactivate]);
      expect(created.status).toBe(201);
      expect(deactivated.status).toBe(200);
      enrollmentIds.push(created.body.data.id);
      expect(await prisma.student.findUniqueOrThrow({ where: { id: createFirstStudent.id } })).toMatchObject({ status: 'INACTIVE' });
      expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: created.body.data.id } })).toMatchObject({ status: 'ACTIVE', studentId: createFirstStudent.id, classGroupId: group.id });
    } finally { heldSecond.unlock(); await heldSecond.done; }
  });

  it('serializes class-group deactivation and enrollment creation while preserving existing history', async () => {
    const deactivateFirstGroup = await makeGroup('Deactivate Group First', 4);
    const preservedStudent = await makeStudent('Preserved Existing');
    const newStudent = await makeStudent('Rejected New');
    const existing = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: preservedStudent.id, classGroupId: deactivateFirstGroup.id }).expect(201);
    enrollmentIds.push(existing.body.data.id);
    const heldFirst = await holdClassGroupRowLock(deactivateFirstGroup.id);
    try {
      const deactivate = request(app.getHttpServer()).patch('/api/v1/class-groups/' + deactivateFirstGroup.id).send({ status: 'INACTIVE' }).then((response) => response);
      await waitForLockWait('class_groups', 1);
      const create = request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: newStudent.id, classGroupId: deactivateFirstGroup.id }).then((response) => response);
      await waitForLockWait('class_groups', 2);
      heldFirst.unlock();
      const [deactivated, rejected] = await Promise.all([deactivate, create]);
      expect(deactivated.status).toBe(200);
      expect(rejected.status).toBe(400);
      expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: existing.body.data.id } })).toMatchObject({ status: 'ACTIVE', classGroupId: deactivateFirstGroup.id });
      expect(await prisma.enrollment.count({ where: { studentId: newStudent.id, classGroupId: deactivateFirstGroup.id } })).toBe(0);
    } finally { heldFirst.unlock(); await heldFirst.done; }

    const createFirstGroup = await makeGroup('Create Group First', 4);
    const createdStudent = await makeStudent('Preserved New');
    const heldSecond = await holdClassGroupRowLock(createFirstGroup.id);
    try {
      const create = request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: createdStudent.id, classGroupId: createFirstGroup.id }).then((response) => response);
      await waitForLockWait('class_groups', 1);
      const deactivate = request(app.getHttpServer()).patch('/api/v1/class-groups/' + createFirstGroup.id).send({ status: 'INACTIVE' }).then((response) => response);
      await waitForLockWait('class_groups', 2);
      heldSecond.unlock();
      const [created, deactivated] = await Promise.all([create, deactivate]);
      expect(created.status).toBe(201);
      expect(deactivated.status).toBe(200);
      enrollmentIds.push(created.body.data.id);
      expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: created.body.data.id } })).toMatchObject({ status: 'ACTIVE', classGroupId: createFirstGroup.id });
      expect(await prisma.classGroup.findUniqueOrThrow({ where: { id: createFirstGroup.id } })).toMatchObject({ status: 'INACTIVE' });
    } finally { heldSecond.unlock(); await heldSecond.done; }
  });

  it('transfers atomically, preserves source history, and rejects full or already-active destinations', async () => {
    const student = await makeStudent('Transfer');
    const sourceGroup = await makeGroup('Transfer Source');
    const destination = await makeGroup('Transfer Destination', 2);
    const source = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: sourceGroup.id }).expect(201);
    enrollmentIds.push(source.body.data.id);
    const priorDestination = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: destination.id }).expect(201);
    enrollmentIds.push(priorDestination.body.data.id);
    await request(app.getHttpServer()).patch(`/api/v1/enrollments/${priorDestination.body.data.id}`).send({ status: 'INACTIVE' }).expect(200);
    const transferred = await request(app.getHttpServer()).post(`/api/v1/enrollments/${source.body.data.id}/transfer`).send({ destinationClassGroupId: destination.id }).expect(201);
    enrollmentIds.push(transferred.body.data.id);
    expect(transferred.body.data.classGroup.id).toBe(destination.id);
    const endedSource = await prisma.enrollment.findUniqueOrThrow({ where: { id: source.body.data.id } });
    expect(endedSource.status).toBe('INACTIVE');
    expect(endedSource.endReason).toBe('TRANSFERRED');
    expect(endedSource.endedAt).toBeTruthy();
    expect(endedSource.transferToEnrollmentId).toBe(transferred.body.data.id);
    expect(await prisma.enrollment.count({ where: { studentId: student.id, classGroupId: destination.id } })).toBe(2);

    const historyCountAfterTransfer = await prisma.enrollment.count({ where: { organizationId, studentId: student.id } });
    const retry = await request(app.getHttpServer()).post('/api/v1/enrollments/' + source.body.data.id + '/transfer').send({ destinationClassGroupId: destination.id }).expect(400);
    expect(retry.body.error.message).toContain('Only active enrollments');
    expect(await prisma.enrollment.count({ where: { organizationId, studentId: student.id } })).toBe(historyCountAfterTransfer);
    expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: source.body.data.id } })).toMatchObject({ transferToEnrollmentId: transferred.body.data.id, endReason: 'TRANSFERRED' });

    const alreadyEnrolledStudent = await makeStudent('Already Active Destination');
    const alreadyEnrolledSourceGroup = await makeGroup('Already Active Source');
    const alreadyEnrolledDestinationGroup = await makeGroup('Already Active Destination Group');
    const alreadyEnrolledSource = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: alreadyEnrolledStudent.id, classGroupId: alreadyEnrolledSourceGroup.id }).expect(201);
    enrollmentIds.push(alreadyEnrolledSource.body.data.id);
    const alreadyEnrolledDestination = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: alreadyEnrolledStudent.id, classGroupId: alreadyEnrolledDestinationGroup.id }).expect(201);
    enrollmentIds.push(alreadyEnrolledDestination.body.data.id);
    const existingPairCount = await prisma.enrollment.count({ where: { organizationId, studentId: alreadyEnrolledStudent.id } });
    await request(app.getHttpServer()).post('/api/v1/enrollments/' + alreadyEnrolledSource.body.data.id + '/transfer').send({ destinationClassGroupId: alreadyEnrolledDestinationGroup.id }).expect(409).expect(({body})=>expect(body.error.reasonCode).toBe('ENROLLMENT_ALREADY_ACTIVE'));
    expect(await prisma.enrollment.count({ where: { organizationId, studentId: alreadyEnrolledStudent.id } })).toBe(existingPairCount);
    expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: alreadyEnrolledSource.body.data.id } })).toMatchObject({ status: 'ACTIVE', transferToEnrollmentId: null });
    expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: alreadyEnrolledDestination.body.data.id } })).toMatchObject({ status: 'ACTIVE' });

    const anotherStudent = await makeStudent('Transfer Full');
    const fullSeatStudent = await makeStudent('Full Destination Seat');
    const fullDestination = await makeGroup('Full Transfer Destination', 1);
    const fullSeat = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: fullSeatStudent.id, classGroupId: fullDestination.id }).expect(201);
    enrollmentIds.push(fullSeat.body.data.id);
    const fullSource = await makeGroup('Full Transfer Source');
    const fullSourceEnrollment = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: anotherStudent.id, classGroupId: fullSource.id }).expect(201);
    enrollmentIds.push(fullSourceEnrollment.body.data.id);
    const beforeFailedTransfer = await prisma.enrollment.count({ where: { organizationId, studentId: anotherStudent.id } });
    await request(app.getHttpServer()).post(`/api/v1/enrollments/${fullSourceEnrollment.body.data.id}/transfer`).send({ destinationClassGroupId: fullDestination.id }).expect(400);
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: fullSourceEnrollment.body.data.id } })).status).toBe('ACTIVE');
    expect(await prisma.enrollment.count({ where: { organizationId, studentId: anotherStudent.id } })).toBe(beforeFailedTransfer);
    expect(await prisma.enrollment.count({ where: { organizationId, studentId: anotherStudent.id, classGroupId: fullDestination.id } })).toBe(0);
    await request(app.getHttpServer()).post(`/api/v1/enrollments/${fullSourceEnrollment.body.data.id}/transfer`).send({ destinationClassGroupId: fullSource.id }).expect(400);
  });

  it('serializes concurrent transfers from one source and creates exactly one destination period', async () => {
    const student = await makeStudent('Concurrent Transfer');
    const sourceGroup = await makeGroup('Concurrent Transfer Source');
    const destinationA = await makeGroup('Concurrent Transfer Destination A');
    const destinationB = await makeGroup('Concurrent Transfer Destination B');
    const source = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: sourceGroup.id }).expect(201);
    enrollmentIds.push(source.body.data.id);
    const responses = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/enrollments/' + source.body.data.id + '/transfer').send({ destinationClassGroupId: destinationA.id }),
      request(app.getHttpServer()).post('/api/v1/enrollments/' + source.body.data.id + '/transfer').send({ destinationClassGroupId: destinationB.id })
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 400]);
    const successful = responses.find((response) => response.status === 201)!;
    enrollmentIds.push(successful.body.data.id);
    const rows = await prisma.enrollment.findMany({ where: { organizationId, studentId: student.id }, orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.status === 'ACTIVE')).toHaveLength(1);
    const ended = rows.find((row) => row.id === source.body.data.id)!;
    const target = rows.find((row) => row.id === successful.body.data.id)!;
    expect(ended).toMatchObject({ status: 'INACTIVE', endReason: 'TRANSFERRED', transferToEnrollmentId: target.id });
    expect(target).toMatchObject({ status: 'ACTIVE', organizationId, studentId: student.id });
    expect([destinationA.id, destinationB.id]).toContain(target.classGroupId);
    expect(await prisma.enrollment.count({ where: { organizationId, studentId: student.id, classGroupId: target.classGroupId } })).toBe(1);
  });

  it('rolls back destination creation if ending the source fails in PostgreSQL', async () => {
    const student = await makeStudent('Forced Rollback');
    const sourceGroup = await makeGroup('Forced Rollback Source');
    const destinationGroup = await makeGroup('Forced Rollback Destination');
    const source = await request(app.getHttpServer()).post('/api/v1/enrollments').send({ studentId: student.id, classGroupId: sourceGroup.id }).expect(201);
    enrollmentIds.push(source.body.data.id);
    const idsBefore = (await prisma.enrollment.findMany({ where: { organizationId, studentId: student.id }, select: { id: true }, orderBy: { id: 'asc' } })).map((row) => row.id);
    const triggerName = 'activityos_test_force_transfer_failure_trigger';
    const functionName = 'activityos_test_force_transfer_failure';
    try {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS ' + triggerName + ' ON "enrollments"');
      await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS ' + functionName + '()');
      await prisma.$executeRawUnsafe(
        'CREATE FUNCTION ' + functionName + '() RETURNS trigger LANGUAGE plpgsql AS $function$ BEGIN IF NEW."end_reason" = \'TRANSFERRED\'::"EnrollmentEndReason" THEN RAISE EXCEPTION \'forced transfer update failure\'; END IF; RETURN NEW; END; $function$'
      );
      await prisma.$executeRawUnsafe('CREATE TRIGGER ' + triggerName + ' BEFORE UPDATE ON "enrollments" FOR EACH ROW EXECUTE FUNCTION ' + functionName + '()');
      await request(app.getHttpServer()).post('/api/v1/enrollments/' + source.body.data.id + '/transfer').send({ destinationClassGroupId: destinationGroup.id }).expect(500);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS ' + triggerName + ' ON "enrollments"');
      await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS ' + functionName + '()');
    }
    const idsAfter = (await prisma.enrollment.findMany({ where: { organizationId, studentId: student.id }, select: { id: true }, orderBy: { id: 'asc' } })).map((row) => row.id);
    expect(idsAfter).toEqual(idsBefore);
    expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: source.body.data.id } })).toMatchObject({ status: 'ACTIVE', endedAt: null, endReason: null, transferToEnrollmentId: null });
    expect(await prisma.enrollment.count({ where: { organizationId, studentId: student.id, classGroupId: destinationGroup.id } })).toBe(0);
  });

  it('isolates reads, updates, transfers, and nested lists across organizations', async () => {
    const student = await makeStudent('Foreign', foreignOrganizationId);
    const group = await makeGroup('Foreign Group', 2, foreignOrganizationId, foreignInstructorId);
    const enrollment = await prisma.enrollment.create({ data: { organizationId: foreignOrganizationId, studentId: student.id, classGroupId: group.id } });
    foreignEnrollmentIds.push(enrollment.id);
    await request(app.getHttpServer()).get(`/api/v1/enrollments/${enrollment.id}`).expect(404);
    await request(app.getHttpServer()).patch(`/api/v1/enrollments/${enrollment.id}`).send({ status: 'INACTIVE' }).expect(404);
    const localGroup = await makeGroup('Local Transfer Target');
    await request(app.getHttpServer()).post(`/api/v1/enrollments/${enrollment.id}/transfer`).send({ destinationClassGroupId: localGroup.id }).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${group.id}/enrollments`).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/students/${student.id}/enrollments`).expect(404);
    expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).toMatchObject({ status: 'ACTIVE', organizationId: foreignOrganizationId });
  });
});
