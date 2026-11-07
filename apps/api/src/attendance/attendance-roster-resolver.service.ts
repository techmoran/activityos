import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Resolves the enrollment periods that were active at a persisted session's start instant. */
@Injectable()
export class AttendanceRosterResolverService {
  async resolve(
    tx: Prisma.TransactionClient,
    organizationId: string,
    classGroupId: string,
    startsAt: Date
  ) {
    const enrollments = await tx.enrollment.findMany({
      where: {
        organizationId,
        classGroupId,
        enrolledAt: { lte: startsAt },
        OR: [{ endedAt: null }, { endedAt: { gt: startsAt } }]
      },
      include: { student: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }, { id: 'asc' }]
    });

    const periodsByStudent = new Map<string, typeof enrollments>();
    for (const enrollment of enrollments) {
      const periods = periodsByStudent.get(enrollment.studentId) ?? [];
      periods.push(enrollment);
      periodsByStudent.set(enrollment.studentId, periods);
    }
    const ambiguous = [...periodsByStudent.entries()].filter(([, periods]) => periods.length > 1);
    if (ambiguous.length) {
      throw new ConflictException({
        message: 'Attendance roster could not be initialized because enrollment history is ambiguous.',
        fields: {
          roster: `Multiple enrollment periods overlap the session start instant for ${ambiguous.length} student(s). Resolve the enrollment history before initializing attendance.`
        },
        unresolvedStudents: ambiguous.map(([studentId]) => studentId)
      });
    }
    return enrollments;
  }
}
