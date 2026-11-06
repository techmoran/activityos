import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClassSessionsService } from '../src/class-sessions/class-sessions.service';
import { getIsoWeekday, getTodayInTimezone } from '../src/class-sessions/session-time';

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

describe('Dashboard and student API (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let organizationId: string;
  let createdStudentId: string | undefined;
  let foreignOrganizationId: string | undefined;
  let foreignStudentId: string | undefined;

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
  });

  afterAll(async () => {
    if (createdStudentId) await prisma.student.delete({ where: { id: createdStudentId } });
    if (foreignStudentId) await prisma.student.delete({ where: { id: foreignStudentId } });
    if (foreignOrganizationId) await prisma.organization.delete({ where: { id: foreignOrganizationId } });
    await app.close();
  });

  it('reports real PostgreSQL counts and returns the created student', async () => {
    const before = await prisma.student.count({ where: { organizationId, status: 'ACTIVE' } });
    const summary = await request(app.getHttpServer()).get('/api/v1/dashboard/summary').expect(200);
    expect(summary.body.data.counts.students).toBe(before);
    expect(summary.body.data.counts.classGroups).toBe(await prisma.classGroup.count({ where: { organizationId, status: 'ACTIVE' } }));
    expect(summary.body.data.counts.instructors).toBe(await prisma.instructor.count({ where: { organizationId, status: 'ACTIVE' } }));
    expect(summary.body.data.weeklySchedule).toEqual(expect.objectContaining({
      startDate: expect.any(String), endDate: expect.any(String), timeZone: 'America/Los_Angeles', count: expect.any(Number)
    }));
    expect(summary.body.data.todayActivity).toEqual(expect.objectContaining({
      localDate: expect.any(String), timeZone: 'America/Los_Angeles', entries: expect.any(Array)
    }));

    const response = await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: 'Integration', lastName: 'Student', email: 'integration@example.test' }).expect(201);
    createdStudentId = response.body.data.id;
    expect(response.body.data.firstName).toBe('Integration');
    expect(await prisma.student.count({ where: { organizationId, status: 'ACTIVE' } })).toBe(before + 1);
    await request(app.getHttpServer()).get(`/api/v1/students/${createdStudentId}`).expect(200);
  });

  it('returns organization-local activity and expected enrollments without changing scheduling or enrollment data', async () => {
    const organization = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } });
    const snapshot = async () => ({
      organization: await prisma.organization.findMany({ where: { id: organizationId }, orderBy: { id: 'asc' } }),
      groups: await prisma.classGroup.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      instructors: await prisma.instructor.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      schedules: await prisma.recurringSchedule.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      versions: await prisma.recurringScheduleVersion.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      pauses: await prisma.recurringSchedulePause.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      assignments: await prisma.classGroupInstructorAssignment.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      sessions: await prisma.classSession.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      history: await prisma.classSessionHistory.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
      enrollments: await prisma.enrollment.findMany({ where: { organizationId }, orderBy: { id: 'asc' } })
    });
    const before = await snapshot();

    const response = await request(app.getHttpServer()).get('/api/v1/dashboard/summary').expect(200);
    const after = await snapshot();
    const data = response.body.data;
    const today = getTodayInTimezone(organization.timezone);
    const expectedWeekStart = shiftDate(today, 1 - getIsoWeekday(today));
    const expectedWeekEnd = shiftDate(expectedWeekStart, 6);
    const calendar = await app.get(ClassSessionsService).listCalendar({ fromDate: expectedWeekStart, toDate: expectedWeekEnd });
    const activeGroupIds = new Set(before.groups.filter((group) => group.status === 'ACTIVE').map((group) => group.id));
    const expectedWeekCount = calendar.data.entries.filter((entry) =>
      activeGroupIds.has(entry.classGroupId) && entry.status !== 'CANCELLED' &&
      !(entry.entryType === 'PERSISTED' && entry.recurringSchedule?.archivedAt)
    ).length;

    expect(after).toEqual(before);
    expect(data.weeklySchedule).toEqual({ startDate: expectedWeekStart, endDate: expectedWeekEnd, timeZone: organization.timezone, count: expectedWeekCount });
    expect(data.todayActivity.localDate).toBe(today);
    for (const entry of data.todayActivity.entries) {
      expect(entry.sessionDate).toBe(today);
      expect(entry.expectedStudentCount).toBe(await prisma.enrollment.count({
        where: { organizationId, classGroupId: entry.classGroupId, status: 'ACTIVE' }
      }));
      expect(entry.instructorId).toBeTruthy();
      expect(entry.instructorName).toBeTruthy();
    }
  });

  it('rejects invalid student input', async () => {
    const blank = await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: '', lastName: 'Student' }).expect(400);
    expect(blank.body.error.fields.firstName).toBeDefined();
    const invalid = await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: 'Anjali123', lastName: 'Patel', email: 'anjali@', phone: 'abc1234567' }).expect(400);
    expect(invalid.body.error.fields).toEqual(expect.objectContaining({ firstName: expect.any(String), email: expect.any(String), phone: expect.any(String) }));
    await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: 'A'.repeat(26), lastName: 'Patel' }).expect(400);
    await request(app.getHttpServer()).post('/api/v1/students').send({ firstName: 'Anjali', lastName: 'Patel', organizationId }).expect(400);
  });

  it('searches students by name or email and filters by status', async () => {
    const byName = await request(app.getHttpServer())
      .get('/api/v1/students')
      .query({ search: 'Integration Student', status: 'ACTIVE' })
      .expect(200);
    expect(byName.body.data.map((student: { id: string }) => student.id)).toContain(createdStudentId);

    const byEmail = await request(app.getHttpServer())
      .get('/api/v1/students')
      .query({ search: 'integration@example.test', status: 'ACTIVE' })
      .expect(200);
    expect(byEmail.body.data.map((student: { id: string }) => student.id)).toContain(createdStudentId);

    await request(app.getHttpServer())
      .get('/api/v1/students')
      .query({ search: 'Integration Student', status: 'INACTIVE' })
      .expect(200)
      .expect(({ body }) => expect(body.data).toHaveLength(0));
  });

  it('updates and persists fields while preserving createdAt and advancing updatedAt', async () => {
    const before = await prisma.student.findUniqueOrThrow({ where: { id: createdStudentId } });
    await new Promise((resolve) => setTimeout(resolve, 10));

    const response = await request(app.getHttpServer())
      .patch(`/api/v1/students/${createdStudentId}`)
      .send({ firstName: 'Updated', lastName: 'Integration', email: null, phone: '555-0199', status: 'INACTIVE' })
      .expect(200);

    expect(response.body.data.firstName).toBe('Updated');
    expect(response.body.data.email).toBeNull();
    expect(response.body.data.status).toBe('INACTIVE');

    const persisted = await prisma.student.findUniqueOrThrow({ where: { id: createdStudentId } });
    expect(persisted.firstName).toBe('Updated');
    expect(persisted.lastName).toBe('Integration');
    expect(persisted.email).toBeNull();
    expect(persisted.phone).toBe('5550199');
    expect(persisted.status).toBe('INACTIVE');
    expect(persisted.organizationId).toBe(organizationId);
    expect(persisted.createdAt.toISOString()).toBe(before.createdAt.toISOString());
    expect(persisted.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());

    await request(app.getHttpServer()).patch(`/api/v1/students/${createdStudentId}`).send({ firstName: 'Partial Update' }).expect(200);
    const partiallyUpdated = await prisma.student.findUniqueOrThrow({ where: { id: createdStudentId } });
    expect(partiallyUpdated.firstName).toBe('Partial Update');
    expect(partiallyUpdated.lastName).toBe('Integration');
    expect(partiallyUpdated.phone).toBe('5550199');
    expect(partiallyUpdated.status).toBe('INACTIVE');
  });

  it('rejects malformed student IDs and invalid update bodies', async () => {
    await request(app.getHttpServer()).patch('/api/v1/students/not-a-uuid').send({ firstName: 'Updated' }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/students/${createdStudentId}`).send({ firstName: '   ' }).expect(400);
    const invalidContact = await request(app.getHttpServer())
      .patch(`/api/v1/students/${createdStudentId}`)
      .send({ email: 'anjali@', phone: 'abc1234567' })
      .expect(400);
    expect(invalidContact.body.error.fields).toEqual(expect.objectContaining({ email: expect.any(String), phone: expect.any(String) }));
    await request(app.getHttpServer()).patch(`/api/v1/students/${createdStudentId}`).send({ firstName: 'A'.repeat(26) }).expect(400);
    await request(app.getHttpServer()).patch(`/api/v1/students/${createdStudentId}`).send({ organizationId, firstName: 'Changed' }).expect(400);
  });

  it('returns 404 when a valid student ID is not in the selected organization', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/students/00000000-0000-4000-8000-000000000000')
      .send({ firstName: 'Nobody' })
      .expect(404);
  });

  it('does not update a student owned by another organization', async () => {
    const foreignOrganization = await prisma.organization.create({
      data: { name: 'Temporary Integration Organization', slug: `integration-${Date.now()}` }
    });
    foreignOrganizationId = foreignOrganization.id;
    const foreignStudent = await prisma.student.create({
      data: { organizationId: foreignOrganization.id, firstName: 'Foreign', lastName: 'Student' }
    });
    foreignStudentId = foreignStudent.id;

    await request(app.getHttpServer())
      .patch(`/api/v1/students/${foreignStudent.id}`)
      .send({ firstName: 'Should Not Change' })
      .expect(404);

    const unchanged = await prisma.student.findUniqueOrThrow({ where: { id: foreignStudent.id } });
    expect(unchanged.firstName).toBe('Foreign');
    expect(unchanged.organizationId).toBe(foreignOrganization.id);
  });
});
