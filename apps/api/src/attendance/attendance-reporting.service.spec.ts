import { PrismaService } from '../prisma/prisma.service';
import { AttendanceReportingService, attendanceReportMetrics, ReportCounts } from './attendance-reporting.service';
const empty: ReportCounts = { sessionCount: 0, submittedSessions: 0, dueSessions: 0, submittedDueSessions: 0, cancelledSessions: 0, cancelledSubmittedSessions: 0, earlySubmittedSessions: 0, presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0, totalAttendanceRecords: 0, malformedSubmittedSheets: 0, unmarkedSubmittedRecords: 0, invalidOfficialSheets: 0 };
describe('Attendance reporting policy', () => {
  it('counts LATE as attended, excludes EXCUSED and keeps completion separate', () => {
    const metrics = attendanceReportMetrics({ ...empty, presentCount: 8, lateCount: 2, absentCount: 2, excusedCount: 3, dueSessions: 5, submittedDueSessions: 3 });
    expect(metrics.attendance).toEqual({ numerator: 10, denominator: 12, rate: 10 / 12, valid: true });
    expect(metrics.submissionCompletion).toEqual({ numerator: 3, denominator: 5, rate: .6 });
    expect(metrics.sessionsRequiringAttendance).toBe(2);
  });
  it('uses null for zero denominators and submitted empty rosters', () => {
    expect(attendanceReportMetrics(empty).attendance.rate).toBeNull(); expect(attendanceReportMetrics(empty).submissionCompletion.rate).toBeNull();
    const metrics = attendanceReportMetrics({ ...empty, dueSessions: 1, submittedDueSessions: 1, excusedCount: 3 });
    expect(metrics.attendance.rate).toBeNull(); expect(metrics.submissionCompletion.rate).toBe(1);
  });
  it('does not report a deceptively complete rate when official submitted data is malformed', () => {
    const metrics = attendanceReportMetrics({ ...empty, presentCount: 2, invalidOfficialSheets: 1, malformedSubmittedSheets: 1, unmarkedSubmittedRecords: 1 });
    expect(metrics.attendance).toMatchObject({ numerator: 2, denominator: 2, rate: null, valid: false });
    expect(metrics.diagnostics[0].code).toBe('SUBMITTED_UNMARKED_RECORDS'); expect(metrics.absentCount).toBe(0);
  });
  it('uses one repeatable-read read-only snapshot and a constant number of aggregate reads', async () => {
    const tx = { $executeRawUnsafe: jest.fn(), organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'synthetic-org', name: 'Synthetic', timezone: 'UTC' }) },
      $queryRaw: jest.fn().mockResolvedValueOnce([{ start: new Date('2024-01-01'), end: new Date('2024-02-01') }]).mockResolvedValueOnce([empty]).mockResolvedValueOnce([{ ready: true }]).mockResolvedValueOnce([{ presentCount: 3, lateCount: 0, absentCount: 1, excusedCount: 0, totalAttendanceRecords: 4 }]) };
    const prisma = { $transaction: jest.fn(async (work) => work(tx)) };
    const service = new AttendanceReportingService(prisma as unknown as PrismaService);
    const result = await service.summary({ fromDate: '2024-01-01', toDate: '2024-01-31' });
    expect(result.presentCount).toBe(0);
    expect(result.regularAttendanceScope).toBe('REGULAR_ENROLLMENT');
    expect(result.makeUpAttendance).toMatchObject({ scope: 'MAKE_UP_BOOKING', presentCount: 3, totalAttendanceRecords: 4 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function),{ isolationLevel: 'RepeatableRead', timeout: 30000 });
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith('SET TRANSACTION READ ONLY');expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    const sql=tx.$queryRaw.mock.calls[1][0];expect(sql.values).toContain('synthetic-org');expect(sql.sql).toContain('s.organization_id=');expect(sql.sql).not.toContain('synthetic-org');
    const makeupCall=tx.$queryRaw.mock.calls[3];expect(makeupCall.slice(1)).toContain('synthetic-org');expect(makeupCall[0].join(' ')).toContain('m.organization_id=');expect(makeupCall[0].join(' ')).toContain("sh.status='SUBMITTED'");
  });

});
