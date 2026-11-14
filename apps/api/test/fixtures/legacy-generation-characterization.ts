// Isolated negative-characterization harness ONLY. Never imported by application code.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { GenerateClassSessionsDto } from '../../src/class-sessions/dto/generate-class-sessions.dto';
import { getGenerationDates, getIsoWeekday, intervalsOverlap, LocalTimeResolution, SessionDateRangeError } from '../../src/class-sessions/session-time';
type GenerationConflict = {
  sessionDate: string;
  type: 'RECURRING_SCHEDULE' | 'CLASS_SESSION' | 'GENERATED_OCCURRENCE';
  conflictingClassGroupId: string;
  conflictingClassGroupName: string;
  conflictingScheduleId?: string;
  conflictingSessionId?: string;
  startTime: string;
  endTime: string;
};

type SkippedOccurrence = {
  sessionDate: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  reason: 'NONEXISTENT_LOCAL_TIME' | 'AMBIGUOUS_LOCAL_TIME' | 'UTC_END_NOT_AFTER_START';
  affectedLocalTimes?: string[];
  earlierUtc?: string[];
  laterUtc?: string[];
};


export type LegacyTestHost = { prisma: PrismaService; [key: string]: any };
export async function characterizeLegacyGeneration(this: LegacyTestHost, classGroupId: string, scheduleId: string, dto: GenerateClassSessionsDto) {
    const organizationId = await this.demoOrganization.getId();
    await this.instructorAssignments?.synchronizeCurrentMirrors(organizationId, classGroupId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Match recurring-schedule/timezone writes: organization -> group advisory -> group row -> instructor advisory.
        await this.lockOrganization(tx, organizationId);
        await this.lockClassGroupSchedule(tx, organizationId, classGroupId);
        await this.lockClassGroupRow(tx, organizationId, classGroupId);

        const group = await tx.classGroup.findFirst({
          where: { id: classGroupId, organizationId },
          select: { id: true, name: true, status: true, instructorId: true, organization: { select: { timezone: true } } }
        });
        if (!group) throw new NotFoundException('Class group not found');
        if (group.status !== 'ACTIVE') {
          throw new BadRequestException({
            message: 'Sessions cannot be generated for an inactive class group',
            fields: { classGroupId: 'Activate this class group before generating sessions.' }
          });
        }

        const schedule = await tx.recurringSchedule.findFirst({
          where: { id: scheduleId, classGroupId, organizationId },
          select: { id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true }
        });
        if (!schedule) throw new NotFoundException('Recurring schedule not found');
        if (schedule.archivedAt) {
          throw new BadRequestException({
            message: 'Archived recurring schedules cannot generate new sessions',
            fields: { scheduleId: 'Restore or replace this schedule before generating new sessions.' }
          });
        }

        await this.lockInstructor(tx, organizationId, group.instructorId);
        const instructorRows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
          SELECT "id", "status" FROM "instructors"
          WHERE "id" = ${group.instructorId}::uuid AND "organization_id" = ${organizationId}::uuid
          FOR UPDATE
        `;
        const instructor = instructorRows[0];
        if (!instructor) throw new NotFoundException('Instructor not found');
        if (instructor.status !== 'ACTIVE') {
          throw new BadRequestException({
            message: 'Sessions cannot be generated for an inactive instructor',
            fields: { instructorId: 'Assign an active instructor to this class group before generating sessions.' }
          });
        }

        let dates: string[];
        try {
          dates = getGenerationDates(dto.fromDate, dto.toDate, group.organization.timezone);
        } catch (error) {
          if (error instanceof SessionDateRangeError) {
            throw new BadRequestException({ message: error.message, fields: { [error.field]: error.message } });
          }
          throw error;
        }

        const occurrenceDates = dates.filter((date) => getIsoWeekday(date) === schedule.dayOfWeek);
        const existingRows = occurrenceDates.length ? await tx.classSession.findMany({
          where: {
            organizationId,
            recurringScheduleId: schedule.id,
            OR: [
              { sessionDate: { in: occurrenceDates.map((date) => this.calendarDate(date)) } },
              { sourceOccurrenceDate: { in: occurrenceDates.map((date) => this.calendarDate(date)) } }
            ]
          },
          select: { sessionDate: true, sourceOccurrenceDate: true }
        }) : [];
        const existingDates = new Set(existingRows.flatMap((row) => [row.sessionDate.toISOString().slice(0, 10), ...(row.sourceOccurrenceDate ? [row.sourceOccurrenceDate.toISOString().slice(0, 10)] : [])]).filter((date) => occurrenceDates.includes(date)));

        const weeklySchedules = occurrenceDates.length ? await tx.recurringSchedule.findMany({
          where: {
            organizationId,
            id: { not: schedule.id },
            archivedAt: null,
            dayOfWeek: schedule.dayOfWeek,
            classGroup: { instructorId: group.instructorId }
          },
          select: {
            id: true,
            startTime: true,
            endTime: true,
            classGroup: { select: { id: true, name: true } }
          }
        }) : [];

        const skippedOccurrences: SkippedOccurrence[] = [];
        const conflicts: GenerationConflict[] = [];
        const ambiguousResolutions: string[] = [];
        const candidates: Prisma.ClassSessionCreateManyInput[] = [];
        let alreadyExistingCount = existingDates.size;
        let dstAmbiguityCount = 0;

        for (const sessionDate of occurrenceDates) {
          if (existingDates.has(sessionDate)) continue;

          const start = this.resolveOccurrenceTime(sessionDate, schedule.startTime, group.organization.timezone, dto.ambiguousTimeResolution);
          const end = this.resolveOccurrenceTime(sessionDate, schedule.endTime, group.organization.timezone, dto.ambiguousTimeResolution);
          const nonexistentTimes = [
            ...(start.kind === 'NONEXISTENT' ? [schedule.startTime] : []),
            ...(end.kind === 'NONEXISTENT' ? [schedule.endTime] : [])
          ];
          if (nonexistentTimes.length) {
            skippedOccurrences.push({
              sessionDate, startTime: schedule.startTime, endTime: schedule.endTime,
              timeZone: group.organization.timezone, reason: 'NONEXISTENT_LOCAL_TIME', affectedLocalTimes: nonexistentTimes
            });
            continue;
          }

          const ambiguousResults = [start, end].filter((result): result is Extract<LocalTimeResolution, { kind: 'AMBIGUOUS' }> => result.kind === 'AMBIGUOUS');
          if (ambiguousResults.length) {
            dstAmbiguityCount += 1;
            if (!dto.ambiguousTimeResolution) {
              skippedOccurrences.push({
                sessionDate, startTime: schedule.startTime, endTime: schedule.endTime,
                timeZone: group.organization.timezone, reason: 'AMBIGUOUS_LOCAL_TIME',
                affectedLocalTimes: ambiguousResults.map((_result, index) => index === 0 && start.kind === 'AMBIGUOUS' ? schedule.startTime : schedule.endTime),
                earlierUtc: ambiguousResults.map((result) => result.earlier.toISOString()),
                laterUtc: ambiguousResults.map((result) => result.later.toISOString())
              });
              continue;
            }
            ambiguousResolutions.push(sessionDate);
          }

          if (start.kind !== 'RESOLVED' || end.kind !== 'RESOLVED') continue;
          if (end.instant.getTime() <= start.instant.getTime()) {
            skippedOccurrences.push({
              sessionDate, startTime: schedule.startTime, endTime: schedule.endTime,
              timeZone: group.organization.timezone, reason: 'UTC_END_NOT_AFTER_START'
            });
            continue;
          }

          const weeklyConflict = weeklySchedules.find((entry) =>
            schedule.startTime < entry.endTime && entry.startTime < schedule.endTime
          );
          if (weeklyConflict) {
            conflicts.push({
              sessionDate, type: 'RECURRING_SCHEDULE',
              conflictingClassGroupId: weeklyConflict.classGroup.id,
              conflictingClassGroupName: weeklyConflict.classGroup.name,
              conflictingScheduleId: weeklyConflict.id,
              startTime: weeklyConflict.startTime,
              endTime: weeklyConflict.endTime
            });
            continue;
          }

          const sessionConflict = await tx.classSession.findFirst({
            where: {
              organizationId,
              instructorId: group.instructorId,
              status: 'SCHEDULED',
              startsAt: { lt: end.instant },
              endsAt: { gt: start.instant }
            },
            select: {
              id: true,
              startTime: true,
              endTime: true,
              classGroup: { select: { id: true, name: true } }
            }
          });
          if (sessionConflict) {
            conflicts.push({
              sessionDate, type: 'CLASS_SESSION',
              conflictingClassGroupId: sessionConflict.classGroup.id,
              conflictingClassGroupName: sessionConflict.classGroup.name,
              conflictingSessionId: sessionConflict.id,
              startTime: sessionConflict.startTime,
              endTime: sessionConflict.endTime
            });
            continue;
          }

          const generatedConflict = candidates.find((candidate) =>
            intervalsOverlap(
              start.instant,
              end.instant,
              candidate.startsAt instanceof Date ? candidate.startsAt : new Date(candidate.startsAt),
              candidate.endsAt instanceof Date ? candidate.endsAt : new Date(candidate.endsAt)
            )
          );
          if (generatedConflict) {
            conflicts.push({
              sessionDate,
              type: 'GENERATED_OCCURRENCE',
              conflictingClassGroupId: classGroupId,
              conflictingClassGroupName: group.name,
              conflictingScheduleId: schedule.id,
              startTime: generatedConflict.startTime,
              endTime: generatedConflict.endTime
            });
            continue;
          }

          candidates.push({
            organizationId,
            classGroupId,
            instructorId: group.instructorId,
            recurringScheduleId: schedule.id,
            sessionDate: this.calendarDate(sessionDate),
            startTime: schedule.startTime,
            endTime: schedule.endTime,
            timeZone: group.organization.timezone,
            startsAt: start.instant,
            endsAt: end.instant,
            status: 'SCHEDULED',
            updatedAt: new Date()
          });
        }

        const createdRows = candidates.length ? await tx.classSession.createManyAndReturn({
          data: candidates,
          skipDuplicates: true,
          select: { id: true, sessionDate: true, startTime: true, endTime: true, timeZone: true, startsAt: true, endsAt: true }
        }) : [];
        alreadyExistingCount += candidates.length - createdRows.length;

        if (createdRows.length) {
          await tx.classSessionHistory.createMany({
            data: createdRows.map((session) => ({
              organizationId,
              classSessionId: session.id,
              changeType: 'CREATED',
              newValues: {
                source: 'RECURRING_SCHEDULE',
                recurringScheduleId: schedule.id,
                sessionDate: session.sessionDate.toISOString().slice(0, 10),
                startTime: session.startTime,
                endTime: session.endTime,
                timeZone: session.timeZone,
                startsAt: session.startsAt.toISOString(),
                endsAt: session.endsAt.toISOString()
              }
            }))
          });
        }

        return {
          data: {
            classGroupId,
            scheduleId: schedule.id,
            fromDate: dto.fromDate,
            toDate: dto.toDate,
            timeZone: group.organization.timezone,
            createdCount: createdRows.length,
            alreadyExistingCount,
            skippedCount: skippedOccurrences.length + conflicts.length,
            dstAmbiguityCount,
            dstResolvedCount: ambiguousResolutions.length,
            conflictCount: conflicts.length,
            createdSessions: createdRows.map((session) => ({
              id: session.id,
              sessionDate: session.sessionDate.toISOString().slice(0, 10),
              startTime: session.startTime,
              endTime: session.endTime,
              timeZone: session.timeZone,
              startsAt: session.startsAt.toISOString(),
              endsAt: session.endsAt.toISOString()
            })),
            skippedOccurrences,
            conflicts
          }
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException({ message: 'A session already exists for one of these schedule dates.', fields: { toDate: 'Retry generation; existing sessions will be returned as already generated.' } });
      }
      throw error;
    }
  }
