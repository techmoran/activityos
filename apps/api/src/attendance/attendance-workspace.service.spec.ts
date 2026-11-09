import { AttendanceWorkspaceService } from './attendance-workspace.service';
import { ListAttendanceWorkspaceDto } from './dto/list-attendance-workspace.dto';
import { PrismaService } from '../prisma/prisma.service';
import { OccurrenceResolverService } from '../class-groups/occurrence-resolver.service';

describe('Attendance workspace snapshot', () => {
  it('uses one repeatable-read read-only transaction and constant attendance queries for many rows', async () => {
    const session = { id: 'session', classGroupId: 'group', instructorId: 'teacher', classGroup: { id: 'group', name: 'Dance' }, instructor: { id: 'teacher', firstName: 'Maya', lastName: 'Rao' }, sessionDate: new Date('2030-01-07'), startTime: '10:00', endTime: '11:00', timeZone: 'UTC', startsAt: new Date('2030-01-07T10:00:00Z'), endsAt: new Date('2030-01-07T11:00:00Z'), status: 'SCHEDULED', rescheduledTo: null, rescheduledFromSessionId: null, recurringScheduleId: null };
    const tx = { $executeRawUnsafe: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([{ start: new Date('2030-01-07'), end: new Date('2030-01-08') }]),
      organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'org', name: 'Synthetic', timezone: 'UTC' }) }, classGroup: { findMany: jest.fn().mockResolvedValue([{ id: 'group' }]) },
      classSession: { findMany: jest.fn().mockResolvedValue(Array.from({ length: 30 }, (_, id) => ({ ...session, id: String(id) }))) },
      attendanceSheet: { findMany: jest.fn().mockResolvedValue([]) }, attendanceRecord: { groupBy: jest.fn().mockResolvedValue([]) } };
    const prisma = { $transaction: jest.fn(async (callback) => callback(tx)) };
    const resolver = { resolveOccurrencesWithinTransaction: jest.fn().mockResolvedValue([]) };
    const service = new AttendanceWorkspaceService(prisma as unknown as PrismaService, resolver as unknown as OccurrenceResolverService);
    const result = await service.list(Object.assign(new ListAttendanceWorkspaceDto(), { fromDate: '2030-01-07', toDate: '2030-01-07' }));
    expect(result.pagination).toMatchObject({ totalRecords: 30, totalPages: 2 });
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith('SET TRANSACTION READ ONLY');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead', timeout: 30000 });
    expect(resolver.resolveOccurrencesWithinTransaction).toHaveBeenCalledWith(tx, 'org', ['group'], '2030-01-05', '2030-01-09');
    expect(tx.attendanceSheet.findMany).toHaveBeenCalledTimes(1); expect(tx.attendanceRecord.groupBy).toHaveBeenCalledTimes(1);
    expect(tx.attendanceSheet.findMany.mock.calls[0][0].where.organizationId).toBe('org');
    expect(tx.attendanceRecord.groupBy.mock.calls[0][0].where.organizationId).toBe('org');
    expect(result.entries.every((entry) => entry.totalCount === null && entry.markedCount === null)).toBe(true);
  });
});
