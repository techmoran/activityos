import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Organization timezone version lifecycle (PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let scheduledOrganizationId: string;
  let scheduledOrganizationSlug: string;
  let scheduleId: string;
  let unscheduledOrganizationId: string;
  let unscheduledOrganizationSlug: string;
  let originalSlug: string | undefined;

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

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const [scheduled, unscheduled] = await Promise.all([
      prisma.organization.create({ data: { name: 'Timezone Version Test With Schedule', slug: `timezone-version-scheduled-${suffix}` } }),
      prisma.organization.create({ data: { name: 'Timezone Version Test Without Schedule', slug: `timezone-version-unscheduled-${suffix}` } })
    ]);
    scheduledOrganizationId = scheduled.id;
    scheduledOrganizationSlug = scheduled.slug;
    unscheduledOrganizationId = unscheduled.id;
    unscheduledOrganizationSlug = unscheduled.slug;

    const instructor = await prisma.instructor.create({
      data: { organizationId: scheduledOrganizationId, firstName: 'Timezone', lastName: 'Version Test' }
    });
    const group = await prisma.classGroup.create({
      data: { organizationId: scheduledOrganizationId, instructorId: instructor.id, name: 'Timezone Version Schedule Group' }
    });
    const schedule = await prisma.recurringSchedule.create({
      data: { organizationId: scheduledOrganizationId, classGroupId: group.id, dayOfWeek: 2, startTime: '09:00', endTime: '10:00' }
    });
    scheduleId = schedule.id;
  });

  afterAll(async () => {
    const organizationIds = [scheduledOrganizationId, unscheduledOrganizationId].filter(Boolean);
    if (organizationIds.length) {
      await prisma.$transaction(async (tx) => {
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.organization.deleteMany({ where: { id: { in: organizationIds } } });
      });
    }
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app?.close();
  });

  function selectOrganization(slug: string) {
    process.env.DEMO_ORGANIZATION_SLUG = slug;
  }

  it('creates a technical initial snapshot for organizations with and without schedules', async () => {
    selectOrganization(scheduledOrganizationSlug);
    await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Los_Angeles' }).expect(200);
    const scheduledBaseline = await prisma.organizationTimezoneVersion.findMany({ where: { organizationId: scheduledOrganizationId } });
    expect(scheduledBaseline).toHaveLength(1);
    expect(scheduledBaseline[0]).toMatchObject({ timezone: 'America/Los_Angeles', effectiveTo: null, provenance: 'INITIAL_SNAPSHOT' });
    expect(await prisma.recurringSchedule.count({ where: { id: scheduleId } })).toBe(1);

    selectOrganization(unscheduledOrganizationSlug);
    await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Los_Angeles' }).expect(200);
    const unscheduledBaseline = await prisma.organizationTimezoneVersion.findMany({ where: { organizationId: unscheduledOrganizationId } });
    expect(unscheduledBaseline).toHaveLength(1);
    expect(unscheduledBaseline[0]).toMatchObject({ timezone: 'America/Los_Angeles', effectiveTo: null, provenance: 'INITIAL_SNAPSHOT' });
    expect(await prisma.recurringSchedule.count({ where: { organizationId: unscheduledOrganizationId } })).toBe(0);
  });

  it('versions valid timezone changes at one database instant and leaves old versions intact', async () => {
    selectOrganization(unscheduledOrganizationSlug);
    await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/New_York' }).expect(200);
    const versions = await prisma.organizationTimezoneVersion.findMany({
      where: { organizationId: unscheduledOrganizationId }, orderBy: { effectiveFrom: 'asc' }
    });
    expect(versions).toHaveLength(2);
    expect(versions[0]).toMatchObject({ timezone: 'America/Los_Angeles', provenance: 'INITIAL_SNAPSHOT' });
    expect(versions[1]).toMatchObject({ timezone: 'America/New_York', provenance: 'PROVIDER_CONFIRMED', effectiveTo: null });
    expect(versions[0].effectiveTo?.getTime()).toBe(versions[1].effectiveFrom.getTime());
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: unscheduledOrganizationId } })).timezone).toBe('America/New_York');

    await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'Not/A_Timezone' }).expect(400);
    expect(await prisma.organizationTimezoneVersion.count({ where: { organizationId: unscheduledOrganizationId } })).toBe(2);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: unscheduledOrganizationId } })).timezone).toBe('America/New_York');
  });

  it('rejects overlapping timezone ranges at the database constraint', async () => {
    const active = await prisma.organizationTimezoneVersion.findFirstOrThrow({
      where: { organizationId: unscheduledOrganizationId, effectiveTo: null }
    });
    await expect(prisma.organizationTimezoneVersion.create({
      data: {
        organizationId: unscheduledOrganizationId,
        timezone: 'America/Chicago',
        effectiveFrom: active.effectiveFrom,
        provenance: 'PROVIDER_CONFIRMED'
      }
    })).rejects.toThrow();
  });

  it('serializes concurrent timezone changes and keeps one contiguous active version', async () => {
    selectOrganization(unscheduledOrganizationSlug);
    const [phoenix, denver] = await Promise.all([
      request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Phoenix' }),
      request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/Denver' })
    ]);
    expect(phoenix.status).toBe(200);
    expect(denver.status).toBe(200);
    const versions = await prisma.organizationTimezoneVersion.findMany({
      where: { organizationId: unscheduledOrganizationId }, orderBy: { effectiveFrom: 'asc' }
    });
    expect(versions).toHaveLength(4);
    expect(versions.filter((version) => version.effectiveTo === null)).toHaveLength(1);
    for (let index = 0; index < versions.length - 1; index += 1) {
      expect(versions[index].effectiveTo?.getTime()).toBe(versions[index + 1].effectiveFrom.getTime());
    }
    const organization = await prisma.organization.findUniqueOrThrow({ where: { id: unscheduledOrganizationId } });
    expect(versions.at(-1)?.timezone).toBe(organization.timezone);
  });

  it('leaves the mirror and version history unchanged when schedules block a timezone change', async () => {
    selectOrganization(scheduledOrganizationSlug);
    const beforeOrganization = await prisma.organization.findUniqueOrThrow({ where: { id: scheduledOrganizationId } });
    const beforeVersions = await prisma.organizationTimezoneVersion.findMany({
      where: { organizationId: scheduledOrganizationId }, orderBy: { effectiveFrom: 'asc' }
    });
    await request(app.getHttpServer()).patch('/api/v1/organization/timezone').send({ timezone: 'America/New_York' }).expect(400);
    const afterOrganization = await prisma.organization.findUniqueOrThrow({ where: { id: scheduledOrganizationId } });
    const afterVersions = await prisma.organizationTimezoneVersion.findMany({
      where: { organizationId: scheduledOrganizationId }, orderBy: { effectiveFrom: 'asc' }
    });
    expect(afterOrganization.timezone).toBe(beforeOrganization.timezone);
    expect(afterVersions).toEqual(beforeVersions);
    expect(afterVersions).toHaveLength(1);
    expect(afterVersions[0].effectiveTo).toBeNull();
  });
});
