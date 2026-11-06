import { BadRequestException } from '@nestjs/common';
import { ClassGroupsService } from './class-groups.service';

describe('ClassGroupsService', () => {
  const prisma = {
    classGroup: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    instructor: { findFirst: jest.fn() },
    organization: { findUnique: jest.fn().mockResolvedValue({ timezone: 'America/Los_Angeles' }) },
    organizationTimezoneVersion: { findMany: jest.fn().mockResolvedValue([{ id: 'tz-version', timezone: 'America/Los_Angeles', effectiveTo: null }]) },
    enrollment: { count: jest.fn() },
    recurringSchedule: { findMany: jest.fn(), findFirst: jest.fn(), findFirstOrThrow: jest.fn(), create: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn()
  };
  const organization = { getId: jest.fn().mockResolvedValue('org-1') };
  const service = new ClassGroupsService(prisma as never, organization as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((callback: (tx: typeof prisma) => unknown) => callback(prisma));
    prisma.$queryRaw.mockResolvedValue([{ id: 'group-1' }]);
    prisma.classGroup.count.mockResolvedValue(0);
  });

  it('lists groups within the organization and calculates capacity from active enrollments', async () => {
    prisma.classGroup.findMany.mockResolvedValue([{ id: 'group-1', capacity: 5, _count: { enrollments: 3 } }]);
    const result = await service.list({ status: 'ALL' });
    expect(prisma.classGroup.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1' }) }));
    expect(result.data[0]).toEqual(expect.objectContaining({ activeEnrollmentCount: 3, remainingCapacity: 2, isFull: false }));
    expect(result.pagination).toEqual({ page: 1, pageSize: 25, totalRecords: 0, totalPages: 0 });
  });

  it('paginates class groups after applying search, status and instructor filters', async () => {
    prisma.classGroup.findMany.mockResolvedValue([]);
    prisma.classGroup.count.mockResolvedValue(51);
    const result = await service.list({ page: 2, pageSize: 50, search: 'Ballet', status: 'ACTIVE', instructorId: '00000000-0000-4000-8000-000000000001', sortBy: 'name', sortOrder: 'desc' });
    const query = prisma.classGroup.findMany.mock.calls[0][0];
    expect(query).toEqual(expect.objectContaining({ skip: 50, take: 50, orderBy: [{ name: 'desc' }, { id: 'asc' }] }));
    expect(query.where).toEqual(expect.objectContaining({ organizationId: 'org-1', status: 'ACTIVE', instructorId: '00000000-0000-4000-8000-000000000001', AND: expect.any(Array) }));
    expect(result.pagination).toEqual({ page: 2, pageSize: 50, totalRecords: 51, totalPages: 2 });
  });

  it('uses a read-only bounded lookup without compatibility mirror synchronization', async () => {
    prisma.classGroup.findMany.mockResolvedValue([]);
    prisma.classGroup.count.mockResolvedValue(0);
    await service.lookup({ page: 2, pageSize: 10, search: 'Ballet', status: 'ALL' });
    expect(prisma.classGroup.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10 }));
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  });

  it('rejects capacity below the current active enrollment count', async () => {
    prisma.$queryRaw.mockResolvedValue([{ id: 'group-1' }]);
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'instructor-1' });
    prisma.enrollment.count.mockResolvedValue(4);
    await expect(service.update('group-1', { capacity: 3 })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.classGroup.update).not.toHaveBeenCalled();
    expect(prisma.enrollment.count).toHaveBeenCalledWith({ where: { organizationId: 'org-1', classGroupId: 'group-1', status: 'ACTIVE' } });
  });

  it('locks and re-reads the organization-scoped group before validating capacity', async () => {
    prisma.$queryRaw.mockResolvedValue([{ id: 'group-1' }]);
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'instructor-1' });
    prisma.enrollment.count.mockResolvedValue(2);
    prisma.classGroup.update.mockResolvedValue({ id: 'group-1', capacity: 3, _count: { enrollments: 2 } });

    await service.update('group-1', { capacity: 3 });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.classGroup.findFirst).toHaveBeenCalledWith({ where: { id: 'group-1', organizationId: 'org-1' }, select: { id: true, instructorId: true } });
    expect(prisma.enrollment.count).toHaveBeenCalled();
    expect(prisma.classGroup.update).toHaveBeenCalledWith(expect.objectContaining({ data: { capacity: 3 } }));
  });

  it('returns not found for missing or out-of-organization groups during the lock query', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    await expect(service.update('group-2', { name: 'Renamed group' })).rejects.toMatchObject({ status: 404 });
    expect(prisma.classGroup.update).not.toHaveBeenCalled();
  });

  it('preserves omitted fields in a partial update and allows an existing inactive instructor assignment to remain', async () => {
    prisma.$queryRaw.mockResolvedValue([{ id: 'group-1' }]);
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'inactive-instructor' });
    prisma.classGroup.update.mockResolvedValue({ id: 'group-1', name: 'New name', instructor: { status: 'INACTIVE' }, capacity: 8, _count: { enrollments: 2 } });

    await service.update('group-1', { name: 'New name' });

    expect(prisma.classGroup.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: 'New name' } }));
    expect(prisma.instructor.findFirst).not.toHaveBeenCalled();
    expect(prisma.enrollment.count).not.toHaveBeenCalled();
  });

  it('rejects an instructor who is not active in the organization', async () => {
    prisma.instructor.findFirst.mockResolvedValue(null);
    await expect(service.create({ name: 'Beginner Ballet', instructorId: '00000000-0000-4000-8000-000000000001' }))
      .rejects.toMatchObject({ status: 400 });
    expect(prisma.classGroup.create).not.toHaveBeenCalled();
  });

  it('rejects assigning a new instructor when an existing recurring schedule would overlap', async () => {
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'instructor-old' });
    prisma.instructor.findFirst.mockResolvedValue({ id: 'instructor-new' });
    prisma.recurringSchedule.findMany
      .mockResolvedValueOnce([{ id: 'schedule-1', dayOfWeek: 6, startTime: '10:00', endTime: '11:00' }])
      .mockResolvedValueOnce([{ id: 'schedule-2', startTime: '10:30', endTime: '11:30', classGroup: { id: 'group-2', name: 'Other group' } }]);
    await expect(service.update('group-1', { instructorId: 'instructor-new' })).rejects.toMatchObject({ status: 400 });
    expect(prisma.classGroup.update).not.toHaveBeenCalled();
  });

  it('rejects a schedule whose end time is not after its start time', async () => {
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'instructor-1' });
    await expect(service.createSchedule('group-1', { dayOfWeek: 6, startTime: '12:00', endTime: '12:00' }))
      .rejects.toMatchObject({ status: 400 });
    expect(prisma.recurringSchedule.create).not.toHaveBeenCalled();
  });

  it('rejects overlapping weekly schedule entries for the assigned instructor', async () => {
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'instructor-1' });
    prisma.recurringSchedule.findMany.mockResolvedValue([{ id: 'schedule-1', startTime: '10:00', endTime: '11:00', classGroup: { id: 'group-1', name: 'Beginner Ballet' } }]);
    await expect(service.createSchedule('group-1', { dayOfWeek: 6, startTime: '10:30', endTime: '11:30' }))
      .rejects.toMatchObject({ status: 400, response: expect.objectContaining({ fields: { startTime: expect.stringContaining('Beginner Ballet') } }) });
    expect(prisma.recurringSchedule.create).not.toHaveBeenCalled();
  });
});
