import { dateKey, localDate } from '../billing/billing-calendar';
import { Injectable } from '@nestjs/common';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { ClassSessionsService } from '../class-sessions/class-sessions.service';
import { getIsoWeekday, getTodayInTimezone } from '../class-sessions/session-time';

function addLocalDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function startOfLocalWeek(date: string): string {
  return addLocalDays(date, 1 - getIsoWeekday(date));
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demoOrganization: DemoOrganizationService,
    private readonly classSessions: ClassSessionsService
  ) {}

  async getSummary() {
    const organizationId = await this.demoOrganization.getId();
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId }, select: { name: true, timezone: true }
    });
    const today = getTodayInTimezone(organization.timezone);
    const weekStart = startOfLocalWeek(today);
    const weekEnd = addLocalDays(weekStart, 6);
    const [studentCount, classGroupCount, instructorCount, recentStudents, classGroups, calendar] = await Promise.all([
      this.prisma.student.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.classGroup.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.instructor.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.student.findMany({
        where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 5,
        select: { id: true, firstName: true, lastName: true, email: true, status: true, createdAt: true,
          enrollments: { where: { status: 'ACTIVE' }, select: { classGroup: { select: { name: true } } } } }
      }),
      this.prisma.classGroup.findMany({
        where: { organizationId, status: 'ACTIVE' }, orderBy: { name: 'asc' },
        select: { id: true, name: true, capacity: true, instructor: { select: { firstName: true, lastName: true } },
          _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } }
      }),
      this.classSessions.listCalendar({ fromDate: addLocalDays(weekStart, -2), toDate: addLocalDays(weekEnd, 2) }, 11)
    ]);

    const activeGroups = new Map(classGroups.map((group) => [group.id, group]));
    const orgDate = (entry: (typeof calendar.data.entries)[number]) => entry.startsAt ? dateKey(localDate(new Date(entry.startsAt), organization.timezone)) : entry.sessionDate;
    const weeklyEntries = calendar.data.entries.filter((entry) => {
      if (!activeGroups.has(entry.classGroupId) || entry.status === 'CANCELLED' || orgDate(entry) < weekStart || orgDate(entry) > weekEnd) return false;
      // Persisted sessions belonging to an archived series remain visible in the calendar,
      // but they are not part of the effective recurring timetable KPI.
      if (entry.entryType === 'PERSISTED' && entry.recurringSchedule?.archivedAt) return false;
      return true;
    });
    const todayEntries = calendar.data.entries
      .filter((entry) => orgDate(entry) === today && activeGroups.has(entry.classGroupId))
      .map((entry) => {
        const group = activeGroups.get(entry.classGroupId)!;
        const persisted = entry.entryType === 'PERSISTED';
        return {
          id: entry.id,
          entryType: entry.entryType,
          sessionId: persisted ? entry.id : null,
          occurrenceId: persisted
            ? entry.recurringScheduleId ? `${entry.recurringScheduleId}:${entry.sessionDate}` : null
            : entry.id,
          classGroupId: entry.classGroupId,
          classGroupName: entry.classGroup.name,
          sessionDate: entry.sessionDate,
          startTime: entry.startTime,
          endTime: entry.endTime,
          timeZone: entry.timeZone,
          instructorId: entry.instructorId,
          instructorName: `${entry.instructor.firstName} ${entry.instructor.lastName}`,
          expectedStudentCount: 'expectedStudentCount' in entry ? entry.expectedStudentCount : group._count.enrollments,
          status: entry.status
        };
      });

    return {
      data: {
        organization: { name: organization.name, timezone: organization.timezone },
        counts: { students: studentCount, classGroups: classGroupCount, instructors: instructorCount },
        weeklySchedule: {
          startDate: weekStart, endDate: weekEnd, timeZone: organization.timezone, count: weeklyEntries.length
        },
        todayActivity: { localDate: today, timeZone: organization.timezone, entries: todayEntries },
        recentStudents,
        classGroups: classGroups.map((group) => ({
          id: group.id,
          name: group.name,
          capacity: group.capacity,
          instructorName: `${group.instructor.firstName} ${group.instructor.lastName}`,
          enrolledCount: group._count.enrollments
        }))
      }
    };
  }
}
