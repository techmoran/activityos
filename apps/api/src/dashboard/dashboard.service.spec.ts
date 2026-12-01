import { DashboardService } from './dashboard.service';
import { getIsoWeekday, getTodayInTimezone } from '../class-sessions/session-time';

describe('DashboardService', () => {
  const timezone = 'America/Los_Angeles';
  const organizationId = 'organization-1';
  const today = getTodayInTimezone(timezone);
  const weekStart = shiftDate(today, 1 - getIsoWeekday(today));
  const weekEnd = shiftDate(weekStart, 6);
  const instructor = { id: 'instructor-1', firstName: 'Asha', lastName: 'Rao' };
  const activeGroup = {
    id: 'group-1', name: 'Bharatanatyam', capacity: 20, instructor,
    _count: { enrollments: 7 }
  };

  function shiftDate(date: string, days: number) {
    const value = new Date(`${date}T12:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }

  function entry(overrides: Record<string, unknown> = {}) {
    return {
      id: 'projection:schedule-1:today', entryType: 'PROJECTED', scheduleId: 'schedule-1',
      classGroupId: activeGroup.id, instructorId: instructor.id, sessionDate: today,
      startTime: '17:00', endTime: '18:00', timeZone: timezone, status: 'PROJECTED',
      classGroup: { id: activeGroup.id, name: activeGroup.name, status: 'ACTIVE' }, instructor,
      ...overrides
    };
  }

  it('returns active counts, effective calendar occurrences, local week boundaries, and expected enrollment counts', async () => {
    const calendar = {
      data: {
        timeZone: timezone,
        entries: [
          entry(),
          entry({ id: 'one-time-session', entryType: 'PERSISTED', sessionDate: shiftDate(today, 1), status: 'SCHEDULED', recurringScheduleId: null, recurringSchedule: null }),
          entry({ id: 'cancelled-session', entryType: 'PERSISTED', status: 'CANCELLED', recurringScheduleId: null, recurringSchedule: null }),
          entry({ id: 'archived-session', entryType: 'PERSISTED', sessionDate: shiftDate(today, 1), recurringScheduleId: 'archived-schedule', recurringSchedule: { archivedAt: '2026-01-01T00:00:00.000Z' } }),
          entry({ id: 'inactive-group-projection', classGroupId: 'inactive-group', classGroup: { id: 'inactive-group', name: 'Inactive', status: 'INACTIVE' } })
        ]
      }
    };
    const prisma = {
      organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'Demo Dance Academy', timezone }) },
      student: {
        count: jest.fn().mockResolvedValue(25),
        findMany: jest.fn().mockResolvedValue([{ id: 'student-1' }])
      },
      classGroup: {
        count: jest.fn().mockResolvedValue(3),
        findMany: jest.fn().mockResolvedValue([activeGroup])
      },
      instructor: { count: jest.fn().mockResolvedValue(4) }
    };
    const demoOrganization = { getId: jest.fn().mockResolvedValue(organizationId) };
    const classSessions = { listCalendar: jest.fn().mockResolvedValue(calendar) };
    const service = new DashboardService(prisma as never, demoOrganization as never, classSessions as never);

    const result = await service.getSummary();

    expect(result.data.counts).toEqual({ students: 25, classGroups: 3, instructors: 4 });
    expect(result.data.organization).toEqual({ name: 'Demo Dance Academy', timezone });
    expect(result.data.weeklySchedule).toEqual({ startDate: weekStart, endDate: weekEnd, timeZone: timezone, count: today === weekEnd ? 1 : 2 });
    expect(classSessions.listCalendar).toHaveBeenCalledWith({ fromDate: shiftDate(weekStart,-2), toDate: shiftDate(weekEnd,2) }, 11);
    expect(result.data.todayActivity).toMatchObject({ localDate: today, timeZone: timezone });
    expect(result.data.todayActivity.entries).toHaveLength(2);
    expect(result.data.todayActivity.entries[0]).toMatchObject({
      id: 'projection:schedule-1:today', entryType: 'PROJECTED', sessionId: null,
      occurrenceId: 'projection:schedule-1:today', classGroupId: 'group-1', classGroupName: 'Bharatanatyam',
      instructorId: 'instructor-1', instructorName: 'Asha Rao', expectedStudentCount: 7, status: 'PROJECTED'
    });
    expect(result.data.todayActivity.entries[1]).toMatchObject({ id: 'cancelled-session', status: 'CANCELLED', expectedStudentCount: 7 });
    expect(result.data.recentStudents).toEqual([{ id: 'student-1' }]);
    expect(result.data.classGroups).toEqual([{ id: 'group-1', name: 'Bharatanatyam', capacity: 20, instructorName: 'Asha Rao', enrolledCount: 7 }]);
  });

  it('returns zero activity for an empty organization without calling any write-capable class-group service', async () => {
    const prisma = {
      organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'Empty Academy', timezone }) },
      student: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      classGroup: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      instructor: { count: jest.fn().mockResolvedValue(0) }
    };
    const classSessions = { listCalendar: jest.fn().mockResolvedValue({ data: { timeZone: timezone, entries: [] } }) };
    const service = new DashboardService(prisma as never, { getId: async () => organizationId } as never, classSessions as never);

    const result = await service.getSummary();

    expect(result.data.counts).toEqual({ students: 0, classGroups: 0, instructors: 0 });
    expect(result.data.weeklySchedule.count).toBe(0);
    expect(result.data.todayActivity.entries).toEqual([]);
    expect(classSessions.listCalendar).toHaveBeenCalledTimes(1);
  });
});
