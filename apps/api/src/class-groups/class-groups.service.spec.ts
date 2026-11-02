import { BadRequestException } from '@nestjs/common';
import { ClassGroupsService } from './class-groups.service';

describe('ClassGroupsService', () => {
  const prisma = {
    classGroup: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    instructor: { findFirst: jest.fn() },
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
  });

  it('lists groups within the organization and calculates capacity from active enrollments', async () => {
    prisma.classGroup.findMany.mockResolvedValue([{ id: 'group-1', capacity: 5, _count: { enrollments: 3 } }]);
    const result = await service.list({ status: 'ALL' });
    expect(prisma.classGroup.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1' }) }));
    expect(result.data[0]).toEqual(expect.objectContaining({ activeEnrollmentCount: 3, remainingCapacity: 2, isFull: false }));
  });

  it('rejects capacity below the current active enrollment count', async () => {
    prisma.classGroup.findFirst.mockResolvedValue({ id: 'group-1', instructorId: 'instructor-1' });
    prisma.enrollment.count.mockResolvedValue(4);
    await expect(service.update('group-1', { capacity: 3 })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.classGroup.update).not.toHaveBeenCalled();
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
      .mockResolvedValueOnce([{ startTime: '10:30', endTime: '11:30' }]);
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
    prisma.recurringSchedule.findMany.mockResolvedValue([{ startTime: '10:00', endTime: '11:00' }]);
    await expect(service.createSchedule('group-1', { dayOfWeek: 6, startTime: '10:30', endTime: '11:30' }))
      .rejects.toMatchObject({ status: 400 });
    expect(prisma.recurringSchedule.create).not.toHaveBeenCalled();
  });
});
