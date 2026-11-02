import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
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
    if (classGroupIds.length) {
      await prisma.recurringSchedule.deleteMany({ where: { organizationId, classGroupId: { in: classGroupIds } } });
      await prisma.enrollment.deleteMany({ where: { organizationId, classGroupId: { in: classGroupIds } } });
      await prisma.classGroup.deleteMany({ where: { organizationId, id: { in: classGroupIds } } });
    }
    if (studentIds.length) await prisma.student.deleteMany({ where: { organizationId, id: { in: studentIds } } });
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
    const updated = await request(app.getHttpServer()).patch(`/api/v1/class-groups/${groupId}`).send({
      instructorId: alternateInstructor.body.data.id, capacity: 6, description: 'Updated integration group'
    }).expect(200);
    expect(updated.body.data.instructor.id).toBe(alternateInstructor.body.data.id);
    expect(updated.body.data.capacity).toBe(6);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).instructorId).toBe(alternateInstructor.body.data.id);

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
  });

  it('creates multiple local-time schedules, validates time ranges, prevents duplicates and instructor overlaps, and edits/removes schedules', async () => {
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
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 6, startTime: '09:00', endTime: '10:00' }).expect(400);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${group.id}/schedules`).send({ dayOfWeek: 8, startTime: '11:00', endTime: '12:00' }).expect(400);

    const anotherGroup = await request(app.getHttpServer()).post('/api/v1/class-groups').send({
      name: 'Integration Instructor Conflict', instructorId: group.instructorId, capacity: 10
    }).expect(201);
    const anotherGroupId = anotherGroup.body.data.id as string;
    classGroupIds.push(anotherGroupId);
    await request(app.getHttpServer()).post(`/api/v1/class-groups/${anotherGroupId}/schedules`).send({
      dayOfWeek: 6, startTime: '09:30', endTime: '10:30'
    }).expect(400);

    await request(app.getHttpServer()).patch(`/api/v1/class-groups/${group.id}/schedules/${scheduleId}`).send({ endTime: '10:15' }).expect(200);
    expect((await prisma.recurringSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).endTime).toBe('10:15');
    await request(app.getHttpServer()).delete(`/api/v1/class-groups/${group.id}/schedules/${scheduleId}`).expect(200);
    expect(await prisma.recurringSchedule.findUnique({ where: { id: scheduleId } })).toBeNull();
  });
});
