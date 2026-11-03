import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../src/prisma/prisma.service';
import { AppModule } from '../src/app.module';
import { OccurrenceResolverService } from '../src/class-groups/occurrence-resolver.service';

describe('Unified occurrence resolver (isolated PostgreSQL integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let resolver: OccurrenceResolverService;
  let organizationId: string;
  let originalSlug: string | undefined;
  const instructorIds: string[] = [];
  const classGroupIds: string[] = [];
  const timezone = 'America/Los_Angeles';

  const asDate = (date: string) => new Date(`${date}T00:00:00.000Z`);
  const makeSchedule = async (options: {
    groupId: string; name: string; dayOfWeek: number; weekdayMask: number; anchor: string; effectiveFrom: string;
    startTime?: string; endTime?: string; ambiguousTimeResolution?: 'EARLIER' | 'LATER'; assign?: boolean;
  }) => {
    const instructorId = instructorIds[0];
    const group = await prisma.classGroup.create({ data: {
      organizationId, instructorId, name: options.name, id: options.groupId
    } });
    classGroupIds.push(group.id);
    if (options.assign !== false) await prisma.classGroupInstructorAssignment.create({ data: {
      organizationId, classGroupId: group.id, instructorId, effectiveFrom: asDate('2020-01-01'), provenance: 'PROVIDER_CREATED'
    } });
    const schedule = await prisma.recurringSchedule.create({ data: {
      organizationId, classGroupId: group.id, dayOfWeek: options.dayOfWeek,
      startTime: options.startTime ?? '10:00', endTime: options.endTime ?? '11:00'
    } });
    await prisma.recurringScheduleVersion.create({ data: {
      scheduleId: schedule.id, organizationId, classGroupId: group.id, timezoneVersionId: timezoneVersionIds[0],
      effectiveFrom: asDate(options.effectiveFrom), anchorLocalDate: asDate(options.anchor),
      anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED', frequency: 'WEEKLY', interval: 1,
      pattern: 'WEEKLY_DAYS', weekdayMask: options.weekdayMask, dayOfMonth: null, ordinal: null, weekday: null,
      startTime: options.startTime ?? '10:00', endTime: options.endTime ?? '11:00',
      ambiguousTimeResolution: options.ambiguousTimeResolution ?? 'EARLIER'
    } });
    return { group, schedule };
  };
  let timezoneVersionIds: string[] = [];

  beforeAll(async () => {
    originalSlug = process.env.DEMO_ORGANIZATION_SLUG;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    resolver = app.get(OccurrenceResolverService);

    const identity = await prisma.$queryRaw<Array<{ database: string; version: string }>>`
      SELECT current_database() AS database, version() AS version
    `;
    if (identity[0]?.database !== 'activityos_phase221_test_20261103' || !identity[0]?.version.includes('PostgreSQL 17')) {
      throw new Error('Occurrence resolver integration tests require the isolated PostgreSQL 17 test database; no fixtures were created.');
    }

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const organization = await prisma.organization.create({ data: {
      name: 'Occurrence Resolver Test', slug: `occurrence-resolver-${suffix}`, timezone
    } });
    organizationId = organization.id;
    process.env.DEMO_ORGANIZATION_SLUG = organization.slug;

    const instructor = await prisma.instructor.create({ data: { organizationId, firstName: 'Resolver', lastName: 'Instructor' } });
    instructorIds.push(instructor.id);
    const timezoneVersions = await Promise.all([
      prisma.organizationTimezoneVersion.create({ data: {
        organizationId, timezone, effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
        effectiveTo: new Date('2026-03-09T00:00:00.000Z'), provenance: 'INITIAL_SNAPSHOT'
      } }),
      prisma.organizationTimezoneVersion.create({ data: {
        organizationId, timezone, effectiveFrom: new Date('2026-03-09T00:00:00.000Z'),
        effectiveTo: new Date('2026-11-02T15:00:00.000Z'), provenance: 'PROVIDER_CONFIRMED'
      } }),
      prisma.organizationTimezoneVersion.create({ data: {
        organizationId, timezone: 'America/New_York', effectiveFrom: new Date('2026-11-02T15:00:00.000Z'),
        effectiveTo: new Date('2026-11-09T16:00:00.000Z'), provenance: 'PROVIDER_CONFIRMED'
      } }),
      prisma.organizationTimezoneVersion.create({ data: {
        organizationId, timezone: 'America/Los_Angeles', effectiveFrom: new Date('2026-11-09T16:00:00.000Z'),
        effectiveTo: new Date('2026-11-30T16:00:00.000Z'), provenance: 'PROVIDER_CONFIRMED'
      } }),
      prisma.organizationTimezoneVersion.create({ data: {
        organizationId, timezone: 'America/New_York', effectiveFrom: new Date('2026-11-30T16:00:00.000Z'),
        effectiveTo: new Date('2026-12-01T00:00:00.000Z'), provenance: 'PROVIDER_CONFIRMED'
      } }),
      prisma.organizationTimezoneVersion.create({ data: {
        organizationId, timezone: 'Not/A_Zone', effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
        provenance: 'PROVIDER_CONFIRMED'
      } })
    ]);
    timezoneVersionIds = timezoneVersions.map((version) => version.id);

    const main = await makeSchedule({ groupId: 'a1600000-0000-4000-8000-000000000001', name: 'Timezone and pause group', dayOfWeek: 1, weekdayMask: 1, anchor: '2026-11-02', effectiveFrom: '2026-11-02' });
    await prisma.recurringSchedulePause.create({ data: {
      organizationId, classGroupId: main.group.id, scheduleId: main.schedule.id,
      startsOn: asDate('2026-11-16'), endsBefore: asDate('2026-11-23')
    } });

    await makeSchedule({ groupId: 'a1600000-0000-4000-8000-000000000002', name: 'Unassigned mirror group', dayOfWeek: 1, weekdayMask: 1, anchor: '2026-11-02', effectiveFrom: '2026-11-02', assign: false });

    const overlapGroupId = 'a1600000-0000-4000-8000-000000000003';
    const overlapGroup = await prisma.classGroup.create({ data: {
      id: overlapGroupId, organizationId, instructorId: instructor.id, name: 'Overlap group'
    } });
    classGroupIds.push(overlapGroup.id);
    await prisma.classGroupInstructorAssignment.create({ data: {
      organizationId, classGroupId: overlapGroup.id, instructorId: instructor.id,
      effectiveFrom: asDate('2020-01-01'), provenance: 'PROVIDER_CREATED'
    } });
    for (const [index, startTime, endTime] of [[1, '10:00', '11:00'], [2, '10:30', '11:30']] as const) {
      const schedule = await prisma.recurringSchedule.create({ data: {
        organizationId, classGroupId: overlapGroup.id, dayOfWeek: 1, startTime, endTime
      } });
      await prisma.recurringScheduleVersion.create({ data: {
        scheduleId: schedule.id, organizationId, classGroupId: overlapGroup.id, timezoneVersionId: timezoneVersions[0].id,
        effectiveFrom: asDate('2026-11-02'), anchorLocalDate: asDate('2026-11-02'),
        anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED', frequency: 'WEEKLY', interval: 1,
        pattern: 'WEEKLY_DAYS', weekdayMask: 1, startTime, endTime, ambiguousTimeResolution: 'EARLIER'
      } });
      void index;
    }

    await makeSchedule({ groupId: 'a1600000-0000-4000-8000-000000000004', name: 'Fall-back group', dayOfWeek: 7, weekdayMask: 64, anchor: '2026-10-26', effectiveFrom: '2026-10-26', startTime: '01:30', endTime: '02:30', ambiguousTimeResolution: 'LATER' });
    await makeSchedule({ groupId: 'a1600000-0000-4000-8000-000000000005', name: 'Spring-gap group', dayOfWeek: 7, weekdayMask: 64, anchor: '2026-03-02', effectiveFrom: '2026-03-02', startTime: '02:30', endTime: '03:30' });
  });

  afterAll(async () => {
    if (prisma && organizationId) {
      await prisma.$transaction(async (tx) => {
        await tx.recurringSchedulePause.deleteMany({ where: { organizationId } });
        await tx.classGroupInstructorAssignment.deleteMany({ where: { organizationId } });
        await tx.recurringScheduleVersion.deleteMany({ where: { organizationId } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId } });
        await tx.classGroup.deleteMany({ where: { organizationId } });
        await tx.instructor.deleteMany({ where: { organizationId } });
        await tx.organizationTimezoneVersion.deleteMany({ where: { organizationId } });
        await tx.organization.deleteMany({ where: { id: organizationId } });
      });
    }
    if (originalSlug === undefined) delete process.env.DEMO_ORGANIZATION_SLUG;
    else process.env.DEMO_ORGANIZATION_SLUG = originalSlug;
    await app?.close();
  });

  it('selects the uniquely effective timezone version, reports a boundary ambiguity, applies pauses, and performs no writes', async () => {
    const groupId = 'a1600000-0000-4000-8000-000000000001';
    const before = await protectedCounts();
    const result = await resolver.resolveOccurrences(groupId, '2026-11-02', '2026-11-30');
    const after = await protectedCounts();

    expect(after).toEqual(before);
    expect(result.resolvedOccurrences.map((item) => [item.localDate, item.timezone])).toEqual([
      ['2026-11-02', 'America/New_York'], ['2026-11-23', 'America/Los_Angeles']
    ]);
    expect(result.resolvedOccurrences[0]).toMatchObject({
      timezoneVersionId: timezoneVersionIds[2], startsAt: '2026-11-02T15:00:00.000Z',
      instructorId: instructorIds[0], instructorAssignmentProvenance: 'PROVIDER_CREATED', frequency: 'WEEKLY'
    });
    expect(result.unresolvedOccurrences).toEqual(expect.arrayContaining([
      expect.objectContaining({ localDate: '2026-11-09', reasonCodes: expect.arrayContaining(['AMBIGUOUS_TIMEZONE_VERSION']) }),
      expect.objectContaining({ localDate: '2026-11-30', reasonCodes: expect.arrayContaining(['NO_EFFECTIVE_TIMEZONE_VERSION']) })
    ]));
    expect(result.pauseSuppressedOccurrences).toMatchObject([{
      localDate: '2026-11-16', reasonCode: 'PAUSED', pauseStartsOn: '2026-11-16', pauseEndsBefore: '2026-11-23',
      timezone: 'America/Los_Angeles', timezoneVersionId: timezoneVersionIds[3]
    }]);
    expect(result.diagnostics.map((item) => item.reasonCode)).toEqual(expect.arrayContaining([
      'AMBIGUOUS_TIMEZONE_VERSION', 'PAUSED'
    ]));
  });

  it('does not fall back to ClassGroup.instructorId and preserves DST resolution and gap diagnostics', async () => {
    const unassigned = await resolver.resolveOccurrences('a1600000-0000-4000-8000-000000000002', '2026-11-02', '2026-11-02');
    expect(unassigned.resolvedOccurrences).toHaveLength(0);
    expect(unassigned.unresolvedOccurrences[0]).toMatchObject({
      reasonCodes: expect.arrayContaining(['NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT'])
    });
    expect(unassigned.unresolvedOccurrences[0]).not.toHaveProperty('instructorId');

    const fall = await resolver.resolveOccurrences('a1600000-0000-4000-8000-000000000004', '2026-11-01', '2026-11-01');
    expect(fall.resolvedOccurrences[0]).toMatchObject({
      localDate: '2026-11-01', timezone: 'America/Los_Angeles', ambiguous: true,
      ambiguousTimeResolution: 'LATER', startsAt: '2026-11-01T09:30:00.000Z'
    });

    const spring = await resolver.resolveOccurrences('a1600000-0000-4000-8000-000000000005', '2026-03-08', '2026-03-08');
    expect(spring.unresolvedOccurrences[0]).toMatchObject({
      localDate: '2026-03-08', reasonCodes: expect.arrayContaining(['DST_GAP'])
    });

    const invalidTimezone = await resolver.resolveOccurrences('a1600000-0000-4000-8000-000000000002', '2026-12-07', '2026-12-07');
    expect(invalidTimezone.unresolvedOccurrences[0]).toMatchObject({
      reasonCodes: expect.arrayContaining(['INVALID_TIMEZONE_IDENTIFIER'])
    });
  });

  it('rejects overlapping actual intervals across schedules without selecting one', async () => {
    const result = await resolver.resolveOccurrences('a1600000-0000-4000-8000-000000000003', '2026-11-02', '2026-11-02');
    expect(result.resolvedOccurrences).toHaveLength(0);
    expect(result.unresolvedOccurrences).toHaveLength(2);
    expect(result.unresolvedOccurrences.every((item) => item.reasonCodes.includes('OVERLAPPING_OCCURRENCES'))).toBe(true);
    expect(result.diagnostics.filter((item) => item.reasonCode === 'OVERLAPPING_OCCURRENCES')).toHaveLength(2);
  });

  it('resolves multiple organization-owned groups in deterministic order from one batch call', async () => {
    const results = await resolver.resolveOccurrencesBatch([
      'a1600000-0000-4000-8000-000000000003',
      'a1600000-0000-4000-8000-000000000001',
      'a1600000-0000-4000-8000-000000000002'
    ], '2026-11-02', '2026-11-02');
    expect(results).toHaveLength(3);
    expect(results.map((item) => item.classGroupId)).toEqual([
      'a1600000-0000-4000-8000-000000000001',
      'a1600000-0000-4000-8000-000000000002',
      'a1600000-0000-4000-8000-000000000003'
    ]);
  });

  async function protectedCounts() {
    const where = { organizationId };
    const [sessions, history, enrollments, schedules, versions, pauses, assignments, timezones, groups, instructors] = await Promise.all([
      prisma.classSession.count({ where }), prisma.classSessionHistory.count({ where }), prisma.enrollment.count({ where }),
      prisma.recurringSchedule.count({ where }), prisma.recurringScheduleVersion.count({ where }),
      prisma.recurringSchedulePause.count({ where }), prisma.classGroupInstructorAssignment.count({ where }),
      prisma.organizationTimezoneVersion.count({ where }), prisma.classGroup.count({ where }), prisma.instructor.count({ where })
    ]);
    return { sessions, history, enrollments, schedules, versions, pauses, assignments, timezones, groups, instructors };
  }
});
