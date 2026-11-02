import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';

describe('Class session database foundation (PostgreSQL integration)', () => {
  const prisma = new PrismaClient();
  let organizationId: string;
  let instructorId: string;
  let classGroupId: string;
  let secondClassGroupId: string;
  let recurringScheduleId: string;
  let foreignOrganizationId: string;
  let foreignInstructorId: string;
  let foreignClassGroupId: string;
  let foreignScheduleId: string;
  let sessionDateOffset = 0;

  beforeAll(async () => {
    const suffix = Date.now();
    const organization = await prisma.organization.create({
      data: { name: 'Temporary Class Session Schema Test Org', slug: `integration-class-session-schema-${suffix}` }
    });
    organizationId = organization.id;
    const instructor = await prisma.instructor.create({
      data: { organizationId, firstName: 'Test', lastName: 'Instructor' }
    });
    instructorId = instructor.id;
    const groups = await Promise.all([
      prisma.classGroup.create({ data: { organizationId, instructorId, name: 'Session Schema Group One' } }),
      prisma.classGroup.create({ data: { organizationId, instructorId, name: 'Session Schema Group Two' } })
    ]);
    classGroupId = groups[0].id;
    secondClassGroupId = groups[1].id;
    const schedule = await prisma.recurringSchedule.create({
      data: { organizationId, classGroupId, dayOfWeek: 3, startTime: '17:00', endTime: '18:00' }
    });
    recurringScheduleId = schedule.id;

    const foreignOrganization = await prisma.organization.create({
      data: { name: 'Temporary Foreign Class Session Test Org', slug: `integration-class-session-foreign-${suffix}` }
    });
    foreignOrganizationId = foreignOrganization.id;
    const foreignInstructor = await prisma.instructor.create({
      data: { organizationId: foreignOrganizationId, firstName: 'Foreign', lastName: 'Instructor' }
    });
    foreignInstructorId = foreignInstructor.id;
    const foreignGroup = await prisma.classGroup.create({
      data: { organizationId: foreignOrganizationId, instructorId: foreignInstructorId, name: 'Foreign Session Group' }
    });
    foreignClassGroupId = foreignGroup.id;
    const foreignSchedule = await prisma.recurringSchedule.create({
      data: { organizationId: foreignOrganizationId, classGroupId: foreignClassGroupId, dayOfWeek: 3, startTime: '17:00', endTime: '18:00' }
    });
    foreignScheduleId = foreignSchedule.id;
  });

  afterAll(async () => {
    const organizationIds = [organizationId, foreignOrganizationId].filter(Boolean);
    if (organizationIds.length) {
      await prisma.$transaction(async (tx) => {
        await tx.classSessionHistory.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds }, rescheduledFromSessionId: { not: null } } });
        await tx.classSession.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.recurringSchedule.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.classGroup.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.instructor.deleteMany({ where: { organizationId: { in: organizationIds } } });
        await tx.organization.deleteMany({ where: { id: { in: organizationIds } } });
      });
    }
    await prisma.$disconnect();
  });

  function sessionData(overrides: Partial<Prisma.ClassSessionUncheckedCreateInput> = {}): Prisma.ClassSessionUncheckedCreateInput {
    const day = 7 + sessionDateOffset++;
    return {
      organizationId,
      classGroupId,
      instructorId,
      recurringScheduleId,
      sessionDate: new Date(Date.UTC(2032, 3, day)),
      startTime: '17:00',
      endTime: '18:00',
      timeZone: 'America/Los_Angeles',
      startsAt: new Date(Date.UTC(2032, 3, day + 1)),
      endsAt: new Date(Date.UTC(2032, 3, day + 1, 1)),
      ...overrides
    };
  }

  async function expectConstraint(operation: Promise<unknown>, constraintName: string) {
    await expect(operation).rejects.toThrow(constraintName);
  }

  it('persists organization-scoped group, instructor, schedule, and history relations', async () => {
    const session = await prisma.classSession.create({ data: sessionData(), include: { classGroup: true, instructor: true, recurringSchedule: true } });
    expect(session).toMatchObject({ organizationId, classGroupId, instructorId, recurringScheduleId, status: 'SCHEDULED' });
    expect(session.classGroup.organizationId).toBe(organizationId);
    expect(session.instructor.organizationId).toBe(organizationId);
    expect(session.recurringSchedule?.id).toBe(recurringScheduleId);

    const history = await prisma.classSessionHistory.create({
      data: { organizationId, classSessionId: session.id, changeType: 'CREATED', newValues: { status: 'SCHEDULED' } }
    });
    expect((await prisma.classSessionHistory.findUniqueOrThrow({ where: { id: history.id }, include: { classSession: true } })).classSession.id).toBe(session.id);
  });

  it('allows multiple one-time sessions with null schedule IDs and rejects duplicate generated occurrences', async () => {
    const oneTime = sessionData({ recurringScheduleId: null, sessionDate: new Date('2032-04-08T00:00:00.000Z') });
    const first = await prisma.classSession.create({ data: oneTime });
    const second = await prisma.classSession.create({ data: oneTime });
    expect(first.recurringScheduleId).toBeNull();
    expect(second.recurringScheduleId).toBeNull();

    const generated = sessionData();
    await prisma.classSession.create({ data: generated });
    await expect(prisma.classSession.create({ data: generated })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('enforces local and UTC time ordering in PostgreSQL', async () => {
    await expectConstraint(prisma.classSession.create({ data: sessionData({ endTime: '16:59' }) }), 'class_sessions_local_time_order_check');
    await expectConstraint(prisma.classSession.create({ data: sessionData({ endTime: '18:00', endsAt: new Date('2032-04-08T00:00:00.000Z') }) }), 'class_sessions_utc_time_order_check');
    await expectConstraint(prisma.classSession.create({ data: sessionData({ startTime: '25:00' }) }), 'class_sessions_local_start_time_format_check');
  });

  it('rejects cross-organization and cross-group session relations', async () => {
    await expectConstraint(prisma.classSession.create({ data: sessionData({ classGroupId: foreignClassGroupId }) }), 'class_sessions_class_group_id_organization_id_fkey');
    await expectConstraint(prisma.classSession.create({ data: sessionData({ instructorId: foreignInstructorId }) }), 'class_sessions_instructor_id_organization_id_fkey');
    await expectConstraint(prisma.classSession.create({ data: sessionData({ classGroupId: secondClassGroupId }) }), 'class_sessions_recurring_schedule_id_organization_id_class_');
    await expectConstraint(prisma.classSession.create({ data: sessionData({ recurringScheduleId: foreignScheduleId }) }), 'class_sessions_recurring_schedule_id_organization_id_class_');
  });

  it('keeps replacement sessions in the same organization and group and prevents self-links or multiple replacements', async () => {
    const original = await prisma.classSession.create({ data: sessionData({ recurringScheduleId: null, status: 'CANCELLED' }) });
    const replacement = await prisma.classSession.create({
      data: sessionData({ recurringScheduleId: null, sessionDate: new Date('2032-04-09T00:00:00.000Z'), rescheduledFromSessionId: original.id })
    });
    expect((await prisma.classSession.findUniqueOrThrow({ where: { id: replacement.id }, include: { rescheduledFrom: true } })).rescheduledFrom?.id).toBe(original.id);

    await expectConstraint(prisma.classSession.create({
      data: sessionData({ id: randomUUID(), recurringScheduleId: null, rescheduledFromSessionId: randomUUID() })
    }), 'class_sessions_rescheduled_from_session_id_organization_id_');
    await expect(prisma.classSession.create({
      data: sessionData({ id: randomUUID(), recurringScheduleId: null, rescheduledFromSessionId: original.id })
    })).rejects.toMatchObject({ code: 'P2002' });
    const selfId = randomUUID();
    await expectConstraint(prisma.classSession.create({
      data: sessionData({ id: selfId, recurringScheduleId: null, rescheduledFromSessionId: selfId })
    }), 'class_sessions_not_own_reschedule_check');

    const foreignOriginal = await prisma.classSession.create({
      data: sessionData({ organizationId: foreignOrganizationId, classGroupId: foreignClassGroupId, instructorId: foreignInstructorId, recurringScheduleId: null })
    });
    await expectConstraint(prisma.classSession.create({
      data: sessionData({ id: randomUUID(), recurringScheduleId: null, rescheduledFromSessionId: foreignOriginal.id })
    }), 'class_sessions_rescheduled_from_session_id_organization_id_');
  });

  it('retains archived source schedules and prevents hard deletion while referenced', async () => {
    const session = await prisma.classSession.create({ data: sessionData() });
    const archivedAt = new Date();
    const archived = await prisma.recurringSchedule.update({ where: { id: recurringScheduleId }, data: { archivedAt } });
    expect(archived.archivedAt?.getTime()).toBe(archivedAt.getTime());
    await expect(prisma.recurringSchedule.delete({ where: { id: recurringScheduleId } })).rejects.toThrow();
    expect((await prisma.classSession.findUniqueOrThrow({ where: { id: session.id }, include: { recurringSchedule: true } })).recurringSchedule?.id).toBe(recurringScheduleId);
  });

  it('enforces organization-scoped session history and cancellation metadata', async () => {
    const session = await prisma.classSession.create({ data: sessionData() });
    await expectConstraint(prisma.classSessionHistory.create({
      data: { organizationId: foreignOrganizationId, classSessionId: session.id, changeType: 'UPDATED' }
    }), 'class_session_history_class_session_id_organization_id_fkey');
    await expectConstraint(prisma.classSession.create({ data: sessionData({ cancellationReason: 'Reason without cancellation' }) }), 'class_sessions_cancellation_metadata_check');
    const cancelled = await prisma.classSession.create({ data: sessionData({ recurringScheduleId: null, status: 'CANCELLED', cancellationReason: 'Instructor unavailable' }) });
    expect(cancelled.status).toBe('CANCELLED');
  });
});
