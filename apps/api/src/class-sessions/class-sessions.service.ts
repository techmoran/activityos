import { assertOpenDate } from '../billing/billing-calendar';
import { authenticatedWorkspace,requestIdentity } from '../identity/request-context';
import {AttendanceCreditService} from '../attendance/attendance-credit.service';
import {requireSectionWrites} from '../sections/sections.service';
import { SchedulingSafetyService, schedulingTransaction, safetyEnabled } from '../class-groups/scheduling-safety.service';
import { AttendanceParticipationService } from '../attendance/attendance-participation.service';
import { BookingCancellationService } from '../bookings/booking-cancellation.service';
import { MaterializeOccurrenceDto } from './dto/materialize-occurrence.dto';
import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException, Optional } from '@nestjs/common';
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
  getCalendarDates,
  getIsoWeekday,
  intervalsOverlap,
  LocalTimeResolution,
  resolveLocalDateTime,
  SessionDateRangeError
} from './session-time';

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
  recurringSchedule: { select: { managed:true, id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } },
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
    @Optional() private readonly attendanceParticipation?: AttendanceParticipationService,
    @Optional() private readonly schedulingSafety?: SchedulingSafetyService,
    @Optional() private readonly attendanceCredit?: AttendanceCreditService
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
          recurringSchedule: { select: { managed: true, id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } }
        }
      }),
      this.prisma.classSession.count({ where })
    ]);
    return {
      data: rows.map((row) => this.serializeSession(row)),
      meta: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) }
    };
  }

  async listCalendar(query: ClassSessionsCalendarDto, maxDays = 7) {
    const organizationId = await this.demoOrganization.getId();
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    if (!organization) throw new NotFoundException('Organization not found');
    const dates = (() => {
      try { return getCalendarDates(query.fromDate, query.toDate, organization.timezone, maxDays); }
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
          recurringSchedule: { select: { managed: true, id: true, dayOfWeek: true, startTime: true, endTime: true, archivedAt: true } }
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
      .filter((session) => (!query.instructorId || session.instructorId === query.instructorId) && (!query.status || session.status === query.status))
      .map(({ sourceOccurrenceDate, ...session }) => ({ ...this.serializeSession(session), sourceOccurrenceDate: sourceOccurrenceDate?.toISOString().slice(0, 10) ?? null, entryType: 'PERSISTED' as const }));

    const projected = (!query.status || query.status === 'SCHEDULED') ? resolutions
      .flatMap((resolution) => resolution.resolvedOccurrences)
      .filter((occurrence) => !existingOccurrences.has(`${occurrence.scheduleId}:${occurrence.localDate}`))
      .filter((occurrence) => !query.instructorId || occurrence.instructorId === query.instructorId)
      .map((occurrence) => ({
        id: `projection:${occurrence.scheduleId}:${occurrence.localDate}`,
        entryType: 'PROJECTED' as const, attendanceSectionId:occurrence.attendanceSectionId,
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
        ...(occurrence.location ? {location: occurrence.location} : {}),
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
    const sectionEntries=entries.filter(e=>'attendanceSectionId' in e && !!e.attendanceSectionId);
    if(sectionEntries.length){const sections=await this.prisma.attendanceSection.findMany({where:{id:{in:sectionEntries.map(e=>('attendanceSectionId' in e?e.attendanceSectionId:null) as string)}},select:{id:true,name:true}});for(const e of sectionEntries){const sid=('attendanceSectionId' in e?e.attendanceSectionId:null) as string;const [count]=e.entryType==='PERSISTED'?await this.prisma.$queryRaw<Array<{n:number}>>`SELECT make_up_occupied_seats(${organizationId}::uuid,${e.classGroupId}::uuid,make_up_root_session(${e.id}::uuid,${organizationId}::uuid,${e.classGroupId}::uuid),${new Date(e.startsAt)})::int n`:await this.prisma.$queryRaw<Array<{n:number}>>`SELECT count(*)::int n FROM regular_participation(${organizationId}::uuid,${e.classGroupId}::uuid,${sid}::uuid,${new Date(e.startsAt)})`;Object.assign(e,{attendanceSectionName:sections.find(s=>s.id===sid)?.name,expectedStudentCount:count.n});}}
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
      await this.assertInstructorAttendance(tx,organizationId,id);

      const existingSheet = await tx.attendanceSheet.findFirst({ where: { organizationId, classSessionId: id } });
      if (existingSheet) {
        if (session.status !== 'CANCELLED' && this.attendanceParticipation && existingSheet.status === 'DRAFT') await this.attendanceParticipation.synchronize(tx, organizationId, session, existingSheet, authorized);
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
      const eligible = await this.attendanceRosterResolver.resolve(tx, organizationId, session.classGroupId, session.startsAt, session.id);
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
        data: { organizationId, attendanceSheetId: sheet.id, eventType: 'ROSTER_INITIALIZED', actorId: requestIdentity.getStore()?.instructorId?requestIdentity.getStore()!.accountId!:null }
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

      if(this.attendanceCredit&&authorized&&(dto.expectedRevision===undefined||!dto.rosterVersion))throw new ConflictException('Refresh attendance before saving to obtain a current revision and roster token.');
      const recordsById = new Map(currentRecords.map((record) => [record.id, record]));
      let changedCount = participation ? await this.attendanceParticipation!.update(tx, organizationId, sheet, participation, makeUpUpdates) : 0;
      for (const item of sortedUpdates) {
        const current = recordsById.get(item.recordId)!;
        if (current.status === item.status) continue;
        await tx.attendanceRecord.update({
          where: { id: item.recordId },
          data: { status: item.status, ...(item.status === 'LATE' ? {} : { arrivalAt: null }) }
        });
        let actionEvent:{id:string};
        if(this.attendanceCredit){
          const [event]=await tx.$queryRaw<Array<{id:string}>>`INSERT INTO attendance_events(id,organization_id,attendance_sheet_id,attendance_record_id,event_type,previous_status,new_status,actor_id,occurred_at)
           VALUES(gen_random_uuid(),${organizationId}::uuid,${sheet.id}::uuid,${item.recordId}::uuid,${current.status===null?'MARKED':'CORRECTED'}::"AttendanceEventType",${current.status}::"AttendanceStatus",${item.status}::"AttendanceStatus",${requestIdentity.getStore()?.instructorId?requestIdentity.getStore()!.accountId!:null}::uuid,clock_timestamp()) RETURNING id`;
          actionEvent=event;
        }else{
        actionEvent = await tx.attendanceEvent.create({
          data: {
            organizationId,
            attendanceSheetId: sheet.id,
            attendanceRecordId: item.recordId,
            eventType: current.status === null ? 'MARKED' : 'CORRECTED',
            previousStatus: current.status,
            newStatus: item.status,
            actorId: requestIdentity.getStore()?.instructorId?requestIdentity.getStore()!.accountId!:null
          }
        });
        }
        if(this.attendanceCredit)await this.attendanceCredit.apply(tx,organizationId,item.recordId,actionEvent.id,authorized);
        changedCount += 1;
      }
      if (changedCount) {
        await tx.attendanceSheet.update({ where: { id: sheet.id }, data: { revision: { increment: 1 } } });
      }
      return { data: await this.getAttendanceSnapshot(tx, organizationId, id), changedCount };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async reconcileAttendanceCredits(id:string,dto:UpdateAttendanceDto,authorized=false){
    if(!authorized)throw new ForbiddenException('Make-up reconciliation requires explicitly enabled local development administration.');
    if(new Set(dto.updates.map(u=>u.recordId)).size!==dto.updates.length||dto.updates.some(u=>u.status!=='ABSENT'))throw new BadRequestException('Select distinct saved Absent records. Reconciliation never changes attendance.');
    const org=await this.demoOrganization.getId();return this.prisma.$transaction(async tx=>{
      const{sheet}=await this.lockAttendanceSheetContext(tx,org,id);
      if(dto.expectedRevision!==sheet.revision||!dto.rosterVersion)throw new ConflictException('Attendance changed. Refresh before reconciling this saved absence.');
      const session=await tx.classSession.findFirstOrThrow({where:{id,organizationId:org}});const state=await this.attendanceParticipation!.inspect(tx,org,session,sheet);
      if(state.conflicts.length||(sheet.status==='DRAFT'&&state.rosterChanged))throw new ConflictException('The saved regular cohort changed. Refresh and reconcile the roster before evaluating credits.');
      if(dto.rosterVersion!==state.rosterVersion)throw new ConflictException('The roster changed. Refresh before reconciling.');
      for(const u of dto.updates){const record=await tx.attendanceRecord.findFirst({where:{id:u.recordId,organizationId:org,attendanceSheetId:sheet.id,status:'ABSENT'}});if(!record)throw new ConflictException('Select an existing Absent regular attendance record from this sheet.');await this.attendanceCredit!.apply(tx,org,record.id,null,authorized,true);}
      return{data:await this.getAttendanceSnapshot(tx,org,id)};
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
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
      if(authorized)await tx.$executeRaw`SELECT set_config('activityos.attendance_credit_authorized','on',true)`;
      const submittedAt = new Date();
      await tx.attendanceSheet.update({
        where: { id: sheet.id },
        data: { status: 'SUBMITTED', submittedAt, submittedByActorId: requestIdentity.getStore()?.instructorId?requestIdentity.getStore()!.accountId!:null, revision: { increment: 1 } }
      });
      await tx.attendanceEvent.create({
        data: { organizationId, attendanceSheetId: sheet.id, eventType: 'ROSTER_SUBMITTED', actorId: requestIdentity.getStore()?.instructorId?requestIdentity.getStore()!.accountId!:null }
      });
      return { data: await this.getAttendanceSnapshot(tx, organizationId, id), submitted: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async createOneTime(dto: CreateClassSessionDto) {
    if(dto.attendanceSectionId!==undefined)requireSectionWrites();
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.sessionDate].filter((value): value is string => !!value), async (tx) => {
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
      await assertOpenDate(tx, organizationId, interval.startsAt);
      await this.assertNoSessionConflict(tx, {
        organizationId, classGroupId: group.id, classGroupName: group.name,
        instructorId: dto.instructorId, sessionDate: dto.sessionDate,
        startTime: dto.startTime, endTime: dto.endTime,
        startsAt: interval.startsAt, endsAt: interval.endsAt
      });

      const created = await tx.classSession.create({
        data: {
          organizationId, acceptMakeUpBookings:dto.acceptMakeUpBookings??(await tx.organization.findUniqueOrThrow({where:{id:organizationId},select:{acceptMakeUpBookingsByDefault:true}})).acceptMakeUpBookingsByDefault, classGroupId: group.id, instructorId: dto.instructorId, attendanceSectionId:dto.attendanceSectionId, location:dto.location?.trim()||null, capacityLimit:dto.capacityLimit,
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
    if(dto.attendanceSectionId!==undefined)requireSectionWrites();
    if (!Object.keys(dto).some((key) => key !== 'ambiguousTimeResolution')) {
      throw new BadRequestException({ message: 'Provide at least one session field to update', fields: { session: 'No editable fields were provided.' } });
    }
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.sessionDate].filter((value): value is string => !!value), async (tx) => {
      await this.lockOrganization(tx, organizationId);
      const initial = await tx.classSession.findFirst({ where: { id, organizationId }, select: { classGroupId: true } });
      if (!initial) throw new NotFoundException('Class session not found');
      await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
      await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
      const session = await this.lockSessionRow(tx, organizationId, id);
      this.assertScheduled(session.status);
      if(dto.attendanceSectionId!==undefined&&dto.attendanceSectionId!==session.attendanceSectionId){
        const [evidence]=await tx.$queryRaw<Array<{protected:boolean}>>`SELECT EXISTS(SELECT FROM attendance_sheets WHERE organization_id=${organizationId}::uuid AND class_session_id=${id}::uuid) OR EXISTS(SELECT FROM absence_requests WHERE organization_id=${organizationId}::uuid AND resolved_session_id=${id}::uuid) OR EXISTS(SELECT FROM make_up_bookings WHERE organization_id=${organizationId}::uuid AND (confirmed_session_id=${id}::uuid OR occurrence_root_session_id=${id}::uuid)) AS protected`;
        if(evidence.protected)throw new ConflictException({reasonCode:'SECTION_HISTORY_PROTECTED',message:'Saved attendance, absences or bookings retain this section identity. Review the saved participation instead of reclassifying it.'});
        if(dto.attendanceSectionId&&!await tx.attendanceSection.findFirst({where:{id:dto.attendanceSectionId,organizationId,classGroupId:session.classGroupId},select:{id:true}}))throw new BadRequestException('Select a section in this Class Group.');
      }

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
      if (session.recurringScheduleId && (
        date !== session.sessionDate.toISOString().slice(0, 10) ||
        startTime !== session.startTime ||
        endTime !== session.endTime ||
        (dto.location !== undefined && (dto.location?.trim() || null) !== session.location) ||
        (dto.capacityLimit !== undefined && dto.capacityLimit !== session.capacityLimit) ||
        (dto.acceptMakeUpBookings === false && session.acceptMakeUpBookings)
      )) {
        await this.assertNoConfirmedMakeUpBookings(tx, organizationId, id);
      }
      let startsAt = session.startsAt;
      let endsAt = session.endsAt;
      const timeChanged = dto.sessionDate !== undefined || dto.startTime !== undefined || dto.endTime !== undefined;
      if (timeChanged) {
        const interval = this.resolveSessionInterval(date, startTime, endTime, session.timeZone, dto.ambiguousTimeResolution);
        startsAt = interval.startsAt;
        endsAt = interval.endsAt;
      }
      if (timeChanged) await assertOpenDate(tx, organizationId, startsAt);
      await this.assertNoSessionConflict(tx, {
        organizationId, classGroupId: group.id, classGroupName: group.name,
        instructorId: nextInstructorId, sessionDate: date, startTime, endTime, startsAt, endsAt,
        excludeSessionId: session.id, excludeScheduleId: session.recurringScheduleId ?? undefined
      });
      const updated = await this.updateLockedSession(tx, organizationId, session.id, {
          ...(session.recurringScheduleId?{seriesException:true}:{}),
          ...(dto.acceptMakeUpBookings !== undefined ? {acceptMakeUpBookings:dto.acceptMakeUpBookings}:{}),
          ...(dto.attendanceSectionId !== undefined ? { attendanceSectionId:dto.attendanceSectionId } : {}),
          ...(dto.location!==undefined?{location:dto.location?.trim()||null}:{}),
          ...(dto.capacityLimit!==undefined?{capacityLimit:dto.capacityLimit}:{}),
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
    if(process.env.NODE_ENV==='production'&&!authenticatedWorkspace())throw new ForbiddenException({reasonCode:'BOOKING_ADMIN_AUTHORIZATION_REQUIRED',message:'Session cancellation requires authenticated administration in production.'});
    const organizationId = await this.demoOrganization.getId();
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [], async (tx) => {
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
      // Future draft marks remain provisional. Authorized notice-source school
      // cancellation retains them read-only; submitted sheets keep the old guard.
      const [noticeSchema]=await tx.$queryRaw<Array<{ready:boolean}>>`SELECT to_regclass('public.notice_credit_evidence') IS NOT NULL ready`;
      let blankNoticeSource=false;
      if(noticeSchema.ready&&providerBookingCancellationAuthorized){const [state]=await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT
       s.starts_at>credit_command_now() AND EXISTS(SELECT FROM make_up_credits c JOIN absence_requests a ON a.id=c.absence_request_id WHERE c.organization_id=${organizationId}::uuid AND c.issuance_basis='NOTICE_REPORTED' AND notice_source_root(a)=make_up_root_session(s.id,s.organization_id,s.class_group_id))
       AND NOT EXISTS(SELECT FROM attendance_sheets sh WHERE sh.class_session_id=s.id AND sh.status='SUBMITTED')
 allowed
       FROM class_sessions s WHERE s.id=${id}::uuid AND s.organization_id=${organizationId}::uuid`;blankNoticeSource=state.allowed;}
      if(!blankNoticeSource)await this.assertNoAttendanceSheet(tx, organizationId, id);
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
    return schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.sessionDate].filter((value): value is string => !!value), async (tx) => {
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
      await assertOpenDate(tx, organizationId, interval.startsAt);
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
          location:original.location,capacityLimit:original.capacityLimit,acceptMakeUpBookings:original.acceptMakeUpBookings,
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
        return await schedulingTransaction(this.prisma, this.schedulingSafety, organizationId, [dto.sourceOccurrenceDate].filter((value): value is string => !!value), async (tx) => {
          return this.materializeWithin(tx,organizationId,classGroupId,scheduleId,dto);
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000, passThroughRaces: true });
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

  async materializeWithin(tx:Prisma.TransactionClient,organizationId:string,classGroupId:string,scheduleId:string,dto:MaterializeOccurrenceDto){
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
          if (resolution.holidaySuppressedOccurrences?.some(item => item.scheduleId === scheduleId)) {
            this.materializationConflict('HOLIDAY_CLOSURE', 'The organization is closed on this occurrence date.');
          }
          if (matches.length !== 1) {
            const paused = resolution.pauseSuppressedOccurrences.some((item) => item.scheduleId === scheduleId && item.localDate === dto.sourceOccurrenceDate);
            const diagnostic = resolution.diagnostics.find((item) => item.scheduleId === scheduleId);
            this.materializationConflict(paused ? 'PAUSED' : diagnostic?.reasonCode ?? 'OCCURRENCE_NOT_RESOLVABLE', paused ? 'This recurring date is paused. Refresh the calendar.' : diagnostic?.message ?? 'This date no longer resolves to exactly one recurring occurrence. Refresh its schedule details.');
          }
          const occurrence = matches[0];
          if (occurrence.scheduleVersionId !== dto.expectedScheduleVersionId || occurrence.timezoneVersionId !== dto.expectedTimezoneVersionId || occurrence.instructorAssignmentId !== (dto.expectedInstructorAssignmentId??null)) {
            this.materializationConflict('STALE_PROJECTION', 'The recurrence version, timezone or instructor assignment changed. Refresh the calendar and confirm the updated occurrence.');
          }
          const instructors = await this.lockInstructorRows(tx, organizationId, [occurrence.instructorId]);
          if (instructors.get(occurrence.instructorId) !== 'ACTIVE') this.materializationConflict('INACTIVE_ASSIGNED_INSTRUCTOR', 'The effective instructor is no longer active. Refresh the calendar.');
          await this.assertNoMaterializationConflict(tx, organizationId, occurrence);
          const versionSettings=(await tx.recurringScheduleVersion.findUniqueOrThrow({where:{id:occurrence.scheduleVersionId,organizationId},select:{sessionSettings:true}})).sessionSettings as {location?:string;capacityLimit?:number|null;acceptMakeUpBookings?:boolean};
          const created = await tx.classSession.create({ data: {
            location:versionSettings.location??null,capacityLimit:versionSettings.capacityLimit??null,
            organizationId, acceptMakeUpBookings:versionSettings.acceptMakeUpBookings??(await tx.organization.findUniqueOrThrow({where:{id:organizationId},select:{acceptMakeUpBookingsByDefault:true}})).acceptMakeUpBookingsByDefault, classGroupId, recurringScheduleId: scheduleId,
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

  /** Retired at the service boundary: reject before organization reads or mirror writes. */
  async generateFromSchedule(_classGroupId: string, _scheduleId: string, _dto: GenerateClassSessionsDto): Promise<never> {
    throw new GoneException({
      reasonCode: 'LEGACY_SESSION_GENERATION_DISABLED',
      message: 'Bulk session generation is temporarily unavailable while scheduling is being improved. Existing classes and calendar sessions remain available.'
    });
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
    return {...this.serializeSession(session),...(session.attendanceSectionId?{attendanceSectionName:(await client.attendanceSection.findUnique({where:{id:session.attendanceSectionId,organizationId},select:{name:true}}))?.name}:{} )};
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
    await this.assertInstructorAttendance(client,organizationId,id);
    const sheet = await client.attendanceSheet.findFirst({
      where: { organizationId, classSessionId: id },
      include: {
        records: {
          orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }, { id: 'asc' }],
          include: { student: { select: { id: true, firstName: true, lastName: true } } }
        }
      }
    });
    const creditStatuses=this.attendanceCredit?new Map(await Promise.all((sheet?.records??[]).map(async r=>[r.id,await this.attendanceCredit!.status(client as Prisma.TransactionClient,organizationId,r.id)]as const))):null;
    const regularRecords = (sheet?.records ?? []).map((record) => ({
      ...(creditStatuses?{makeUpCredit:creditStatuses.get(record.id)}:{}),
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
    const records = [...regularRecords.map(r=>({...r,regularMakeUpBookingId:participation?.bookings.find(b=>b.studentId===r.studentId&&b.regularEnrollmentId===r.enrollmentId)?.id??null})), ...makeUpRecords];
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
        recurringScheduleId: session.recurringScheduleId,
        ...(session.attendanceSectionId?{attendanceSectionId:session.attendanceSectionId,attendanceSectionName:(await client.attendanceSection.findUnique({where:{id:session.attendanceSectionId,organizationId},select:{name:true}}))?.name}:{})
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
      participationCounts: { regular: regularRecords.length, makeUp: makeUpRecords.length,regularSeatMakeUp:participation?.bookings.filter(b=>b.regularEnrollmentId).length??0 },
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
    attendanceSectionId?:string|null;
    acceptMakeUpBookings?:boolean;
    location?:string|null; capacityLimit?:number|null;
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
      ...(session.attendanceSectionId?{attendanceSectionId:session.attendanceSectionId}:{}),
      acceptMakeUpBookings:session.acceptMakeUpBookings??false,
      ...(session.location?{location:session.location}:{}),...(session.capacityLimit?{capacityLimit:session.capacityLimit}:{}),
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
    if (result.booked) throw new ConflictException({ reasonCode: 'SESSION_HAS_BOOKINGS', message: 'This class session has confirmed make-up bookings. Resolve those bookings before changing or cancelling the session.' });
  }

  private async assertInstructorAttendance(tx:Prisma.TransactionClient|PrismaService,org:string,id:string){
    const c=requestIdentity.getStore();if(!c?.instructorId)return;
    const [allowed]=await tx.$queryRaw<Array<{ok:boolean}>>`SELECT EXISTS(SELECT FROM class_sessions s JOIN staff_instructor_accounts b ON b.organization_id=s.organization_id AND b.instructor_id=s.instructor_id JOIN instructors i ON i.id=b.instructor_id AND i.organization_id=b.organization_id JOIN organization_memberships m ON m.organization_id=b.organization_id AND m.account_id=b.account_id WHERE s.id=${id}::uuid AND s.organization_id=${org}::uuid AND b.account_id=${c.accountId}::uuid AND b.instructor_id=${c.instructorId}::uuid AND i.status='ACTIVE' AND m.revoked_at IS NULL AND EXISTS(SELECT FROM organization_role_assignments r WHERE r.organization_id=m.organization_id AND r.account_id=m.account_id AND r.role='INSTRUCTOR')) ok`;
    if(!allowed?.ok)throw new NotFoundException('Assigned class not found or instructor access has changed.');
  }

  private async lockAttendanceSheetContext(tx: Prisma.TransactionClient, organizationId: string, sessionId: string) {
    // Shared organization -> class-group -> session lock order prevents races with session
    // edits/cancellation/rescheduling and with concurrent attendance operations.
    await this.lockOrganization(tx, organizationId);
    const initial = await tx.classSession.findFirst({ where: { id: sessionId, organizationId }, select: { classGroupId: true } });
    if (!initial) throw new NotFoundException('Class session not found');
    await this.lockClassGroupSchedule(tx, organizationId, initial.classGroupId);
    await this.lockClassGroupRow(tx, organizationId, initial.classGroupId);
    const session=await this.lockSessionRow(tx, organizationId, sessionId);
    await this.assertInstructorAttendance(tx,organizationId,sessionId);
    if(session.status==='CANCELLED')throw new ConflictException({reasonCode:'SESSION_CANCELLED',message:'Cancelled session attendance remains read-only.'});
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
    if (!(this.schedulingSafety && safetyEnabled())) {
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
