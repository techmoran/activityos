import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { getTodayInTimezone } from '../src/class-sessions/session-time';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { ClassGroupInstructorAssignmentsService } from '../src/class-groups/class-group-instructor-assignments.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Class-group effective instructor assignments (isolated PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: ClassGroupInstructorAssignmentsService;
  let organizationId: string;
  let foreignOrganizationId: string;
  let groupId: string;
  let immediateGroupId: string;
  let baselineInstructorId: string;
  let nextInstructorId: string;
  let thirdInstructorId: string;
  let foreignInstructorId: string;
  let baselineAssignmentId: string;
  let originalSlug: string | undefined;
  const testOrganizations: string[] = [];
  const testGroups: string[] = [];
  const testInstructors: string[] = [];
  const timezone = 'America/Los_Angeles';

  const plusDays = (date: string, days: number) => {
    const result = new Date(`${date}T00:00:00.000Z`);
    result.setUTCDate(result.getUTCDate() + days);
    return result.toISOString().slice(0, 10);
  };
  const path = (id = groupId) => `/api/v1/class-groups/${id}/instructor-assignments`;
  const body = (instructorId: string, effectiveFrom: string) => ({ instructorId, effectiveFrom });

  beforeAll(async () => {
    originalSlug = process.env.DEMO_ORGANIZATION_SLUG;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true, transform: true, forbidNonWhitelisted: true,
      exceptionFactory: (errors) => new BadRequestException({
        message: 'Validation failed',
        fields: Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {}).join(' ')]))
      })
    }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    service = app.get(ClassGroupInstructorAssignmentsService);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const organization = await prisma.organization.create({ data: { name: 'Instructor Assignment Test', slug: `assignment-test-${suffix}`, timezone } });
    organizationId = organization.id;
    testOrganizations.push(organization.id);
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;
    await prisma.organizationTimezoneVersion.create({ data: { organizationId, timezone, effectiveFrom: new Date('2020-01-01T00:00:00Z'), provenance: 'INITIAL_SNAPSHOT' } });

    const [base, next, third] = await Promise.all([
      prisma.instructor.create({ data: { organizationId, firstName: 'Base', lastName: 'Teacher' } }),
      prisma.instructor.create({ data: { organizationId, firstName: 'Next', lastName: 'Teacher' } }),
      prisma.instructor.create({ data: { organizationId, firstName: 'Third', lastName: 'Teacher' } })
    ]);
    baselineInstructorId = base.id; nextInstructorId = next.id; thirdInstructorId = third.id;
    testInstructors.push(base.id, next.id, third.id);
    const today = getTodayInTimezone(timezone);
    const prior = plusDays(today, -20);
    const group = await prisma.classGroup.create({ data: { organizationId, instructorId: base.id, name: 'Future Assignment Group' } });
    groupId = group.id; testGroups.push(group.id);
    const baseline = await prisma.classGroupInstructorAssignment.create({
      data: { organizationId, classGroupId: groupId, instructorId: base.id, effectiveFrom: new Date(`${prior}T00:00:00Z`), provenance: 'MIGRATION_BASELINE' }
    });
    baselineAssignmentId = baseline.id;

    const immediateGroup = await prisma.classGroup.create({ data: { organizationId, instructorId: base.id, name: 'Immediate Assignment Group' } });
    immediateGroupId = immediateGroup.id; testGroups.push(immediateGroup.id);
    await prisma.classGroupInstructorAssignment.create({
      data: { organizationId, classGroupId: immediateGroupId, instructorId: base.id, effectiveFrom: new Date(`${prior}T00:00:00Z`), provenance: 'MIGRATION_BASELINE' }
    });

    const foreign = await prisma.organization.create({ data: { name: 'Foreign Assignment Test', slug: `assignment-foreign-${suffix}`, timezone } });
    foreignOrganizationId = foreign.id; testOrganizations.push(foreign.id);
    const foreignInstructor = await prisma.instructor.create({ data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Teacher' } });
    foreignInstructorId = foreignInstructor.id; testInstructors.push(foreignInstructor.id);
  });

  afterAll(async () => {
    if (prisma && testOrganizations.length) {
      await prisma.$transaction(async (tx) => {
        await tx.classGroupInstructorAssignment.deleteMany({ where: { organizationId: { in: testOrganizations } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: testOrganizations } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: testOrganizations } } });
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId: { in: testOrganizations } } });
        await tx.organization.deleteMany({ where: { id: { in: testOrganizations } } });
      });
    }
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app?.close();
  });

  it('lists the initial assignment and creates a future assignment while preserving the old period', async () => {
    const listedBefore = await request(app.getHttpServer()).get(path()).expect(200);
    expect(listedBefore.body.data.assignments).toHaveLength(1);
    expect(listedBefore.body.data.assignments[0]).toMatchObject({ id: baselineAssignmentId, status: 'CURRENT', instructorId: baselineInstructorId });
    const effectiveFrom = plusDays(getTodayInTimezone(timezone), 10);
    const created = await request(app.getHttpServer()).post(path()).send(body(nextInstructorId, effectiveFrom)).expect(201);
    expect(created.body.data).toMatchObject({ created: true, compatibilityMirrorUpdated: false });
    expect(created.body.data.assignment).toMatchObject({ instructorId: nextInstructorId, effectiveFrom, provenance: 'PROVIDER_CREATED' });
    const baseline = await prisma.classGroupInstructorAssignment.findUniqueOrThrow({ where: { id: baselineAssignmentId } });
    expect(baseline.effectiveTo?.toISOString().slice(0, 10)).toBe(effectiveFrom);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).instructorId).toBe(baselineInstructorId);
    const listed = await request(app.getHttpServer()).get(path()).expect(200);
    expect(listed.body.data.assignments.map((row: { status: string }) => row.status)).toEqual(['CURRENT', 'UPCOMING']);
    expect(listed.body.data.compatibilityInstructor.id).toBe(baselineInstructorId);
  });

  it('is idempotent for a repeated assignment and rejects overlapping or invalid effective dates', async () => {
    const effectiveFrom = plusDays(getTodayInTimezone(timezone), 10);
    const retry = await request(app.getHttpServer()).post(path()).send(body(nextInstructorId, effectiveFrom)).expect(201);
    expect(retry.body.data.created).toBe(false);
    const before = await prisma.classGroupInstructorAssignment.count({ where: { classGroupId: groupId, organizationId } });
    await request(app.getHttpServer()).post(path()).send(body(thirdInstructorId, plusDays(effectiveFrom, -2))).expect(400);
    await request(app.getHttpServer()).post(path()).send(body(thirdInstructorId, '2026-02-30')).expect(400);
    expect(await prisma.classGroupInstructorAssignment.count({ where: { classGroupId: groupId, organizationId } })).toBe(before);
  });

  it('rejects cross-organization and inactive instructors without changing the timeline', async () => {
    const count = await prisma.classGroupInstructorAssignment.count({ where: { organizationId, classGroupId: groupId } });
    await request(app.getHttpServer()).post(path()).send(body(foreignInstructorId, plusDays(getTodayInTimezone(timezone), 25))).expect(400);
    const inactive = await prisma.instructor.create({ data: { organizationId, firstName: 'Inactive', lastName: 'Teacher', status: 'INACTIVE' } });
    testInstructors.push(inactive.id);
    await request(app.getHttpServer()).post(path()).send(body(inactive.id, plusDays(getTodayInTimezone(timezone), 25))).expect(400);
    expect(await prisma.classGroupInstructorAssignment.count({ where: { organizationId, classGroupId: groupId } })).toBe(count);
    await request(app.getHttpServer()).get(path('00000000-0000-4000-8000-000000000001')).expect(404);
  });

  it('serializes concurrent changes and allows only one assignment at a boundary', async () => {
    const effectiveFrom = plusDays(getTodayInTimezone(timezone), 30);
    const [left, right] = await Promise.all([
      request(app.getHttpServer()).post(path()).send(body(thirdInstructorId, effectiveFrom)),
      request(app.getHttpServer()).post(path()).send(body(nextInstructorId, effectiveFrom))
    ]);
    expect([left.status, right.status].sort()).toEqual([201, 400]);
    expect(await prisma.classGroupInstructorAssignment.count({ where: { classGroupId: groupId, organizationId, effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`) } })).toBe(1);
  });

  it('updates the compatibility mirror for an effective-today transition through the legacy class-group workflow', async () => {
    const changed = await request(app.getHttpServer()).patch(`/api/v1/class-groups/${immediateGroupId}`).send({ instructorId: nextInstructorId }).expect(200);
    expect(changed.body.data.instructor.id).toBe(nextInstructorId);
    expect((await prisma.classGroup.findUniqueOrThrow({ where: { id: immediateGroupId } })).instructorId).toBe(nextInstructorId);
    const periods = await prisma.classGroupInstructorAssignment.findMany({ where: { organizationId, classGroupId: immediateGroupId }, orderBy: { effectiveFrom: 'asc' } });
    expect(periods).toHaveLength(2);
    expect(periods[0].effectiveTo?.toISOString().slice(0, 10)).toBe(getTodayInTimezone(timezone));
    expect(periods[1].effectiveFrom.toISOString().slice(0, 10)).toBe(getTodayInTimezone(timezone));
  });

  it('rolls back assignment closure, creation and mirror changes if the surrounding transaction fails', async () => {
    const future = plusDays(getTodayInTimezone(timezone), 40);
    const beforeGroup = await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } });
    const beforeAssignments = await prisma.classGroupInstructorAssignment.findMany({ where: { organizationId, classGroupId: groupId }, orderBy: { effectiveFrom: 'asc' } });
    await expect(prisma.$transaction(async (tx) => {
      await service.transitionWithinTransaction(tx, organizationId, groupId, body(baselineInstructorId, future), timezone);
      throw new Error('force test rollback');
    })).rejects.toThrow('force test rollback');
    expect(await prisma.classGroup.findUniqueOrThrow({ where: { id: groupId } })).toEqual(beforeGroup);
    expect(await prisma.classGroupInstructorAssignment.findMany({ where: { organizationId, classGroupId: groupId }, orderBy: { effectiveFrom: 'asc' } })).toEqual(beforeAssignments);
  });
});
