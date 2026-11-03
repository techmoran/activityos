import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RecurringScheduleVersionsService } from './recurring-schedule-versions.service';

describe('RecurringScheduleVersionsService', () => {
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const groupId = '22222222-2222-4222-8222-222222222222';
  const scheduleId = '33333333-3333-4333-8333-333333333333';
  const timezoneVersionId = '44444444-4444-4444-8444-444444444444';
  const oldVersionId = '55555555-5555-4555-8555-555555555555';
  const baselineDate = new Date('2026-11-02T00:00:00.000Z');
  const transitionDate = '2099-04-01';

  function setup(overrides: { open?: boolean; anchor?: Date; createError?: Error } = {}) {
    const oldVersion = {
      id: oldVersionId,
      scheduleId,
      organizationId,
      classGroupId: groupId,
      timezoneVersionId,
      effectiveFrom: baselineDate,
      effectiveTo: overrides.open === false ? new Date('2099-03-01T00:00:00.000Z') : null,
      anchorLocalDate: overrides.anchor ?? baselineDate,
      anchorProvenance: 'MIGRATION_INFERRED',
      provenance: 'MIGRATION_BASELINE',
      frequency: 'WEEKLY',
      interval: 1,
      pattern: 'WEEKLY_DAYS',
      weekdayMask: 2,
      dayOfMonth: null,
      ordinal: null,
      weekday: null,
      startTime: '17:00',
      endTime: '18:00',
      ambiguousTimeResolution: 'EARLIER',
      createdAt: baselineDate
    };
    const tx = {
      $queryRaw: jest.fn()
        .mockResolvedValueOnce([{ id: organizationId }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: scheduleId }]),
      classGroup: { findFirst: jest.fn().mockResolvedValue({ id: groupId, organization: { timezone: 'America/Los_Angeles' } }) },
      organizationTimezoneVersion: { findMany: jest.fn().mockResolvedValue([{ id: timezoneVersionId, timezone: 'America/Los_Angeles' }]) },
      recurringScheduleVersion: {
        findMany: jest.fn().mockResolvedValue([oldVersion]),
        update: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockImplementation(({ data }) => {
          if (overrides.createError) return Promise.reject(overrides.createError);
          return Promise.resolve({ id: '66666666-6666-4666-8666-666666666666', createdAt: baselineDate, ...data });
        })
      }
    };
    const prisma = { $transaction: jest.fn().mockImplementation((callback) => callback(tx)) };
    const demoOrganization = { getId: jest.fn().mockResolvedValue(organizationId) };
    return { service: new RecurringScheduleVersionsService(prisma as never, demoOrganization as never), prisma, tx };
  }

  const dto = {
    effectiveFrom: transitionDate,
    effectiveTo: '2099-05-01',
    anchorLocalDate: '2026-11-02',
    confirmAnchor: true as const,
    weekdays: [2, 4],
    startTime: '17:30',
    endTime: '18:30'
  };

  it('closes the prior range and inserts an immutable provider-confirmed weekly version', async () => {
    const { service, tx } = setup();
    const result = await service.create(groupId, scheduleId, dto);
    expect(tx.recurringScheduleVersion.update).toHaveBeenCalledWith({ where: { id: oldVersionId }, data: { effectiveTo: new Date(`${transitionDate}T00:00:00.000Z`) } });
    expect(tx.recurringScheduleVersion.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        scheduleId, organizationId, classGroupId: groupId, timezoneVersionId,
        effectiveFrom: new Date(`${transitionDate}T00:00:00.000Z`),
        effectiveTo: new Date('2099-05-01T00:00:00.000Z'),
        anchorLocalDate: baselineDate,
        anchorProvenance: 'PROVIDER_CONFIRMED', provenance: 'PROVIDER_CREATED',
        frequency: 'WEEKLY', interval: 1, pattern: 'WEEKLY_DAYS', weekdayMask: 10,
        startTime: '17:30', endTime: '18:30'
      })
    }));
    expect(result.data.version).toMatchObject({ effectiveFrom: transitionDate, effectiveTo: '2099-05-01', weekdays: [2, 4] });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it('inherits the prior recurrence anchor and stores the requested interval', async () => {
    const { service, tx } = setup();
    const { anchorLocalDate: _anchor, ...withoutAnchor } = dto;
    await service.create(groupId, scheduleId, { ...withoutAnchor, intervalWeeks: 2 });
    expect(tx.recurringScheduleVersion.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ anchorLocalDate: baselineDate, interval: 2 })
    }));
  });

  it('requires explicit anchor reset intent when the anchor changes', async () => {
    const { service, tx } = setup();
    await expect(service.create(groupId, scheduleId, { ...dto, anchorLocalDate: '2027-01-01' }))
      .rejects.toMatchObject({ status: 400, response: expect.objectContaining({ fields: { anchorLocalDate: expect.stringContaining('resetAnchor') } }) });
    expect(tx.recurringScheduleVersion.update).not.toHaveBeenCalled();
    expect(tx.recurringScheduleVersion.create).not.toHaveBeenCalled();
  });

  it('accepts an explicitly confirmed anchor reset', async () => {
    const { service, tx } = setup();
    await service.create(groupId, scheduleId, { ...dto, anchorLocalDate: '2027-01-01', resetAnchor: true });
    expect(tx.recurringScheduleVersion.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ anchorLocalDate: new Date('2027-01-01T00:00:00.000Z'), anchorProvenance: 'PROVIDER_CONFIRMED' })
    }));
  });

  it('rejects invalid effective ranges and backdated versions', async () => {
    const invalidRange = setup();
    await expect(invalidRange.service.create(groupId, scheduleId, { ...dto, effectiveTo: transitionDate }))
      .rejects.toMatchObject({ status: 400, response: expect.objectContaining({ fields: { effectiveTo: expect.any(String) } }) });
    const past = setup();
    await expect(past.service.create(groupId, scheduleId, { ...dto, effectiveFrom: '2000-01-01' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns not found for an out-of-organization schedule', async () => {
    // The organization-scoped FOR UPDATE lookup is the schedule ownership gate.
    const isolated = setup();
    isolated.tx.$queryRaw.mockReset()
      .mockResolvedValueOnce([{ id: organizationId }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    await expect(isolated.service.create(groupId, scheduleId, dto)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('propagates insert failure so PostgreSQL rolls back the preceding close operation', async () => {
    const { service, tx } = setup({ createError: new Error('forced FK failure') });
    await expect(service.create(groupId, scheduleId, dto)).rejects.toThrow('forced FK failure');
    expect(tx.recurringScheduleVersion.update).toHaveBeenCalled();
    expect(tx.recurringScheduleVersion.create).toHaveBeenCalled();
  });
});
