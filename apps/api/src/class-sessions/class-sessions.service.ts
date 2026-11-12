import { AttendanceParticipationService } from '../attendance/attendance-participation.service';
import { BookingCancellationService } from '../bookings/booking-cancellation.service';
import { MaterializeOccurrenceDto } from './dto/materialize-occurrence.dto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AttendanceVersionDto, UpdateAttendanceDto } from '../attendance/dto/update-attendance.dto';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { ClassGroupInstructorAssignmentsService } from '../class-groups/class-group-instructor-assignments.service';
import { OccurrenceResolverService, ResolvedOccurrence } from '../class-groups/occurrence-resolver.service';
import { AttendanceRosterResolverService } from '../attendance/attendance-roster-resolver.service';
import { AmbiguousTimeResolutionDto, GenerateClassSessionsDto } from './dto/generate-class-sessions.dto';
import { ListClassSessionsDto } from './dto/list-class-sessions.dto';
import { CreateClassSessionDto } from './dto/create-class-session.dto';
import { UpdateClassSessionDto } from './dto/update-class-session.dto';
import { CancelClassSessionDto } from './dto/cancel-class-session.dto';
import { RescheduleClassSessionDto } from './dto/reschedule-class-session.dto';
import { ClassSessionsCalendarDto } from './dto/class-sessions-calendar.dto';
import {
  getGenerationDates,
  getCalendarDates,
  getIsoWeekday,
  intervalsOverlap,
  LocalTimeResolution,
  resolveLocalDateTime,
  SessionDateRangeError
} from './session-time';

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

const sessionRelatedSelect = {
  id: true,
  sessionDate: true,
  startTime: true,
  endTime: true,
  timeZone: true,
  startsAt: true,
  endsAt: true,
  status: true,
  cancellationReason: true,
  rescheduledFromSessionId: true
} satisfies Prisma.ClassSessionSelect;

const sessionDetailInclude = {
  classGroup: { select: { id: true, name: true, status: true } },
  instructor: { select: { id: true, firstName: true, lastName: true, status: true } },
  recurringSchedule: { select: { id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } },
  rescheduledFrom: { select: sessionRelatedSelect },
  rescheduledTo: { select: sessionRelatedSelect },
  history: {
    orderBy: [{ changedAt: 'asc' as const }, { id: 'asc' as const }],
    select: { id: true, changeType: true, previousValues: true, newValues: true, changedAt: true, actorId: true }
  }
} satisfies Prisma.ClassSessionInclude;

@Injectable()
export class ClassSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demoOrganization: DemoOrganizationService,
    private readonly occurrenceResolver: OccurrenceResolverService,
    private readonly attendanceRosterResolver: AttendanceRosterResolverService,
    @Optional() private readonly instructorAssignments?: ClassGroupInstructorAssignmentsService,
    @Optional() private readonly bookingCancellation?: BookingCancellationService,
    @Optional() private readonly attendanceParticipation?: AttendanceParticipationService
  ) {}

  async list(query: ListClassSessionsDto) {
    const organizationId = await this.demoOrganization.getId();
    this.validateDateFilters(query.fromDate, query.toDate);
    const where: Prisma.ClassSessionWhereInput = {
      organizationId,
      ...(query.fromDate ? { sessionDate: { gte: this.calendarDate(query.fromDate) } } : {}),
      ...(query.toDate ? { sessionDate: { ...(query.fromDate ? { gte: this.calendarDate(query.fromDate) } : {}), lte: this.calendarDate(query.toDate) } } : {}),
      ...(query.classGroupId ? { classGroupId: query.classGroupId } : {}),
      ...(query.instructorId ? { instructorId: query.instructorId } : {}),
      ...(query.status ? { status: query.status } : {})
    };
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const [rows, total] = await Promise.all([
      this.prisma.classSession.findMany({
        where,
        orderBy: [{ sessionDate: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          classGroup: { select: { id: true, name: true, status: true } },
          instructor: { select: { id: true, firstName: true, lastName: true, status: true } },
          recurringSchedule: { select: { id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } }
        }
      }),
      this.prisma.classSession.count({ where })
    ]);
    return {
      data: rows.map((row) => this.serializeSession(row)),
      meta: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) }
    };
  }

  async listCalendar(query: ClassSessionsCalendarDto) {
    const organizationId = await this.demoOrganization.getId();
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    if (!organization) throw new NotFoundException('Organization not found');
    const dates = (() => {
      try { return getCalendarDates(query.fromDate, query.toDate, organization.timezone); }
      catch (error) {
        if (error instanceof SessionDateRangeError) {
          throw new BadRequestException({ message: error.message, fields: { [error.field]: error.message } });
        }
        throw error;
      }
    })();
    const fromDate = this.calendarDate(dates[0]);
    const toDate = this.calendarDate(dates[dates.length - 1]);
    const [groups, persistedRows] = await Promise.all([
      this.prisma.classGroup.findMany({
        where: {
          organizationId,
          status: 'ACTIVE',
          ...(query.classGroupId ? { id: query.classGroupId } : {})
        },
        select: { id: true }
      }),
      // Keep all persisted statuses here so cancelled/edited occurrences suppress their projection.
      // Instructor filtering is applied after suppressing projections, since an individual session
      // may have a different instructor from its recurring class-group template.
      this.prisma.classSession.findMany({
        where: {
          organizationId,
          OR: [{ sessionDate: { gte: fromDate, lte: toDate } }, { sourceOccurrenceDate: { gte: fromDate, lte: toDate } }],
          ...(query.classGroupId ? { classGroupId: query.classGroupId } : {})
        },
        orderBy: [{ sessionDate: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
        omit: { sourceOccurrenceDate: false },
        include: {
          classGroup: { select: { id: true, name: true, status: true } },
          instructor: { select: { id: true, firstName: true, lastName: true, status: true } },
          recurringSchedule: { select: { id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } }
        }
      })
    ]);

    const resolutions = await this.occurrenceResolver.resolveOccurrencesBatch(
      groups.map((group) => group.id), dates[0], dates[dates.length - 1]
    );

    const existingOccurrences = new Set(persistedRows
      .filter((session) => session.recurringScheduleId !== null)
      .map((session) => `${session.recurringScheduleId}:${(session.sourceOccurrenceDate ?? session.sessionDate).toISOString().slice(0, 10)}`));
    const persisted = persistedRows
      .filter((session) => session.sessionDate >= fromDate && session.sessionDate <= toDate)
      .map(({ sourceOccurrenceDate: _sourceDate, ...session }) => { void _sourceDate; return session; })
      .filter((session) => (!query.instructorId || session.instructorId === query.instructorId) && (!query.status || session.status === query.status))
      .map((session) => ({ ...this.serializeSession(session), entryType: 'PERSISTED' as const }));

    const projected = (!query.status || query.status === 'SCHEDULED') ? resolutions
      .flatMap((resolution) => resolution.resolvedOccurrences)
      .filter((occurrence) => !existingOccurrences.has(`${occurrence.scheduleId}:${occurrence.localDate}`))
      .filter((occurrence) => !query.instructorId || occurrence.instructorId === query.instructorId)
      .map((occurrence) => ({
        id: `projection:${occurrence.scheduleId}:${occurrence.localDate}`,
        entryType: 'PROJECTED' as const,
        scheduleId: occurrence.scheduleId,
        scheduleVersionId: occurrence.scheduleVersionId,
        timezoneVersionId: occurrence.timezoneVersionId,
        timezoneProvenance: occurrence.timezoneProvenance,
        recurrenceProvenance: occurrence.recurrenceProvenance,
        instructorAssignmentId: occurrence.instructorAssignmentId,
        instructorAssignmentProvenance: occurrence.instructorAssignmentProvenance,
        classGroupId: occurrence.classGroupId,
        instructorId: occurrence.instructorId,
        sessionDate: occurrence.localDate,
        startTime: occurrence.localStartTime,
        endTime: occurrence.localEndTime,
        timeZone: occurrence.timezone,
        startsAt: occurrence.startsAt,
        endsAt: occurrence.endsAt,
        status: 'PROJECTED' as const,
        dstAmbiguous: occurrence.ambiguous,
        ambiguousTimeResolution: occurrence.ambiguousTimeResolution,
        classGroup: { id: occurrence.classGroupId, name: occurrence.classGroupName, status: 'ACTIVE' },
        instructor: {
          id: occurrence.instructorId,
          firstName: occurrence.instructorFirstName,
          lastName: occurrence.instructorLastName,
          status: 'ACTIVE'
        }
      })) : [];
    const unresolvedOccurrences = resolutions.flatMap((resolution) => resolution.unresolvedOccurrences);
    const pauseSuppressedOccurrences = resolutions.flatMap((resolution) => resolution.pauseSuppressedOccurrences);
    const projectionDiagnostics = resolutions.flatMap((resolution) => resolution.diagnostics);
    const skippedOccurrences = unresolvedOccurrences.filter((occurrence) => occurrence.reasonCodes.includes('DST_GAP')).map((occurrence) => ({
      scheduleId: occurrence.scheduleId,
      classGroupId: occurrence.classGroupId,
      classGroupName: occurrence.classGroupName,
      sessionDate: occurrence.localDate,
      startTime: occurrence.localStartTime,
      endTime: occurrence.localEndTime,
      reason: 'NONEXISTENT_LOCAL_TIME'
    }));
    const entries = [...persisted, ...projected].sort((one, two) =>
      one.sessionDate.localeCompare(two.sessionDate) || one.startTime.localeCompare(two.startTime) || one.classGroup.name.localeCompare(two.classGroup.name)
    );
    return { data: {
      timeZone: organization.timezone, entries, skippedOccurrences,
      pauseSuppressedOccurrences, unresolvedOccurrences, diagnostics: projectionDiagnostics
    } };
  }

  async getById(id: string) {
    const organizationId = await this.demoOrganization.getId();
    const data = await this.getSessionDetail(this.prisma, organizationId, id);
    return { data };
  }

  /** Strictly read-only attendance view. A GET never creates a sheet or roster. */
  async getAttendance(id: string) {
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return { data: await this.getAttendanceSnapshot(tx, organizationId, id) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  /** Explicit, idempotent roster snapshot initialization for a persisted session. */
  async initializeAttendance(id: string, authorized = false) {
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      // Keep the same lock ordering used by session edit/cancel/reschedule:
      // organization -> class-group advisory lock -> class-group row -> session row.
      await this.lockOrganization(tx, organizationId);
      const initial = await tx.classSession.findFirst({ where: { id, organizationId }, select: { classGroupId: true } });
      if (!initial) throw new NotFoundException('Class session not found');
      await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
      await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
      const session = await this.lockSessionRow(tx, organizationId, id);

      const existingSheet = await tx.attendanceSheet.findFirst({ where: { organizationId, classSessionId: id } });
      if (existingSheet) {
        if (this.attendanceParticipation && existingSheet.status === 'DRAFT') await this.attendanceParticipation.synchronize(tx, organizationId, session, existingSheet, authorized);
        return { data: await this.getAttendanceSnapshot(tx, organizationId, id), alreadyInitialized: true };
      }
      if (session.status === 'CANCELLED') {
        throw new ConflictException({
          message: 'Attendance cannot be initialized for a cancelled session.',
          fields: { sessionId: 'Cancelled sessions cannot have an attendance roster.' }
        });
      }

      // Use historical enrollment intervals at the persisted UTC start instant. This intentionally
      // does not filter on current enrollment or student status.
      const eligible = await this.attendanceRosterResolver.resolve(tx, organizationId, session.classGroupId, session.startsAt);
      const snapshotAt = new Date();
      const sheet = await tx.attendanceSheet.create({
        data: { organizationId, classSessionId: id, classGroupId: session.classGroupId, rosterSnapshottedAt: snapshotAt }
      });
      if (eligible.length) {
        await tx.attendanceRecord.createMany({
          data: eligible.map((enrollment) => ({
            organizationId,
            attendanceSheetId: sheet.id,
            classSessionId: id,
            classGroupId: session.classGroupId,
            studentId: enrollment.studentId,
            enrollmentId: enrollment.id
          }))
        });
      }
      if (this.attendanceParticipation) await this.attendanceParticipation.synchronize(tx, organizationId, session, sheet, authorized);
      await tx.attendanceEvent.create({
        data: { organizationId, attendanceSheetId: sheet.id, eventType: 'ROSTER_INITIALIZED', actorId: null }
      });
      return { data: await this.getAttendanceSnapshot(tx, organizationId, id), alreadyInitialized: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async updateAttendance(id: string, dto: UpdateAttendanceDto, authorized = false) {
    const duplicateRecordIds = dto.updates.map((item) => item.recordId).filter((value, index, all) => all.indexOf(value) !== index);
    if (duplicateRecordIds.length) {
      throw new BadRequestException({
        message: 'An attendance record may appear only once in an update request.',
        fields: { updates: 'Remove duplicate attendance record IDs.' }
      });
    }
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      const { sheet } = await this.lockAttendanceSheetContext(tx, organizationId, id);
      if (sheet.status !== 'DRAFT') {
        throw new ConflictException({ message: 'Submitted attendance cannot be edited.', fields: { status: 'Only draft attendance can be changed.' } });
      }

      const session = await tx.classSession.findFirstOrThrow({ where: { id, organizationId } });
      const participation = this.attendanceParticipation ? await this.attendanceParticipation.inspect(tx, organizationId, session, sheet) : null;
      if (participation) {
        this.attendanceParticipation!.assertGuard(participation, authorized);
        this.attendanceParticipation!.assertCurrent(participation, sheet, dto.rosterVersion, dto.expectedRevision);
      }
      const makeUpUpdates = participation ? dto.updates.filter(u => participation.makeUp.some(m => m.id === u.recordId)) : [];
      const sortedUpdates = dto.updates.filter(u => !makeUpUpdates.includes(u)).sort((a, b) => a.recordId.localeCompare(b.recordId));
      for (const item of sortedUpdates) {
        await tx.$queryRaw`SELECT "id" FROM "attendance_records" WHERE "id" = ${item.recordId}::uuid AND "organization_id" = ${organizationId}::uuid AND "attendance_sheet_id" = ${sheet.id}::uuid FOR UPDATE`;
      }
      const currentRecords = await tx.attendanceRecord.findMany({
        where: { organizationId, attendanceSheetId: sheet.id, id: { in: sortedUpdates.map((item) => item.recordId) } },
        select: { id: true, status: true }
      });
      if (currentRecords.length !== sortedUpdates.length) {
        throw new BadRequestException({
          message: 'One or more attendance records do not belong to this session roster.',
          fields: { updates: 'Use only record IDs from this session’s attendance sheet.' }
        });
      }

      const recordsById = new Map(currentRecords.map((record) => [record.id, record]));
      let changedCount = participation ? await this.attendanceParticipation!.update(tx, organizationId, sheet, participation, makeUpUpdates) : 0;
      for (const item of sortedUpdates) {
        const current = recordsById.get(item.recordId)!;
        if (current.status === item.status) continue;
        await tx.attendanceRecord.update({
          where: { id: item.recordId },
          data: { status: item.status, ...(item.status === 'LATE' ? {} : { arrivalAt: null }) }
        });
        await tx.attendanceEvent.create({
          data: {
            organizationId,
            attendanceSheetId: sheet.id,
            attendanceRecordId: item.recordId,
            eventType: current.status === null ? 'MARKED' : 'CORRECTED',
            previousStatus: current.status,
            newStatus: item.status,
            actorId: null
          }
        });
        changedCount += 1;
      }
      if (changedCount) {
        await tx.attendanceSheet.update({ where: { id: sheet.id }, data: { revision: { increment: 1 } } });
      }
      return { data: await this.getAttendanceSnapshot(tx, organizationId, id), changedCount };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async submitAttendance(id: string, dto: AttendanceVersionDto = {}, authorized = false) {
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      const { sheet } = await this.lockAttendanceSheetContext(tx, organizationId, id);
      if (sheet.status !== 'DRAFT') {
        throw new ConflictException({ message: 'Attendance has already been submitted.', fields: { status: 'This attendance sheet is already submitted.' } });
      }
      const session = await tx.classSession.findFirstOrThrow({ where: { id, organizationId } });
      const participation = this.attendanceParticipation ? await this.attendanceParticipation.inspect(tx, organizationId, session, sheet) : null;
      if (participation) {
        this.attendanceParticipation!.assertGuard(participation, authorized);
        this.attendanceParticipation!.assertCurrent(participation, sheet, dto.rosterVersion, dto.expectedRevision);
        await this.attendanceParticipation!.submitEvents(tx, organizationId, sheet, participation);
      }
      await tx.$queryRaw`SELECT "id" FROM "attendance_records" WHERE "organization_id" = ${organizationId}::uuid AND "attendance_sheet_id" = ${sheet.id}::uuid ORDER BY "id" FOR UPDATE`;
      const unmarkedCount = await tx.attendanceRecord.count({ where: { organizationId, attendanceSheetId: sheet.id, status: null } });
      if (unmarkedCount > 0) {
        throw new BadRequestException({
          message: 'Attendance cannot be submitted while roster records are unmarked.',
          fields: { status: `Mark all ${unmarkedCount} remaining roster record(s) before submitting.` }
        });
      }
      const submittedAt = new Date();
      await tx.attendanceSheet.update({
        where: { id: sheet.id },
        data: { status: 'SUBMITTED', submittedAt, submittedByActorId: null, revision: { increment: 1 } }
      });
      await tx.attendanceEvent.create({
        data: { organizationId, attendanceSheetId: sheet.id, eventType: 'ROSTER_SUBMITTED', actorId: null }
      });
      return { data: await this.getAttendanceSnapshot(tx, organizationId, id), submitted: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async createOneTime(dto: CreateClassSessionDto) {
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrganization(tx, organizationId);
      await this.lockClassGroupSchedule(tx, organizationId, dto.classGroupId);
      await this.lockClassGroupRow(tx, organizationId, dto.classGroupId);
      const group = await tx.classGroup.findFirst({
        where: { id: dto.classGroupId, organizationId }, select: { id: true, name: true, status: true }
      });
      if (!group) throw new NotFoundException('Class group not found');
      if (group.status !== 'ACTIVE') this.throwInactiveGroup();

      const instructors = await this.lockInstructorRows(tx, organizationId, [dto.instructorId]);
      if (instructors.get(dto.instructorId) !== 'ACTIVE') this.throwUnavailableInstructor();
      const timeZone = await this.getOrganizationTimezone(tx, organizationId);
      const interval = this.resolveSessionInterval(dto.sessionDate, dto.startTime, dto.endTime, timeZone, dto.ambiguousTimeResolution);
      await this.assertNoSessionConflict(tx, {
        organizationId, classGroupId: group.id, classGroupName: group.name,
        instructorId: dto.instructorId, sessionDate: dto.sessionDate,
        startTime: dto.startTime, endTime: dto.endTime,
        startsAt: interval.startsAt, endsAt: interval.endsAt
      });

      const created = await tx.classSession.create({
        data: {
          organizationId, classGroupId: group.id, instructorId: dto.instructorId,
          recurringScheduleId: null, sessionDate: this.calendarDate(dto.sessionDate),
          startTime: dto.startTime, endTime: dto.endTime, timeZone,
          startsAt: interval.startsAt, endsAt: interval.endsAt, status: 'SCHEDULED'
        }
      });
      await this.writeHistory(tx, organizationId, created.id, 'CREATED', null, this.sessionSnapshot(created));
      return { data: await this.getSessionDetail(tx, organizationId, created.id) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async updateSession(id: string, dto: UpdateClassSessionDto) {
    if (!Object.keys(dto).some((key) => key !== 'ambiguousTimeResolution')) {
      throw new BadRequestException({ message: 'Provide at least one session field to update', fields: { session: 'No editable fields were provided.' } });
    }
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrganization(tx, organizationId);
      const initial = await tx.classSession.findFirst({ where: { id, organizationId }, select: { classGroupId: true } });
      if (!initial) throw new NotFoundException('Class session not found');
      await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
      await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
      const session = await this.lockSessionRow(tx, organizationId, id);
      this.assertScheduled(session.status);
      if (dto.sessionDate !== undefined || dto.startTime !== undefined || dto.endTime !== undefined) {
        await this.assertNoAttendanceSheet(tx, organizationId, id);
      }
      const nextInstructorId = dto.instructorId ?? session.instructorId;
      const instructors = await this.lockInstructorRows(tx, organizationId, [session.instructorId, nextInstructorId]);
      if (dto.instructorId !== undefined && instructors.get(nextInstructorId) !== 'ACTIVE') this.throwUnavailableInstructor();
      const group = await this.getActiveGroup(tx, organizationId, session.classGroupId);
      const date = dto.sessionDate ?? session.sessionDate.toISOString().slice(0, 10);
      const startTime = dto.startTime ?? session.startTime;
      const endTime = dto.endTime ?? session.endTime;
      let startsAt = session.startsAt;
      let endsAt = session.endsAt;
      const timeChanged = dto.sessionDate !== undefined || dto.startTime !== undefined || dto.endTime !== undefined;
      if (timeChanged) {
        const interval = this.resolveSessionInterval(date, startTime, endTime, session.timeZone, dto.ambiguousTimeResolution);
        startsAt = interval.startsAt;
        endsAt = interval.endsAt;
      }
      await this.assertNoSessionConflict(tx, {
        organizationId, classGroupId: group.id, classGroupName: group.name,
        instructorId: nextInstructorId, sessionDate: date, startTime, endTime, startsAt, endsAt,
        excludeSessionId: session.id, excludeScheduleId: session.recurringScheduleId ?? undefined
      });
      const updated = await this.updateLockedSession(tx, organizationId, session.id, {
          ...(dto.sessionDate !== undefined ? { sessionDate: this.calendarDate(date) } : {}),
          ...(dto.startTime !== undefined ? { startTime } : {}),
          ...(dto.endTime !== undefined ? { endTime } : {}),
          ...(dto.instructorId !== undefined ? { instructorId: nextInstructorId } : {}),
          ...(timeChanged ? { startsAt, endsAt } : {}),
          updatedAt: new Date()
      });
      await this.writeHistory(tx, organizationId, session.id, 'UPDATED', this.sessionSnapshot(session), this.sessionSnapshot(updated));
      return { data: await this.getSessionDetail(tx, organizationId, session.id) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async cancelSession(id: string, dto: CancelClassSessionDto,providerBookingCancellationAuthorized=false) {
    if(process.env.NODE_ENV==='production')throw new ForbiddenException({reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED',message:'Session cancellation requires authenticated administration in production.'});
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      await this.lockOrganization(tx, organizationId);
      const initial = await tx.classSession.findFirst({ where: { id, organizationId }, select: { classGroupId: true } });
      if (!initial) throw new NotFoundException('Class session not found');
      const prepared=await this.bookingCancellation?.prepareProvider(tx,organizationId,id,initial.classGroupId,dto.reason,dto.idempotencyKey,providerBookingCancellationAuthorized);
      if(prepared?.duplicate)return {data:await this.getSessionDetail(tx,organizationId,id),makeUpCancellation:{...prepared.receipt,duplicate:true}};
      await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
      await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
      const session = await this.lockSessionRow(tx, organizationId, id);
      await this.assertNoAttendanceSheet(tx, organizationId, id);
      if(prepared&&session.status==='COMPLETED')throw new ConflictException({reasonCode:'COMPLETED_SESSION_CANCELLATION_FORBIDDEN',message:'Completed sessions require an audited correction workflow.'});
      if(prepared&&session.status!=='SCHEDULED')throw new ConflictException({reasonCode:'SESSION_CANCELLATION_CONFLICT',message:'This session cannot accept another cancellation.'});
      this.assertScheduled(session.status);
      if(!this.bookingCancellation)await this.assertNoConfirmedMakeUpBookings(tx,organizationId,id);
      const receipt=prepared?await this.bookingCancellation!.cancelProviderBatch(tx,organizationId,prepared):undefined;
      const updated = await this.updateLockedSession(tx, organizationId, session.id, {
        status: 'CANCELLED', cancellationReason: dto.reason, updatedAt: new Date()
      });
      await this.writeHistory(tx, organizationId, session.id, 'CANCELLED', this.sessionSnapshot(session), {...this.sessionSnapshot(updated),...(receipt?{makeUpProviderCancellation:receipt}:{})});
      return { data: await this.getSessionDetail(tx, organizationId, session.id),...(receipt?{makeUpCancellation:{...receipt,duplicate:false}}:{}) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout:20000 });
  }

  async rescheduleSession(id: string, dto: RescheduleClassSessionDto) {
    const organizationId = await this.demoOrganization.getId();
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrganization(tx, organizationId);
      const initial = await tx.classSession.findFirst({ where: { id, organizationId }, select: { classGroupId: true } });
      if (!initial) throw new NotFoundException('Class session not found');
      await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
      await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
      const original = await this.lockSessionRow(tx, organizationId, id);
      await this.assertNoAttendanceSheet(tx, organizationId, id);
      this.assertScheduled(original.status);
      const replacementInstructorId = dto.instructorId ?? original.instructorId;
      const instructors = await this.lockInstructorRows(tx, organizationId, [original.instructorId, replacementInstructorId]);
      if (instructors.get(replacementInstructorId) !== 'ACTIVE') this.throwUnavailableInstructor();
      const group = await this.getActiveGroup(tx, organizationId, original.classGroupId);
      const timeZone = await this.getOrganizationTimezone(tx, organizationId);
      const interval = this.resolveSessionInterval(dto.sessionDate, dto.startTime, dto.endTime, timeZone, dto.ambiguousTimeResolution);
      const existingReplacement = await tx.classSession.findFirst({
        where: { organizationId, rescheduledFromSessionId: original.id }, select: { id: true }
      });
      if (existingReplacement) {
        throw new BadRequestException({ message: 'This session already has a replacement', fields: { sessionId: 'A session can only be rescheduled once.' } });
      }
      await this.assertNoSessionConflict(tx, {
        organizationId, classGroupId: group.id, classGroupName: group.name,
        instructorId: replacementInstructorId, sessionDate: dto.sessionDate,
        startTime: dto.startTime, endTime: dto.endTime,
        startsAt: interval.startsAt, endsAt: interval.endsAt,
        excludeSessionId: original.id, excludeScheduleId: original.recurringScheduleId ?? undefined
      });

      const replacement = await tx.classSession.create({
        data: {
          organizationId, classGroupId: original.classGroupId, instructorId: replacementInstructorId,
          recurringScheduleId: null, sessionDate: this.calendarDate(dto.sessionDate),
          startTime: dto.startTime, endTime: dto.endTime, timeZone,
          startsAt: interval.startsAt, endsAt: interval.endsAt, status: 'SCHEDULED',
          rescheduledFromSessionId: original.id
        }
      });
      const cancelledOriginal = await this.updateLockedSession(tx, organizationId, original.id, {
        status: 'CANCELLED', cancellationReason: `Rescheduled to session ${replacement.id}`, updatedAt: new Date()
      });
      await this.writeHistory(tx, organizationId, original.id, 'RESCHEDULED', this.sessionSnapshot(original), {
        ...this.sessionSnapshot(cancelledOriginal), replacementSessionId: replacement.id
      });
      await this.writeHistory(tx, organizationId, replacement.id, 'RESCHEDULED', null, {
        ...this.sessionSnapshot(replacement), sourceSessionId: original.id
      });
      return {
        data: {
          original: await this.getSessionDetail(tx, organizationId, original.id),
          replacement: await this.getSessionDetail(tx, organizationId, replacement.id)
        }
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async materializeOccurrence(classGroupId: string, scheduleId: string, dto: MaterializeOccurrenceDto) {
    const organizationId = await this.demoOrganization.getId();
    try { if (dto.sourceOccurrenceDate.startsWith('0000')) throw new Error('PostgreSQL dates have no year zero'); getIsoWeekday(dto.sourceOccurrenceDate); }
    catch { throw new BadRequestException({ message: 'Use a valid local occurrence date.', fields: { sourceOccurrenceDate: 'Use a valid YYYY-MM-DD calendar date.' } }); }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await this.lockOrganization(tx, organizationId);
          await this.lockClassGroupSchedule(tx, organizationId, classGroupId);
          await this.lockClassGroupRow(tx, organizationId, classGroupId);
          const rows = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "recurring_schedules"
            WHERE "id" = ${scheduleId}::uuid AND "organization_id" = ${organizationId}::uuid
              AND "class_group_id" = ${classGroupId}::uuid FOR UPDATE
          `;
          if (!rows.length) throw new NotFoundException('Recurring schedule not found');
          const sourceDate = this.calendarDate(dto.sourceOccurrenceDate);
          // Identity precedes configuration validation: existing dated state is authoritative,
          // including cancelled, completed, edited and rescheduled source sessions.
          const existing = await tx.classSession.findFirst({
            where: { organizationId, classGroupId, recurringScheduleId: scheduleId, sourceOccurrenceDate: sourceDate }, select: { id: true }
          });
          if (existing) {
            await this.lockSessionRow(tx, organizationId, existing.id);
            return { data: { session: await this.getSessionDetail(tx, organizationId, existing.id), created: false } };
          }
          const dateCollision = await tx.classSession.findFirst({
            where: { organizationId, recurringScheduleId: scheduleId, sessionDate: sourceDate },
            select: { id: true, sourceOccurrenceDate: true }
          });
          if (dateCollision) this.materializationConflict(
            dateCollision.sourceOccurrenceDate ? 'OCCURRENCE_DATE_COLLISION' : 'LEGACY_IDENTITY_UNKNOWN',
            'A saved session already occupies this schedule/date with a different or unknown source identity. Open the saved session for review; it will not be changed.'
          );
          const group = await tx.classGroup.findFirstOrThrow({ where: { id: classGroupId, organizationId }, select: { status: true } });
          const schedule = await tx.recurringSchedule.findFirstOrThrow({ where: { id: scheduleId, classGroupId, organizationId }, select: { archivedAt: true } });
          if (group.status !== 'ACTIVE' || schedule.archivedAt) this.materializationConflict('INACTIVE_RECURRENCE', 'This class group or recurring schedule is inactive or archived. Refresh the calendar.');
          const [resolution] = await this.occurrenceResolver.resolveOccurrencesWithinTransaction(tx, organizationId, [classGroupId], dto.sourceOccurrenceDate, dto.sourceOccurrenceDate);
          const matches = resolution.resolvedOccurrences.filter((item) => item.scheduleId === scheduleId && item.localDate === dto.sourceOccurrenceDate);
          if (matches.length !== 1) {
            const paused = resolution.pauseSuppressedOccurrences.some((item) => item.scheduleId === scheduleId && item.localDate === dto.sourceOccurrenceDate);
            const diagnostic = resolution.diagnostics.find((item) => item.scheduleId === scheduleId);
            this.materializationConflict(paused ? 'PAUSED' : diagnostic?.reasonCode ?? 'OCCURRENCE_NOT_RESOLVABLE', paused ? 'This recurring date is paused. Refresh the calendar.' : diagnostic?.message ?? 'This date no longer resolves to exactly one recurring occurrence. Refresh its schedule details.');
          }
          const occurrence = matches[0];
          if (occurrence.scheduleVersionId !== dto.expectedScheduleVersionId || occurrence.timezoneVersionId !== dto.expectedTimezoneVersionId || occurrence.instructorAssignmentId !== dto.expectedInstructorAssignmentId) {
            this.materializationConflict('STALE_PROJECTION', 'The recurrence version, timezone or instructor assignment changed. Refresh the calendar and confirm the updated occurrence.');
          }
          const instructors = await this.lockInstructorRows(tx, organizationId, [occurrence.instructorId]);
          if (instructors.get(occurrence.instructorId) !== 'ACTIVE') this.materializationConflict('INACTIVE_ASSIGNED_INSTRUCTOR', 'The effective instructor is no longer active. Refresh the calendar.');
          await this.assertNoMaterializationConflict(tx, organizationId, occurrence);
          const created = await tx.classSession.create({ data: {
            organizationId, classGroupId, recurringScheduleId: scheduleId,
            sourceOccurrenceDate: sourceDate, sessionDate: sourceDate,
            recurringScheduleVersionId: occurrence.scheduleVersionId,
            instructorId: occurrence.instructorId, instructorAssignmentId: occurrence.instructorAssignmentId,
            origin: 'GENERATED', startTime: occurrence.localStartTime, endTime: occurrence.localEndTime,
            timeZone: occurrence.timezone, startsAt: new Date(occurrence.startsAt), endsAt: new Date(occurrence.endsAt), status: 'SCHEDULED'
          } });
          await this.writeHistory(tx, organizationId, created.id, 'CREATED', null, {
            ...this.sessionSnapshot(created), source: 'RECURRING_OCCURRENCE_MATERIALIZATION', origin: 'GENERATED',
            recurringScheduleId: scheduleId, sourceOccurrenceDate: dto.sourceOccurrenceDate,
            recurringScheduleVersionId: occurrence.scheduleVersionId,
            instructorAssignmentId: occurrence.instructorAssignmentId, timezoneVersionId: occurrence.timezoneVersionId,
            ambiguousTimeResolution: occurrence.ambiguousTimeResolution
          });
          return { data: { session: await this.getSessionDetail(tx, organizationId, created.id), created: true } };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 });
      } catch (error) {
        // The failed transaction has ended before relookup; never query an aborted transaction.
        if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
          if (attempt < 2) continue;
          this.materializationConflict('MATERIALIZATION_RACE', 'The occurrence changed during persistence. Refresh the calendar and retry.');
        }
        throw error;
      }
    }
    throw new Error('Unreachable materialization retry state');
  }

  private materializationConflict(reasonCode: string, message: string): never {
    throw new ConflictException({ message, reasonCode, fields: { sourceOccurrenceDate: message } });
  }

  private async assertNoMaterializationConflict(tx: Prisma.TransactionClient, organizationId: string, occurrence: ResolvedOccurrence) {
    const startsAt = new Date(occurrence.startsAt);
    const endsAt = new Date(occurrence.endsAt);
    const persistedConflict = await tx.classSession.findFirst({
      where: { organizationId, instructorId: occurrence.instructorId, status: 'SCHEDULED', startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { id: true, classGroup: { select: { name: true } } }
    });
    if (persistedConflict) this.materializationConflict('INSTRUCTOR_SESSION_CONFLICT', `The effective instructor already has an overlapping saved session with "${persistedConflict.classGroup.name}" (${persistedConflict.id}).`);
    // Local dates can differ around organization timezone-version boundaries. ±2 days
    // conservatively covers same-day rules at all supported ±14-hour timezone offsets.
    const shift = (days: number) => { const date = this.calendarDate(occurrence.localDate); date.setUTCDate(date.getUTCDate() + days); return date.getUTCFullYear() < 1 ? '0001-01-01' : date.getUTCFullYear() > 9999 ? '9999-12-31' : date.toISOString().slice(0, 10); };
    const from = shift(-2), to = shift(2);
    const assignments = await tx.classGroupInstructorAssignment.findMany({
      where: { organizationId, instructorId: occurrence.instructorId, effectiveFrom: { lte: this.calendarDate(to) }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: this.calendarDate(from) } }], classGroup: { status: 'ACTIVE' } },
      select: { classGroupId: true, effectiveFrom: true, effectiveTo: true }
    });
    const groupIds = [...new Set([occurrence.classGroupId, ...assignments.map((item) => item.classGroupId)])].sort();
    const resolutions = await this.occurrenceResolver.resolveOccurrencesWithinTransaction(tx, organizationId, groupIds, from, to);
    const projected = resolutions.flatMap((result) => [...result.resolvedOccurrences, ...result.unresolvedOccurrences]);
    const scheduleIds = [...new Set(projected.map((item) => item.scheduleId))];
    const shadows = scheduleIds.length ? await tx.classSession.findMany({
      where: { organizationId, recurringScheduleId: { in: scheduleIds }, OR: [{ sourceOccurrenceDate: { gte: this.calendarDate(from), lte: this.calendarDate(to) } }, { sessionDate: { gte: this.calendarDate(from), lte: this.calendarDate(to) } }] },
      select: { recurringScheduleId: true, sourceOccurrenceDate: true, sessionDate: true }
    }) : [];
    const savedKeys = new Set(shadows.map((item) => `${item.recurringScheduleId}:${(item.sourceOccurrenceDate ?? item.sessionDate).toISOString().slice(0, 10)}`));
    for (const other of projected) {
      if (other.scheduleId === occurrence.scheduleId && other.localDate === occurrence.localDate) continue;
      if (savedKeys.has(`${other.scheduleId}:${other.localDate}`)) continue;
      const ownsInstructor = other.instructorId === occurrence.instructorId || (!other.instructorId && assignments.some((assignment) => assignment.classGroupId === other.classGroupId && assignment.effectiveFrom <= this.calendarDate(other.localDate) && (!assignment.effectiveTo || assignment.effectiveTo > this.calendarDate(other.localDate))));
      if (!ownsInstructor) continue;
      if (other.startsAt && other.endsAt) {
        if (intervalsOverlap(startsAt, endsAt, new Date(other.startsAt), new Date(other.endsAt))) this.materializationConflict('INSTRUCTOR_PROJECTION_CONFLICT', `The effective instructor has an overlapping recurring occurrence with "${other.classGroupName}" on ${other.localDate}.`);
      } else {
        const earliest = new Date(this.calendarDate(other.localDate).getTime() - 14 * 3600000);
        const latest = new Date(this.calendarDate(other.localDate).getTime() + 38 * 3600000);
        if (intervalsOverlap(startsAt, endsAt, earliest, latest)) this.materializationConflict('UNRESOLVED_INSTRUCTOR_CONFLICT', `An occurrence for this instructor in "${other.classGroupName}" has unresolved scheduling configuration. Resolve its diagnostics before saving this occurrence.`);
      }
    }
  }

  async generateFromSchedule(classGroupId: string, scheduleId: string, dto: GenerateClassSessionsDto) {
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

  private resolveOccurrenceTime(date: string, time: string, timeZone: string, resolution?: AmbiguousTimeResolutionDto): LocalTimeResolution {
    try {
      return resolveLocalDateTime(date, time, timeZone, resolution);
    } catch {
      throw new BadRequestException({ message: 'The organization timezone or recurring schedule time is invalid', fields: { timezone: 'Check the organization IANA timezone and schedule time.' } });
    }
  }

  private calendarDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private validateDateFilters(fromDate?: string, toDate?: string) {
    try {
      if (fromDate) getIsoWeekday(fromDate);
      if (toDate) getIsoWeekday(toDate);
    } catch {
      throw new BadRequestException({ message: 'Date filters must be valid YYYY-MM-DD calendar dates', fields: { fromDate: 'Use a valid local calendar date in YYYY-MM-DD format.', toDate: 'Use a valid local calendar date in YYYY-MM-DD format.' } });
    }
    if (fromDate && toDate && toDate < fromDate) {
      throw new BadRequestException({ message: 'toDate must be on or after fromDate', fields: { toDate: 'Choose a date on or after fromDate.' } });
    }
  }

  private async getSessionDetail(client: Prisma.TransactionClient | PrismaService, organizationId: string, id: string) {
    const session = await client.classSession.findFirst({ where: { id, organizationId }, include: sessionDetailInclude });
    if (!session) throw new NotFoundException('Class session not found');
    return this.serializeSession(session);
  }

  private async getAttendanceSnapshot(client: Prisma.TransactionClient | PrismaService, organizationId: string, id: string) {
    const session = await client.classSession.findFirst({
      where: { id, organizationId },
      include: {
        classGroup: { select: { id: true, name: true } },
        instructor: { select: { id: true, firstName: true, lastName: true } }
      }
    });
    if (!session) throw new NotFoundException('Class session not found');
    const sheet = await client.attendanceSheet.findFirst({
      where: { organizationId, classSessionId: id },
      include: {
        records: {
          orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }, { id: 'asc' }],
          include: { student: { select: { id: true, firstName: true, lastName: true } } }
        }
      }
    });
    const regularRecords = (sheet?.records ?? []).map((record) => ({
      participantType: 'REGULAR_ENROLLMENT' as const,
      participantKey: 'REGULAR_ENROLLMENT:' + record.enrollmentId,
      id: record.id,
      studentId: record.studentId,
      student: record.student,
      enrollmentId: record.enrollmentId,
      status: record.status,
      arrivalAt: record.arrivalAt
    }));
    const participation = sheet && this.attendanceParticipation ? await this.attendanceParticipation.inspect(client, organizationId, session, sheet) : null;
    const makeUpRecords = (participation?.makeUp ?? []).filter(r => r.active && (sheet?.status === 'SUBMITTED' || participation?.bookings.some(b => b.id === r.bookingId))).map(r => ({
      id: r.id, participantType: 'MAKE_UP_BOOKING' as const, participantKey: 'MAKE_UP_BOOKING:' + r.bookingId,
      studentId: r.studentId, student: r.student, bookingId: r.bookingId, enrollmentId: null, status: r.status, arrivalAt: null
    }));
    const records = [...regularRecords, ...makeUpRecords];
    const marked = records.filter((record) => record.status !== null).length;
    return {
      initialized: Boolean(sheet),
      session: {
        id: session.id,
        organizationId: session.organizationId,
        classGroupId: session.classGroupId,
        classGroup: session.classGroup,
        instructorId: session.instructorId,
        instructor: session.instructor,
        sessionDate: session.sessionDate.toISOString().slice(0, 10),
        startTime: session.startTime,
        endTime: session.endTime,
        timeZone: session.timeZone,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: session.status,
        origin: session.origin,
        recurringScheduleId: session.recurringScheduleId
      },
      sheet: sheet ? {
        id: sheet.id,
        status: sheet.status,
        rosterSnapshottedAt: sheet.rosterSnapshottedAt,
        revision: sheet.revision,
        submittedAt: sheet.submittedAt,
        submittedByActorId: sheet.submittedByActorId
      } : null,
      records,
      rosterVersion: participation?.rosterVersion,
      rosterChanged: sheet?.status === 'DRAFT' && (participation?.rosterChanged ?? false),
      rosterConflicts: sheet?.status === 'DRAFT' ? participation?.conflicts ?? [] : [],
      inactiveMakeUpRecords: participation?.makeUp.filter(r => !r.active) ?? [],
      participationCounts: { regular: regularRecords.length, makeUp: makeUpRecords.length },
      summary: { total: records.length, marked, unmarked: records.length - marked }
    };
  }

  private serializeSession<T extends { sessionDate: Date }>(session: T) {
    const related = session as T & {
      rescheduledFrom?: { sessionDate: Date } | null;
      rescheduledTo?: { sessionDate: Date } | null;
    };
    return {
      ...session,
      sessionDate: session.sessionDate.toISOString().slice(0, 10),
      ...(related.rescheduledFrom !== undefined ? {
        rescheduledFrom: related.rescheduledFrom ? {
          ...related.rescheduledFrom,
          sessionDate: related.rescheduledFrom.sessionDate.toISOString().slice(0, 10)
        } : null
      } : {}),
      ...(related.rescheduledTo !== undefined ? {
        rescheduledTo: related.rescheduledTo ? {
          ...related.rescheduledTo,
          sessionDate: related.rescheduledTo.sessionDate.toISOString().slice(0, 10)
        } : null
      } : {})
    };
  }

  private sessionSnapshot(session: {
    id: string;
    classGroupId: string;
    instructorId: string;
    recurringScheduleId: string | null;
    sessionDate: Date;
    startTime: string;
    endTime: string;
    timeZone: string;
    startsAt: Date;
    endsAt: Date;
    status: string;
    cancellationReason: string | null;
    rescheduledFromSessionId: string | null;
  }) {
    return {
      id: session.id,
      classGroupId: session.classGroupId,
      instructorId: session.instructorId,
      recurringScheduleId: session.recurringScheduleId,
      sessionDate: session.sessionDate.toISOString().slice(0, 10),
      startTime: session.startTime,
      endTime: session.endTime,
      timeZone: session.timeZone,
      startsAt: session.startsAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      status: session.status,
      cancellationReason: session.cancellationReason,
      rescheduledFromSessionId: session.rescheduledFromSessionId
    };
  }

  private async writeHistory(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sessionId: string,
    changeType: 'CREATED' | 'UPDATED' | 'CANCELLED' | 'RESCHEDULED',
    previousValues: Record<string, unknown> | null,
    newValues: Record<string, unknown>
  ) {
    await tx.classSessionHistory.create({
      data: {
        organizationId,
        classSessionId: sessionId,
        changeType,
        previousValues: previousValues ? previousValues as Prisma.InputJsonValue : Prisma.DbNull,
        newValues: newValues as Prisma.InputJsonValue,
        actorId: null
      }
    });
  }

  private resolveSessionInterval(
    date: string,
    startTime: string,
    endTime: string,
    timeZone: string,
    resolution?: AmbiguousTimeResolutionDto
  ) {
    try {
      getIsoWeekday(date);
    } catch {
      throw new BadRequestException({ message: 'Session date must be a valid YYYY-MM-DD calendar date', fields: { sessionDate: 'Enter a valid calendar date.' } });
    }
    if (endTime <= startTime) {
      throw new BadRequestException({ message: 'End time must be after start time', fields: { endTime: 'End time must be later than start time.' } });
    }
    let start: LocalTimeResolution;
    let end: LocalTimeResolution;
    try {
      start = resolveLocalDateTime(date, startTime, timeZone, resolution);
      end = resolveLocalDateTime(date, endTime, timeZone, resolution);
    } catch {
      throw new BadRequestException({ message: 'The timezone or local session time is invalid', fields: { timeZone: 'Use a valid IANA timezone and HH:mm local times.' } });
    }
    const nonexistent = [
      ...(start.kind === 'NONEXISTENT' ? [startTime] : []),
      ...(end.kind === 'NONEXISTENT' ? [endTime] : [])
    ];
    if (nonexistent.length) {
      const fields: Record<string, string> = {};
      if (start.kind === 'NONEXISTENT') fields.startTime = `${date} ${startTime} does not exist in ${timeZone}; choose a valid local time.`;
      if (end.kind === 'NONEXISTENT') fields.endTime = `${date} ${endTime} does not exist in ${timeZone}; choose a valid local time.`;
      throw new BadRequestException({
        message: `The local time ${nonexistent.join(', ')} does not exist on ${date} in ${timeZone}.`,
        fields
      });
    }
    const ambiguous = [
      ...(start.kind === 'AMBIGUOUS' ? [{ time: startTime, result: start }] : []),
      ...(end.kind === 'AMBIGUOUS' ? [{ time: endTime, result: end }] : [])
    ];
    if (ambiguous.length) {
      const detail = ambiguous.map(({ time, result }) => `${time} (${result.earlier.toISOString()} or ${result.later.toISOString()})`).join('; ');
      throw new BadRequestException({
        message: `An explicit earlier or later DST resolution is required for ${date} in ${timeZone}.`,
        fields: { ambiguousTimeResolution: `Choose EARLIER or LATER for ${detail}.` }
      });
    }
    if (start.kind !== 'RESOLVED' || end.kind !== 'RESOLVED') {
      throw new BadRequestException({ message: 'The session local time could not be resolved', fields: { startTime: 'Check the session date and local times.' } });
    }
    if (end.instant.getTime() <= start.instant.getTime()) {
      throw new BadRequestException({ message: 'Resolved end instant must be after the start instant', fields: { endTime: 'Choose an end time that occurs after the start time in the selected timezone.' } });
    }
    return { startsAt: start.instant, endsAt: end.instant };
  }

  private async getOrganizationTimezone(tx: Prisma.TransactionClient, organizationId: string) {
    const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    if (!organization) throw new NotFoundException('Organization not found');
    return organization.timezone;
  }

  private async getActiveGroup(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    const group = await tx.classGroup.findFirst({ where: { id: classGroupId, organizationId }, select: { id: true, name: true, status: true } });
    if (!group) throw new NotFoundException('Class group not found');
    if (group.status !== 'ACTIVE') this.throwInactiveGroup();
    return group;
  }

  private throwInactiveGroup(): never {
    throw new BadRequestException({ message: 'The class group is inactive', fields: { classGroupId: 'Activate the class group before scheduling sessions.' } });
  }

  private throwUnavailableInstructor(): never {
    throw new BadRequestException({ message: 'Instructor is unavailable for session assignment', fields: { instructorId: 'Select an active instructor from this organization.' } });
  }

  private assertScheduled(status: string) {
    if (status !== 'SCHEDULED') {
      throw new BadRequestException({ message: 'Only scheduled sessions can be changed', fields: { status: 'This session is already cancelled or completed.' } });
    }
  }

  private async assertNoAttendanceSheet(tx: Prisma.TransactionClient, organizationId: string, sessionId: string) {
    // Attendance roster initialization must lock this same session row before inserting a sheet.
    // This keeps the read-and-guard below serialized with the future initialization operation.
    const sheet = await tx.attendanceSheet.findFirst({
      where: { organizationId, classSessionId: sessionId },
      select: { id: true }
    });
    if (sheet) {
      throw new ConflictException({
        message: 'This session has an attendance sheet and cannot be changed',
        fields: { sessionId: 'Attendance has been initialized. Session time, cancellation, and rescheduling are locked.' }
      });
    }
  }

  private async assertNoConfirmedMakeUpBookings(tx: Prisma.TransactionClient, organizationId: string, sessionId: string) {
    // Compatible with Stage 7B: the original database intentionally lacks C1 tables.
    // Organization/group/session locks are already held by cancelSession.
    const [schema] = await tx.$queryRaw<Array<{ ready: boolean }>>`SELECT to_regclass('public.make_up_bookings') IS NOT NULL AS ready`;
    if (!schema.ready) return;
    const [result] = await tx.$queryRaw<Array<{ booked: boolean }>>`
      SELECT EXISTS(SELECT 1 FROM make_up_bookings b
        WHERE b.organization_id=${organizationId}::uuid AND b.status='CONFIRMED'
        AND b.occurrence_root_session_id=(SELECT make_up_root_session(s.id,s.organization_id,s.class_group_id)
          FROM class_sessions s WHERE s.id=${sessionId}::uuid AND s.organization_id=${organizationId}::uuid)) AS booked
    `;
    if (result.booked) throw new ConflictException({ reasonCode: 'SESSION_HAS_BOOKINGS', message: 'This class session has confirmed make-up bookings. Resolve those bookings before cancelling the session.' });
  }

  private async lockAttendanceSheetContext(tx: Prisma.TransactionClient, organizationId: string, sessionId: string) {
    // Shared organization -> class-group -> session lock order prevents races with session
    // edits/cancellation/rescheduling and with concurrent attendance operations.
    await this.lockOrganization(tx, organizationId);
    const initial = await tx.classSession.findFirst({ where: { id: sessionId, organizationId }, select: { classGroupId: true } });
    if (!initial) throw new NotFoundException('Class session not found');
    await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
    await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
    await this.lockSessionRow(tx, organizationId, sessionId);
    const sheetRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "attendance_sheets"
      WHERE "organization_id" = ${organizationId}::uuid AND "class_session_id" = ${sessionId}::uuid
      FOR UPDATE
    `;
    if (!sheetRows.length) throw new NotFoundException('Attendance sheet not found for this session');
    const sheet = await tx.attendanceSheet.findFirstOrThrow({ where: { id: sheetRows[0].id, organizationId } });
    return { sheet };
  }

  private async lockSessionRow(tx: Prisma.TransactionClient, organizationId: string, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "class_sessions"
      WHERE "id" = ${id}::uuid AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Class session not found');
    return tx.classSession.findFirstOrThrow({ where: { id, organizationId } });
  }

  private async updateLockedSession(
    tx: Prisma.TransactionClient,
    organizationId: string,
    id: string,
    data: Prisma.ClassSessionUpdateManyMutationInput
  ) {
    const result = await tx.classSession.updateMany({ where: { id, organizationId, status: 'SCHEDULED' }, data });
    if (result.count === 0) {
      const current = await tx.classSession.findFirst({ where: { id, organizationId }, select: { status: true } });
      if (!current) throw new NotFoundException('Class session not found');
      this.assertScheduled(current.status);
    }
    return tx.classSession.findFirstOrThrow({ where: { id, organizationId } });
  }

  private async lockInstructorRows(tx: Prisma.TransactionClient, organizationId: string, instructorIds: string[]) {
    const ids = [...new Set(instructorIds)].sort();
    const statuses = new Map<string, string>();
    for (const instructorId of ids) {
      await this.lockInstructor(tx, organizationId, instructorId);
      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status" FROM "instructors"
        WHERE "id" = ${instructorId}::uuid AND "organization_id" = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (rows[0]) statuses.set(instructorId, rows[0].status);
    }
    return statuses;
  }

  private async assertNoSessionConflict(tx: Prisma.TransactionClient, args: {
    organizationId: string;
    classGroupId: string;
    classGroupName: string;
    instructorId: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    startsAt: Date;
    endsAt: Date;
    excludeSessionId?: string;
    excludeScheduleId?: string;
  }) {
    const dayOfWeek = getIsoWeekday(args.sessionDate);
    const schedules = await tx.recurringSchedule.findMany({
      where: {
        organizationId: args.organizationId,
        dayOfWeek,
        archivedAt: null,
        ...(args.excludeScheduleId ? { id: { not: args.excludeScheduleId } } : {}),
        classGroup: { instructorId: args.instructorId }
      },
      select: { id: true, startTime: true, endTime: true, classGroup: { select: { id: true, name: true } } }
    });
    const scheduleConflict = schedules.find((schedule) =>
      args.startTime < schedule.endTime && schedule.startTime < args.endTime
    );
    if (scheduleConflict) {
      throw new BadRequestException({
        message: `The instructor has a recurring schedule conflict with "${scheduleConflict.classGroup.name}" on ${args.sessionDate}.`,
        fields: { instructorId: `Overlaps ${scheduleConflict.startTime}–${scheduleConflict.endTime} with class group "${scheduleConflict.classGroup.name}" (schedule ${scheduleConflict.id}).` }
      });
    }
    const sessionConflict = await tx.classSession.findFirst({
      where: {
        organizationId: args.organizationId,
        instructorId: args.instructorId,
        status: 'SCHEDULED',
        startsAt: { lt: args.endsAt },
        endsAt: { gt: args.startsAt },
        ...(args.excludeSessionId ? { id: { not: args.excludeSessionId } } : {})
      },
      select: { id: true, startTime: true, endTime: true, sessionDate: true, classGroup: { select: { id: true, name: true } } }
    });
    if (sessionConflict) {
      throw new BadRequestException({
        message: `The instructor already has a scheduled session that overlaps ${args.sessionDate}.`,
        fields: { instructorId: `Overlaps ${sessionConflict.startTime}–${sessionConflict.endTime} on ${sessionConflict.sessionDate.toISOString().slice(0, 10)} with class group "${sessionConflict.classGroup.name}" (session ${sessionConflict.id}).` }
      });
    }
  }

  private async lockOrganization(tx: Prisma.TransactionClient, organizationId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Organization not found');
  }

  private async lockClassGroupSchedule(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'class-group:' + classGroupId})) IS NULL`;
  }

  private async lockClassGroupRow(tx: Prisma.TransactionClient, organizationId: string, classGroupId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "class_groups"
      WHERE "id" = ${classGroupId}::uuid AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Class group not found');
  }

  private async lockInstructor(tx: Prisma.TransactionClient, organizationId: string, instructorId: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${'instructor:' + instructorId})) IS NULL`;
  }
}
