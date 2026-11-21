import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Resolves the enrollment periods that were active at a persisted session's start instant. */
@Injectable()
export class AttendanceRosterResolverService {
  async resolve(
    tx: Prisma.TransactionClient,
    organizationId: string,
    classGroupId: string,
    startsAt: Date,
    sessionId?: string
  ) {
    const section = sessionId ? (await tx.classSession.findFirst({where:{id:sessionId,organizationId},select:{attendanceSectionId:true}}))?.attendanceSectionId ?? null : null;
    const enrollments = await tx.$queryRaw<Array<{id:string;studentId:string;student:{id:string;firstName:string;lastName:string}}>>`
      SELECT r.enrollment_id id,r.student_id AS "studentId",json_build_object('id',s.id,'firstName',s.first_name,'lastName',s.last_name) student
      FROM regular_participation(${organizationId}::uuid,${classGroupId}::uuid,${section}::uuid,${startsAt}) r JOIN students s ON s.id=r.student_id
      ORDER BY s.last_name,s.first_name,s.id`;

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
