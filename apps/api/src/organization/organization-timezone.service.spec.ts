import { BadRequestException, ConflictException } from '@nestjs/common';
import { OrganizationTimezoneService } from './organization-timezone.service';

describe('OrganizationTimezoneService', () => {
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const versionId = '22222222-2222-4222-8222-222222222222';
  const previousInstant = new Date('2026-01-01T00:00:00.000Z');
  const transitionInstant = new Date('2026-03-01T12:30:00.123Z');

  function setup(overrides: { timezone?: string; history?: Array<Record<string, unknown>>; schedules?: number } = {}) {
    const organization = { id: organizationId, name: 'Demo', timezone: overrides.timezone ?? 'America/Los_Angeles' };
    const currentHistory = overrides.history ?? [{
      id: versionId, organizationId, timezone: organization.timezone,
      effectiveFrom: previousInstant, effectiveTo: null, provenance: 'MIGRATION_BASELINE'
    }];
    const tx = {
      $queryRaw: jest.fn()
        .mockResolvedValueOnce([{ id: organizationId }])
        .mockResolvedValue([{ instant: transitionInstant }]),
      organization: {
        findUnique: jest.fn().mockResolvedValue(organization),
        update: jest.fn().mockResolvedValue({ ...organization, timezone: 'America/New_York' })
      },
      organizationTimezoneVersion: {
        findMany: jest.fn().mockResolvedValue(currentHistory),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: '33333333-3333-4333-8333-333333333333', ...data, effectiveTo: null })),
        update: jest.fn().mockResolvedValue({})
      },
      recurringSchedule: { count: jest.fn().mockResolvedValue(overrides.schedules ?? 0) }
    };
    const prisma = { $transaction: jest.fn().mockImplementation((callback) => callback(tx)) };
    const demoOrganization = { getId: jest.fn().mockResolvedValue(organizationId) };
    return { service: new OrganizationTimezoneService(prisma as never, demoOrganization as never), prisma, tx, organization };
  }

  it('creates an initial technical snapshot without treating it as a provider change', async () => {
    const { service, tx } = setup({ history: [] });
    await expect(service.update('America/Los_Angeles')).resolves.toMatchObject({ timezone: 'America/Los_Angeles' });
    expect(tx.organizationTimezoneVersion.create).toHaveBeenCalledWith({ data: {
      organizationId, timezone: 'America/Los_Angeles', effectiveFrom: transitionInstant, provenance: 'INITIAL_SNAPSHOT'
    } });
    expect(tx.organization.update).not.toHaveBeenCalled();
  });

  it('closes the old version and creates the provider version at the same database instant', async () => {
    const { service, tx } = setup();
    await service.update('America/New_York');
    expect(tx.organizationTimezoneVersion.update).toHaveBeenCalledWith({
      where: { id: versionId }, data: { effectiveTo: transitionInstant }
    });
    expect(tx.organizationTimezoneVersion.create).toHaveBeenCalledWith({ data: {
      organizationId, timezone: 'America/New_York', effectiveFrom: transitionInstant, provenance: 'PROVIDER_CONFIRMED'
    } });
    expect(tx.organization.update).toHaveBeenCalledWith({
      where: { id: organizationId }, data: { timezone: 'America/New_York' },
      select: { id: true, name: true, timezone: true }
    });
  });

  it('rejects timezone changes while schedules exist without writing timezone history', async () => {
    const { service, tx } = setup({ schedules: 2 });
    await expect(service.update('America/New_York')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.organizationTimezoneVersion.update).not.toHaveBeenCalled();
    expect(tx.organizationTimezoneVersion.create).not.toHaveBeenCalled();
    expect(tx.organization.update).not.toHaveBeenCalled();
  });

  it('rejects an invalid timezone and an inconsistent compatibility mirror', async () => {
    const invalid = setup();
    await expect(invalid.service.update('Not/A_Timezone')).rejects.toBeInstanceOf(BadRequestException);
    expect(invalid.prisma.$transaction).not.toHaveBeenCalled();

    const inconsistent = setup({ history: [{
      id: versionId, organizationId, timezone: 'America/Chicago',
      effectiveFrom: previousInstant, effectiveTo: null, provenance: 'MIGRATION_BASELINE'
    }] });
    await expect(inconsistent.service.update('America/New_York')).rejects.toBeInstanceOf(ConflictException);
    expect(inconsistent.tx.organization.update).not.toHaveBeenCalled();
  });

  it('keeps the transaction failure visible so Prisma rolls back both writes', async () => {
    const { service, tx } = setup();
    tx.organization.update.mockRejectedValue(new Error('forced compatibility mirror failure'));
    await expect(service.update('America/New_York')).rejects.toThrow('forced compatibility mirror failure');
    expect(tx.organizationTimezoneVersion.update).toHaveBeenCalled();
    expect(tx.organizationTimezoneVersion.create).toHaveBeenCalled();
  });
});
