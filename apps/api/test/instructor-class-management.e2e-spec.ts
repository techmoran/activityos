import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { getTodayInTimezone } from '../src/class-sessions/session-time';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Instructor, class group and recurring schedule API (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let timezone = 'America/Los_Angeles';
  const instructorIds: string[] = [];
  const classGroupIds: string[] = [];
  const studentIds: string[] = [];
  let foreignOrganizationId: string | undefined;
  let foreignInstructorId: string | undefined;
  let foreignClassGroupId: string | undefined;
  let foreignScheduleId: string | undefined;
  let timezoneTestOrganizationId: string | undefined;
  let timezoneTestInstructorId: string | undefined;
  let timezoneTestClassGroupId: string | undefined;

  function plusLocalDays(value: string, days: number): string {
    const date = new Date(`${value}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  beforeAll(async () => {
    process.env.DEMO_ORGANIZATION_SLUG = 'demo-dance-academy';
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) => {
        const fields = Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]));
        return new BadRequestException({ message: 'Validation failed', fields });
      }
    }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const organization = await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-dance-academy' } });
    organizationId = organization.id;
    timezone = organization.timezone;
  });

  afterAll(async () => {
    if (timezoneTestOrganizationId) {
      await prisma.recurringScheduleVersion.deleteMany({ where: { organizationId: timezoneTestOrganizationId } });
      await prisma.recurringSchedule.deleteMany({ where: { organizationId: timezoneTestOrganizationId } });
      if (timezoneTestClassGroupId) await prisma.classGroup.delete({ where: { id: timezoneTestClassGroupId } });
      if (timezoneTestInstructorId) await prisma.instructor.delete({ where: { id: timezoneTestInstructorId } });
      await prisma.organizationTimezoneVersion.deleteMany({ where: { organizationId: timezoneTestOrganizationId } });
      await prisma.organization.delete({ where: { id: timezoneTestOrganizationId } });
    }
    if (classGroupIds.length) {
      await prisma.recurringScheduleVersion.deleteMany({ where: { organizationId, classGroupId: { in: classGroupIds } } });
      await prisma.recurringSchedule.deleteMany({ where: { organizationId, classGroupId: { in: classGroupIds } } });
      await prisma.enrollment.deleteMany({ where: { organizationId, classGroupId: { in: classGroupIds } } });
      await prisma.classGroupInstructorAssignment.deleteMany({ where: { organizationId, classGroupId: { in: classGroupIds } } });
      await prisma.classGroup.deleteMany({ where: { organizationId, id: { in: classGroupIds } } });
    }
    if (studentIds.length) await prisma.student.deleteMany({ where: { organizationId, id: { in: studentIds } } });
    if (foreignScheduleId) await prisma.recurringSchedule.delete({ where: { id: foreignScheduleId } });
    if (foreignClassGroupId) await prisma.classGroup.delete({ where: { id: foreignClassGroupId } });
    if (instructorIds.length) await prisma.instructor.deleteMany({ where: { organizationId, id: { in: instructorIds } } });
    if (foreignInstructorId) await prisma.instructor.delete({ where: { id: foreignInstructorId } });
    if (foreignOrganizationId) await prisma.organization.delete({ where: { id: foreignOrganizationId } });
    await app.close();
  });

  it('reads the organization timezone and rejects invalid timezone identifiers', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/organization').expect(200);
    expect(response.body.data.timezone).toBe(timezone);
    await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'Not/A_Timezone' }).expect(400);
  });

  it('changes timezone only when schedules are absent and serializes timezone changes with schedule creation', async () => {
    const slug = `integration-timezone-${Date.now()}`;
    const organization = await prisma.organization.create({ data: {
      name: 'Temporary Schedule Timezone Organization', slug, timezone: 'America/Los_Angeles'
    } });
    timezoneTestOrganizationId = organization.id;
    const instructor = await prisma.instructor.create({ data: {
      organizationId: organization.id, firstName: 'Temp', lastName: 'Timezone Instructor'
    } });
    timezoneTestInstructorId = instructor.id;
    const group = await prisma.classGroup.create({ data: {
      organizationId: organization.id, instructorId: instructor.id, name: 'Temporary Timezone Group'
    } });
    timezoneTestClassGroupId = group.id;
    process.env.DEMO_ORGANIZATION_SLUG = slug;

    try {
      const changed = await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/New_York' }).expect(200);
      expect(changed.body.data.timezone).toBe('America/New_York');
      await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'Not/A_Timezone' }).expect(400);

      const schedule = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({
        dayOfWeek: 1, startTime: '17:00', endTime: '18:00'
      }).expect(201);
      await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Chicago' }).expect(400).expect(({ body }) => {
        expect(body.error.fields.timezone).toMatch(/Remove all existing recurring schedules/);
      });
      expect((await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: schedule.body.data.id } })).startTime).toBe('17:00');
      expect((await request(app.getHttpServer()).get('/api/v1/organization').expect(200)).body.data.timezone).toBe('America/New_York');

      await request(app.getHttpServer()).delete(`/api/v1/class-groups/${group.id}/schedules/${schedule.body.data.id}`).expect(200);
      await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Los_Angeles' }).expect(400);
      expect((await request(app.getHttpServer()).get('/api/v1/organization').expect(200)).body.data.timezone).toBe('America/New_York');

      const raceSlug = `integration-timezone-race-${Date.now()}`;
      const raceOrganization = await prisma.organization.create({ data: { name: 'Temporary Timezone Race Organization', slug: raceSlug, timezone: 'America/Los_Angeles' } });
      const raceInstructor = await prisma.instructor.create({ data: { organizationId: raceOrganization.id, firstName: 'Temp', lastName: 'Race Instructor' } });
      const raceGroup = await prisma.classGroup.create({ data: { organizationId: raceOrganization.id, instructorId: raceInstructor.id, name: 'Temporary Timezone Race Group' } });
      process.env.DEMO_ORGANIZATION_SLUG = raceSlug;
      const timezoneRequest = request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Chicago' }).then((response) => response);
      const scheduleRequest = request(app.getHttpServer()).post(`/api/v1/class-groups/${raceGroup.id}/schedules`).send({
        dayOfWeek: 3, startTime: '18:00', endTime: '19:00'
      }).then((response) => response);
      const [timezoneResponse, scheduleResponse] = await Promise.all([timezoneRequest, scheduleRequest]);
      expect([200, 400]).toContain(timezoneResponse.status);
      expect(scheduleResponse.status).toBe(201);

      const finalOrganization = await request(app.getHttpServer()).get('/api/v1/organization').expect(200);
      expect(finalOrganization.body.data.timezone).toBe(timezoneResponse.status === 200 ? 'America/Chicago' : 'America/Los_Angeles');
      const persistedSchedule = await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleResponse.body.data.id } });
      expect(persistedSchedule).toMatchObject({ dayOfWeek: 3, startTime: '18:00', endTime: '19:00' });
      const listed = await request(app.getHttpServer()).get(`/api/v1/class-groups/${raceGroup.id}/schedules`).expect(200);
      expect(listed.body.data.timezone).toBe(finalOrganization.body.data.timezone);
      expect(listed.body.data.schedules.map((entry: { id: string }) => entry.id)).toContain(persistedSchedule.id);
      await prisma.recurringScheduleVersion.deleteMany({ where: { organizationId: raceOrganization.id } });
      await prisma.recurringSchedule.deleteMany({ where: { organizationId: raceOrganization.id } });
      await prisma.classGroup.delete({ where: { id: raceGroup.id } });
      await prisma.instructor.delete({ where: { id: raceInstructor.id } });
      await prisma.organizationTimezoneVersion.deleteMany({ where: { organizationId: raceOrganization.id } });
      await prisma.organization.delete({ where: { id: raceOrganization.id } });
      process.env.DEMO_ORGANIZATION_SLUG = slug;
    } finally {
      process.env.DEMO_ORGANIZATION_SLUG = 'demo-dance-academy';
    }
  });

  it('creates, lists, retrieves, updates, deactivates and reactivates an instructor', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/instructors').send({
      firstName: '  Yuki ', lastName: 'O’Connor', email: ' YUKI@EXAMPLE.TEST ', phone: '+1 (425) 555-1212'
    }).expect(201);
    const id = created.body.data.id as string;
    instructorIds.push(id);
    expect(created.body.data.firstName).toBe('Yuki');
    expect(created.body.data.email).toBe('yuki@example.test');
    expect(created.body.data.phone).toBe('+14255551212');
    expect((await prisma.instructor.findUniqueOrThrow({ where: { id } })).organizationId).toBe(organizationId);

    const list = await request(app.getHttpServer()).get('/api/v1/instructors').query({ search: 'Yuki O’Connor', status: 'ACTIVE' }).expect(200);
    expect(list.body.data.map((instructor: { id: string }) => instructor.id)).toContain(id);
    expect((await request(app.getHttpServer()).get(`/api/v1/instructors/${id}`).expect(200)).body.data.classGroups).toEqual([]);

    await request(app.getHttpServer()).patch(`/api/v1/instructors/${id}`).send({ lastName: 'Rivera', status: 'INACTIVE' }).expect(200);
    expect((await prisma.instructor.findUniqueOrThrow({ where: { id } })).status).toBe('INACTIVE');
    await request(app.getHttpServer()).get('/api/v1/instructors').query({ status: 'INACTIVE' }).expect(200).expect(({ body }) => {
      expect(body.data.map((instructor: { id: string }) => instructor.id)).toContain(id);
    });
    await request(app.getHttpServer()).patch(`/api/v1/instructors/${id}`).send({ status: 'ACTIVE' }).expect(200);
  });

  it('creates and edits class groups, reports enrollment capacity, and rejects cross-organization instructors', async () => {
    const instructor = await prisma.instructor.findFirstOrThrow({ where: { organizationId, status: 'ACTIVE' } });
    const created = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Saturday Batch', instructorId: instructor.id, capacity: 4, description: 'Temporary integration group'
    }).expect(201);
    const groupId = created.body.data.id as string;
    classGroupIds.push(groupId);
    expect(created.body.data.remainingCapacity).toBe(4);
    expect(created.body.data.organization.timezone).toBe(timezone);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).organizationId).toBe(organizationId);

    await request(app.getHttpServer()).get('/api/v1/class-groups').query({ search: 'Saturday Batch', status: 'ALL' }).expect(200).expect(({ body }) => {
      expect(body.data.map((group: { id: string }) => group.id)).toContain(groupId);
    });

    const alternateInstructor = await request(app.getHttpServer()).post('/api/v1/instructors').send({ firstName: 'Lina', lastName: 'Teacher' }).expect(201);
    instructorIds.push(alternateInstructor.body.data.id);
    const futureAssignmentDate = plusLocalDays(getTodayInTimezone(timezone), 1);
    const assignment = await request(app.getHttpServer()).post(`/api/v1/class-groups/${groupId}/instructor-assignments`).send({
      instructorId: alternateInstructor.body.data.id, effectiveFrom: futureAssignmentDate
    }).expect(201);
    expect(assignment.body.data.assignment).toMatchObject({ instructorId: alternateInstructor.body.data.id, effectiveFrom: futureAssignmentDate });
    const updated = await request(app.getHttpServer()).patch(`/api/v1/class-groups/${groupId}`).send({ capacity: 6, description: 'Updated integration group' }).expect(200);
    expect(updated.body.data.instructor.id).toBe(instructor.id);
    expect(updated.body.data.capacity).toBe(6);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).instructorId).toBe(instructor.id);
    expect((await prisma.classGroupInstructorAssignment.findFirstOrThrow({ where: { classGroupId: groupId, effectiveTo: { not: null } } })).effectiveTo?.toISOString().slice(0, 10)).toBe(futureAssignmentDate);

    const foreignOrganization = await prisma.organization.create({
      data: { name: 'Temporary Foreign Organization', slug: `integration-foreign-${Date.now()}` }
    });
    foreignOrganizationId = foreignOrganization.id;
    const foreignInstructor = await prisma.instructor.create({ data: {
      organizationId: foreignOrganization.id, firstName: 'Foreign', lastName: 'Instructor'
    } });
    foreignInstructorId = foreignInstructor.id;
    await request(app.getHttpServer()).post('/api/v1/class-groups').send({ name: 'Invalid Assignment', instructorId: foreignInstructor.id }).expect(400);
    foreignClassGroupId = (await prisma.classGroup.create({ data: {
      organizationId: foreignOrganization.id, instructorId: foreignInstructor.id, name: 'Foreign Group'
    } })).id;
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${foreignClassGroupId}`).expect(404);
    foreignScheduleId = (await prisma.recurringSchedule.create({ data: {
      organizationId: foreignOrganization.id, classGroupId: foreignClassGroupId,
      dayOfWeek: 1, startTime: '08:00', endTime: '09:00'
    } })).id;
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${foreignClassGroupId}/schedules`).expect(404);
    await request(app.getHttpServer()).patch(`/api/v1/class-groups/${foreignClassGroupId}/schedules/${foreignScheduleId}`).send({ endTime: '09:30' }).expect(404);
    await request(app.getHttpServer()).delete(`/api/v1/class-groups/${foreignClassGroupId}/schedules/${foreignScheduleId}`).expect(404);

    const localInstructor = await request(app.getHttpServer()).post('/api/v1/instructors').send({ firstName: 'Local', lastName: 'Schedule Teacher' }).expect(201);
    instructorIds.push(localInstructor.body.data.id);
    const localGroup = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Local Group With Foreign-Time Match', instructorId: localInstructor.body.data.id
    }).expect(201);
    classGroupIds.push(localGroup.body.data.id);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${localGroup.body.data.id}/schedules`).send({
      dayOfWeek: 1, startTime: '08:00', endTime: '09:00'
    }).expect(201);
  });

  it('preserves an existing inactive instructor assignment and only updates supplied class-group fields', async () => {
    const instructor = await request(app.getHttpServer()).post('/api/v1/instructors').send({ firstName: 'Inactive', lastName: 'Assignment' }).expect(201);
    instructorIds.push(instructor.body.data.id);
    const group = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Retained Instructor Group', instructorId: instructor.body.data.id, capacity: 9, description: 'Original description'
    }).expect(201);
    classGroupIds.push(group.body.data.id);

    await request(app.getHttpServer()).patch(`/api/v1/instructors/${instructor.body.data.id}`).send({ status: 'INACTIVE' }).expect(200);
    const updated = await request(app.getHttpServer()).patch(`/api/v1/class-groups/${group.body.data.id}`).send({ name: 'Renamed Retained Instructor Group' }).expect(200);
    expect(updated.body.data.name).toBe('Renamed Retained Instructor Group');
    expect(updated.body.data.instructor.id).toBe(instructor.body.data.id);
    expect(updated.body.data.instructor.status).toBe('INACTIVE');
    expect(updated.body.data.description).toBe('Original description');
    expect(updated.body.data.capacity).toBe(9);

    await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Invalid New Inactive Assignment', instructorId: instructor.body.data.id
    }).expect(400);
    await request(app.getHttpServer()).get('/api/v1/class-groups').query({ status: 'ALL', instructorId: instructor.body.data.id }).expect(200).expect(({ body }) => {
      expect(body.data.map((entry: { id: string }) => entry.id)).toContain(group.body.data.id);
      expect(body.data[0].instructor.status).toBe('INACTIVE');
    });
  });

  it('uses active enrollments for fullness and blocks capacity below that count', async () => {
    const instructor = await prisma.instructor.findFirstOrThrow({ where: { organizationId, status: 'ACTIVE' } });
    const created = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Capacity Batch', instructorId: instructor.id, capacity: 2
    }).expect(201);
    const groupId = created.body.data.id as string;
    classGroupIds.push(groupId);
    const students = await Promise.all([1, 2].map((index) => prisma.student.create({ data: {
      organizationId, firstName: `Capacity${index}`, lastName: 'Test'
    } })));
    studentIds.push(...students.map((student) => student.id));
    await prisma.enrollment.createMany({ data: students.map((student) => ({
      organizationId, studentId: student.id, classGroupId: groupId, status: 'ACTIVE' as const
    })) });

    const detail = await request(app.getHttpServer()).get(`/api/v1/class-groups/${groupId}`).expect(200);
    expect(detail.body.data.activeEnrollmentCount).toBe(2);
    expect(detail.body.data.remainingCapacity).toBe(0);
    expect(detail.body.data.isFull).toBe(true);
    await request(app.getHttpServer()).patch(`/api/v1/class-groups/${groupId}`).send({ capacity: 1 }).expect(400);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).capacity).toBe(2);

    const additionalStudent = await prisma.student.create({ data: { organizationId, firstName: 'Capacity3', lastName: 'Test' } });
    studentIds.push(additionalStudent.id);
    let notifyEnrollmentLocked!: () => void;
    let releaseEnrollment!: () => void;
    const enrollmentLocked = new Promise<void>((resolve) => { notifyEnrollmentLocked = resolve; });
    const holdEnrollment = new Promise<void>((resolve) => { releaseEnrollment = resolve; });
    const enrollmentWrite = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "class_groups" WHERE "id" = ${groupId}::uuid AND "organization_id" = ${organizationId}::uuid FOR UPDATE`;
      await tx.enrollment.create({ data: { organizationId, studentId: additionalStudent.id, classGroupId: groupId, status: 'ACTIVE' } });
      notifyEnrollmentLocked();
      await holdEnrollment;
    });
    await enrollmentLocked;
    const pendingCapacityUpdate = request(app.getHttpServer()).patch(`/api/v1/class-groups/${groupId}`).send({ capacity: 2 });
    const capacityUpdate = pendingCapacityUpdate.then((response) => response);
    await new Promise((resolve) => setTimeout(resolve, 50));
    releaseEnrollment();
    await enrollmentWrite;
    const responseAfterEnrollmentCommit = await capacityUpdate;
    expect(responseAfterEnrollmentCommit.status).toBe(400);
    expect(responseAfterEnrollmentCommit.body.error.fields.capacity).toMatch(/3 active enrollments/);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).capacity).toBe(2);
  });

  it('creates multiple local-time schedules, validates time ranges, prevents duplicates and instructor overlaps, and versions schedule edits', async () => {
    const group = await prisma.classGroup.findFirstOrThrow({ where: { organizationId, name: 'Integration Saturday Batch' } });
    const created = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({
      dayOfWeek: 6, startTime: '09:00', endTime: '10:00'
    }).expect(201);
    const scheduleId = created.body.data.id as string;
    expect((await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).organizationId).toBe(organizationId);

    const secondSchedule = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({
      dayOfWeek: 4, startTime: '16:00', endTime: '17:00'
    }).expect(201);
    expect(secondSchedule.body.data.id).not.toBe(scheduleId);
    await request(app.getHttpServer()).get(`/api/v1/class-groups/${group.id}/schedules`).expect(200).expect(({ body }) => {
      expect(body.data.timezone).toBe(timezone);
      expect(body.data.schedules).toHaveLength(2);
    });

    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '10:00', endTime: '10:00' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '9:00', endTime: '10:00' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '24:00', endTime: '25:00' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 8, startTime: '11:00', endTime: '12:00' }).expect(400);
    const duplicate = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '09:00', endTime: '10:00' }).expect(400);
    expect(duplicate.body.error.fields.startTime).toContain('schedule');
    const sameGroupOverlap = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '09:30', endTime: '10:30' }).expect(400);
    expect(sameGroupOverlap.body.error.fields.startTime).toContain('Integration Saturday Batch');

    const anotherGroup = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Instructor Conflict', instructorId: group.instructorId, capacity: 10
    }).expect(201);
    const anotherGroupId = anotherGroup.body.data.id as string;
    classGroupIds.push(anotherGroupId);
    const crossGroupConflict = await request(app.getHttpServer()).post(`/api/v1/class-groups/${anotherGroupId}/schedules`).send({
      dayOfWeek: 6, startTime: '09:30', endTime: '10:30'
    }).expect(400);
    expect(crossGroupConflict.body.error.fields.startTime).toContain('Integration Saturday Batch');
    expect(crossGroupConflict.body.error.fields.startTime).toContain(scheduleId);
    const adjacent = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '10:00', endTime: '11:00' }).expect(201);
    expect(adjacent.body.data.startTime).toBe('10:00');

    const biweekly = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({
      dayOfWeek: 2, weekdays: [2, 4], intervalWeeks: 2, startTime: '20:00', endTime: '21:00'
    }).expect(201);
    const biweeklyVersion = await prisma.recurringScheduleVersion.findFirstOrThrow({ where: { scheduleId: biweekly.body.data.id } });
    expect(biweeklyVersion).toMatchObject({ frequency: 'WEEKLY', pattern: 'WEEKLY_DAYS', interval: 2, weekdayMask: (1 << 1) | (1 << 3) });

    const monthly = await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({
      frequency: 'MONTHLY', pattern: 'MONTHLY_LAST_DAY', intervalMonths: 3,
      startTime: '22:00', endTime: '23:00'
    }).expect(201);
    const monthlyVersion = await prisma.recurringScheduleVersion.findFirstOrThrow({ where: { scheduleId: monthly.body.data.id } });
    expect(monthlyVersion).toMatchObject({ frequency: 'MONTHLY', pattern: 'MONTHLY_LAST_DAY', interval: 3, weekdayMask: null, dayOfMonth: null, ordinal: null, weekday: null });

    const legacyBeforePatch = await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    await request(app.getHttpServer()).patch(`/api/v1/class-groups/${group.id}/schedules/${scheduleId}`).send({ endTime: '10:15' }).expect(409);
    expect(await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).toEqual(legacyBeforePatch);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules/${secondSchedule.body.data.id}/versions`).send({
      effectiveFrom: plusLocalDays(getTodayInTimezone(timezone), 14),
      anchorLocalDate: getTodayInTimezone(timezone),
      confirmAnchor: true, weekdays: [4], startTime: '16:00', endTime: '17:30'
    }).expect(201);
    expect((await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: secondSchedule.body.data.id } })).endTime).toBe('17:00');
    expect(await prisma.recurringScheduleVersion.findMany({ where: { scheduleId: secondSchedule.body.data.id } })).toHaveLength(2);
    await request(app.getHttpServer()).delete(`/api/v1/class-groups/${group.id}/schedules/${scheduleId}`).expect(200);
    expect((await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).archivedAt).toBeInstanceOf(Date);

    const reassignmentInstructor = await request(app.getHttpServer()).post('/api/v1/instructors').send({ firstName: 'Reassign', lastName: 'Conflict' }).expect(201);
    instructorIds.push(reassignmentInstructor.body.data.id);
    const conflictedGroup = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Reassignment Conflict', instructorId: reassignmentInstructor.body.data.id
    }).expect(201);
    classGroupIds.push(conflictedGroup.body.data.id);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${conflictedGroup.body.data.id}/schedules`).send({
      dayOfWeek: 6, startTime: '09:30', endTime: '10:30'
    }).expect(201);
    const reassignmentConflict = await request(app.getHttpServer()).patch(`/api/v1/class-groups/${conflictedGroup.body.data.id}`).send({ instructorId: group.instructorId }).expect(400);
    expect(reassignmentConflict.body.error.fields.startTime).toContain('Integration Saturday Batch');
    expect(reassignmentConflict.body.error.fields.startTime).toContain(adjacent.body.data.id);

    const compatibleGroup = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Compatible Reassignment', instructorId: reassignmentInstructor.body.data.id
    }).expect(201);
    classGroupIds.push(compatibleGroup.body.data.id);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${compatibleGroup.body.data.id}/schedules`).send({
      dayOfWeek: 2, startTime: '09:00', endTime: '10:00'
    }).expect(201);
    const compatibleAssignment = await request(app.getHttpServer()).post(`/api/v1/class-groups/${compatibleGroup.body.data.id}/instructor-assignments`).send({
      instructorId: group.instructorId, effectiveFrom: plusLocalDays(getTodayInTimezone(timezone), 1)
    }).expect(201);
    expect(compatibleAssignment.body.data.compatibilityMirrorUpdated).toBe(false);

    const concurrentGroupA = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Concurrent Schedule A', instructorId: group.instructorId
    }).expect(201);
    const concurrentGroupB = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Concurrent Schedule B', instructorId: group.instructorId
    }).expect(201);
    classGroupIds.push(concurrentGroupA.body.data.id, concurrentGroupB.body.data.id);
    const simultaneousCreates = await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/class-groups/${concurrentGroupA.body.data.id}/schedules`).send({ dayOfWeek: 1, startTime: '13:00', endTime: '14:00' }).then((response) => response),
      request(app.getHttpServer()).post(`/api/v1/class-groups/${concurrentGroupB.body.data.id}/schedules`).send({ dayOfWeek: 1, startTime: '13:30', endTime: '14:30' }).then((response) => response)
    ]);
    expect(simultaneousCreates.map((response) => response.status).sort()).toEqual([201, 400]);
    const persistedMondaySchedules = await prisma.recurringSchedule.findMany({
      where: { organizationId, dayOfWeek: 1, classGroup: { instructorId: group.instructorId } },
      orderBy: { startTime: 'asc' }, select: { id: true, startTime: true, endTime: true }
    });
    for (let index = 1; index < persistedMondaySchedules.length; index++) {
      expect(persistedMondaySchedules[index].startTime >= persistedMondaySchedules[index - 1].endTime).toBe(true);
    }
  });
});
