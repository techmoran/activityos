import { localDate } from '../billing/billing-calendar';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AmbiguousTimeResolution, Prisma, RecurrenceAnchorProvenance, RecurrenceFrequency, RecurrencePattern, RecurrenceVersionProvenance, TimezoneVersionProvenance } from '@prisma/client';
import { DemoOrganizationService } from '../common/demo-organization.service';
import { PrismaService } from '../prisma/prisma.service';
import { getCalendarDates, isValidIanaTimezone } from '../class-sessions/session-time';
import { calculateOccurrences, OccurrenceResult, RecurrenceDefinition } from './recurrence-calculator';

export type OccurrenceDiagnosticCode =
  | 'NO_EFFECTIVE_SCHEDULE_VERSION'
  | 'AMBIGUOUS_SCHEDULE_VERSION'
  | 'INVALID_RECURRENCE_CONFIGURATION'
  | 'NO_EFFECTIVE_TIMEZONE_VERSION'
  | 'INVALID_TIMEZONE_IDENTIFIER'
  | 'AMBIGUOUS_TIMEZONE_VERSION'
  | 'DST_GAP'
  | 'PAUSED'
  | 'NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT'
  | 'AMBIGUOUS_INSTRUCTOR_ASSIGNMENT'
  | 'CROSS_ORGANIZATION_INSTRUCTOR_ASSIGNMENT'
  | 'INACTIVE_ASSIGNED_INSTRUCTOR'
  | 'OVERLAPPING_OCCURRENCES'
  | 'INVALID_PAUSE_CONFIGURATION';

export interface OccurrenceDiagnostic {
  reasonCode: OccurrenceDiagnosticCode;
  message: string;
  organizationId: string;
  classGroupId: string;
  scheduleId?: string;
  scheduleVersionId?: string;
  timezoneVersionIds?: string[];
  instructorAssignmentIds?: string[];
  occurrenceDate?: string;
  occurrenceKey?: string;
  relatedOccurrenceKeys?: string[];
  conflictKind?: 'CLASS_GROUP' | 'INSTRUCTOR';
  rangeStart?: string;
  rangeEnd?: string;
}

interface OccurrenceRuleMetadata {
  frequency: RecurrenceFrequency;
  pattern: RecurrencePattern;
  interval: number;
  anchorLocalDate: string;
  anchorProvenance: RecurrenceAnchorProvenance;
  recurrenceProvenance: RecurrenceVersionProvenance;
}

interface OccurrenceBase extends OccurrenceRuleMetadata {
  location?: string;
  attendanceSectionId?:string|null;
  occurrenceKey: string;
  organizationId: string;
  classGroupId: string;
  classGroupName: string;
  scheduleId: string;
  scheduleVersionId: string;
  localDate: string;
  localStartTime: string;
  localEndTime: string;
}

export interface ResolvedOccurrence extends OccurrenceBase {
  timezone: string;
  timezoneVersionId: string;
  timezoneProvenance: TimezoneVersionProvenance;
  startsAt: string;
  endsAt: string;
  ambiguous: boolean;
  ambiguousTimeResolution: AmbiguousTimeResolution | null;
  instructorAssignmentId: string | null;
  instructorAssignmentProvenance: RecurrenceVersionProvenance;
  instructorId: string;
  instructorName: string;
  instructorFirstName: string;
  instructorLastName: string;
}

export interface PauseSuppressedOccurrence extends OccurrenceBase {
  reasonCode: 'PAUSED';
  pauseId: string;
  pauseStartsOn: string;
  pauseEndsBefore: string | null;
  timezone: string | null;
  timezoneVersionId: string | null;
  instructorAssignmentId: string | null;
  instructorId: string | null;
}

export interface UnresolvedOccurrence extends OccurrenceBase {
  reasonCodes: OccurrenceDiagnosticCode[];
  timezone?: string;
  timezoneVersionId?: string;
  startsAt?: string;
  endsAt?: string;
  ambiguous?: boolean;
  ambiguousTimeResolution?: AmbiguousTimeResolution | null;
  instructorAssignmentId?: string | null;
  instructorId?: string;
  candidateTimezoneVersionIds?: string[];
  candidateInstructorAssignmentIds?: string[];
}

export interface OccurrenceResolution {
  organizationId: string;
  classGroupId: string;
  fromDate: string;
  toDate: string;
  resolvedOccurrences: ResolvedOccurrence[];
  pauseSuppressedOccurrences: PauseSuppressedOccurrence[];
  unresolvedOccurrences: UnresolvedOccurrence[];
  holidaySuppressedOccurrences?: Array<OccurrenceBase & { startsAt: string; closure: string }>;
  diagnostics: OccurrenceDiagnostic[];
}

type ResolverData = {
  holidays?: { timezone: string; closures: Array<{ name: string; startsOn: Date; endsOn: Date }> };
  group: { id: string; name: string; organizationId: string };
  schedules: Array<{
    id: string; classGroupId: string; attendanceSectionId?:string|null;
    versions: Array<{
      sessionSettings?: Prisma.JsonValue;
      id: string; timezoneVersionId: string; effectiveFrom: Date; effectiveTo: Date | null;
      anchorLocalDate: Date; anchorProvenance: RecurrenceAnchorProvenance; provenance: RecurrenceVersionProvenance;
      frequency: RecurrenceFrequency; interval: number; pattern: RecurrencePattern; weekdayMask: number | null;
      dayOfMonth: number | null; ordinal: number | null; weekday: number | null; startTime: string; endTime: string;
      ambiguousTimeResolution: AmbiguousTimeResolution; timezoneVersion: { id: string; timezone: string; effectiveFrom: Date; effectiveTo: Date | null; provenance: TimezoneVersionProvenance };
    }>;
    pauses: Array<{ id: string; startsOn: Date; endsBefore: Date | null }>;
  }>;
  timezones: Array<{ id: string; timezone: string; effectiveFrom: Date; effectiveTo: Date | null; provenance: TimezoneVersionProvenance }>;
  assignments: Array<{
    id: string | null; instructorId: string; effectiveFrom: Date; effectiveTo: Date | null; provenance: RecurrenceVersionProvenance;
    instructor: { id: string; organizationId: string; firstName: string; lastName: string; status: 'ACTIVE' | 'INACTIVE' };
  }>;
};

interface TemporalCandidate {
  occurrence: UnresolvedOccurrence;
  instructorAssignment?: ResolverData['assignments'][number];
  overlapKeys: Set<string>;
  overlapKinds: Set<'CLASS_GROUP' | 'INSTRUCTOR'>;
}

type TimezoneResolution = {
  timezoneVersion?: ResolverData['timezones'][number];
  occurrence?: OccurrenceResult['occurrences'][number];
  candidateIds: string[];
  reasonCode?: 'NO_EFFECTIVE_TIMEZONE_VERSION' | 'INVALID_TIMEZONE_IDENTIFIER' | 'AMBIGUOUS_TIMEZONE_VERSION' | 'DST_GAP';
};

function dateOnly(value: Date): string { return value.toISOString().slice(0, 10); }

function isInHalfOpenDateRange(date: string, from: Date, to: Date | null): boolean {
  const fromDate = dateOnly(from);
  const toDate = to ? dateOnly(to) : null;
  return date >= fromDate && (toDate === null || date < toDate);
}

function isInHalfOpenInstantRange(instant: Date, from: Date, to: Date | null): boolean {
  return instant.getTime() >= from.getTime() && (to === null || instant.getTime() < to.getTime());
}

function toRule(version: ResolverData['schedules'][number]['versions'][number]): RecurrenceDefinition {
  return {
    frequency: version.frequency,
    pattern: version.pattern,
    interval: version.interval,
    weekdayMask: version.weekdayMask,
    dayOfMonth: version.dayOfMonth,
    ordinal: version.ordinal,
    weekday: version.weekday,
    anchorLocalDate: dateOnly(version.anchorLocalDate),
    effectiveFrom: dateOnly(version.effectiveFrom),
    effectiveTo: version.effectiveTo ? dateOnly(version.effectiveTo) : null,
    startTime: version.startTime,
    endTime: version.endTime,
    ambiguousTimeResolution: version.ambiguousTimeResolution
  };
}

@Injectable()
export class OccurrenceResolverService {
  constructor(private readonly prisma: PrismaService, private readonly demoOrganization: DemoOrganizationService) {}

  async resolveOccurrences(classGroupId: string, fromDate: string, toDate: string): Promise<OccurrenceResolution> {
    const results = await this.resolveOccurrencesBatch([classGroupId], fromDate, toDate);
    if (!results.length) throw new NotFoundException('Class group not found');
    return results[0];
  }

  async resolveOccurrencesBatch(classGroupIds: string[], fromDate: string, toDate: string): Promise<OccurrenceResolution[]> {
    this.validateRange(fromDate, toDate);
    const organizationId = await this.demoOrganization.getId();
    const snapshots = await this.loadReadOnlySnapshot(organizationId, classGroupIds);
    return snapshots.map((data) => this.resolveLoadedOccurrences(organizationId, fromDate, toDate, data));
  }

  private resolveLoadedOccurrences(organizationId: string, fromDate: string, toDate: string, data: ResolverData): OccurrenceResolution {
    const classGroupId = data.group.id;
    const result: OccurrenceResolution = {
      organizationId, classGroupId, fromDate, toDate,
      resolvedOccurrences: [], pauseSuppressedOccurrences: [], unresolvedOccurrences: [], diagnostics: []
    };
    const dates = getCalendarDates(fromDate, toDate, 'UTC', 56);
    const candidates: TemporalCandidate[] = [];

    for (const schedule of data.schedules) {
      const baseDates = new Map<string, OccurrenceResult['occurrences'][number]>();
      for (const version of schedule.versions) {
        const rule = toRule(version);
        try {
          const projected = calculateOccurrences(rule, fromDate, toDate, 'UTC');
          for (const occurrence of projected.occurrences) {
            baseDates.set(`${version.id}:${occurrence.date}`, occurrence);
          }
        } catch (error) {
          this.addDiagnostic(result, {
            reasonCode: 'INVALID_RECURRENCE_CONFIGURATION', message: error instanceof Error ? error.message : 'The recurrence rule is invalid.',
            organizationId, classGroupId, scheduleId: schedule.id, scheduleVersionId: version.id,
            rangeStart: fromDate, rangeEnd: toDate
          });
        }
      }

      const versionGapDates: string[] = [];
      for (const date of dates) {
        const activeVersions = schedule.versions.filter((version) => isInHalfOpenDateRange(date, version.effectiveFrom, version.effectiveTo));
        if (activeVersions.length === 0) {
          versionGapDates.push(date);
          continue;
        }
        if (activeVersions.length > 1) {
          this.addDiagnostic(result, {
            reasonCode: 'AMBIGUOUS_SCHEDULE_VERSION', message: 'More than one recurrence version is effective on this local date.',
            organizationId, classGroupId, scheduleId: schedule.id, occurrenceDate: date,
            scheduleVersionId: activeVersions[0].id
          });
          continue;
        }
        const version = activeVersions[0];
        const baseOccurrence = baseDates.get(`${version.id}:${date}`);
        if (!baseOccurrence) continue;
        const rule = toRule(version);
        const occurrenceKey = `${schedule.id}:${version.id}:${date}`;
        const settings = version.sessionSettings as {instructorId?: string; location?: string} | null | undefined;
        const common: OccurrenceBase = {attendanceSectionId:schedule.attendanceSectionId,
          ...(settings?.location ? {location: settings.location} : {}),
          occurrenceKey, organizationId, classGroupId, classGroupName: data.group.name,
          scheduleId: schedule.id, scheduleVersionId: version.id, localDate: date,
          localStartTime: version.startTime, localEndTime: version.endTime,
          frequency: version.frequency, pattern: version.pattern, interval: version.interval,
          anchorLocalDate: rule.anchorLocalDate, anchorProvenance: version.anchorProvenance,
          recurrenceProvenance: version.provenance
        };

        const pauses = schedule.pauses.filter((pause) => {
          const startsOn = dateOnly(pause.startsOn);
          const endsBefore = pause.endsBefore ? dateOnly(pause.endsBefore) : null;
          return date >= startsOn && (endsBefore === null || date < endsBefore);
        });
        const override=settings?.instructorId?data.assignments.find(a=>a.instructorId===settings.instructorId):undefined;
        const assignments = settings?.instructorId ? (override?[{...override,id:null}]:[]) : data.assignments.filter((assignment) => isInHalfOpenDateRange(date, assignment.effectiveFrom, assignment.effectiveTo));
        const assignment = assignments.length === 1 ? assignments[0] : undefined;
        const timezoneResolution = this.resolveTimezone(rule, date, data.timezones);
        const time = timezoneResolution.occurrence;
        if (data.holidays && time && !pauses.length) {
          const day = localDate(new Date(time.startsAt), data.holidays.timezone);
          const closure = data.holidays.closures.find(h => h.startsOn <= day && h.endsOn >= day);
          if (closure) {
            (result.holidaySuppressedOccurrences ??= []).push({ ...common, startsAt: time.startsAt, closure: closure.name });
            continue;
          }
        }
        const issueCodes: OccurrenceDiagnosticCode[] = [];
        if (assignments.length === 0) issueCodes.push('NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT');
        else if (assignments.length > 1) issueCodes.push('AMBIGUOUS_INSTRUCTOR_ASSIGNMENT');
        else if (assignment!.instructor.organizationId !== organizationId) issueCodes.push('CROSS_ORGANIZATION_INSTRUCTOR_ASSIGNMENT');
        else if (assignment!.instructor.status !== 'ACTIVE') issueCodes.push('INACTIVE_ASSIGNED_INSTRUCTOR');

        if (pauses.length > 1) issueCodes.push('INVALID_PAUSE_CONFIGURATION');
        if (timezoneResolution.reasonCode) issueCodes.push(timezoneResolution.reasonCode);

        if (pauses.length === 1) {
          const pause = pauses[0];
          const suppressed: PauseSuppressedOccurrence = {
            ...common, reasonCode: 'PAUSED', pauseId: pause.id,
            pauseStartsOn: dateOnly(pause.startsOn), pauseEndsBefore: pause.endsBefore ? dateOnly(pause.endsBefore) : null,
            timezone: timezoneResolution.timezoneVersion?.timezone ?? null,
            timezoneVersionId: timezoneResolution.timezoneVersion?.id ?? null,
            instructorAssignmentId: assignment?.id ?? null, instructorId: assignment?.instructorId ?? null
          };
          result.pauseSuppressedOccurrences.push(suppressed);
          this.addDiagnostic(result, {
            reasonCode: 'PAUSED', message: 'This recurrence date is suppressed by a schedule pause.', organizationId, classGroupId,
            scheduleId: schedule.id, scheduleVersionId: version.id, occurrenceDate: date, occurrenceKey,
            relatedOccurrenceKeys: [pause.id]
          });
          if (issueCodes.length) this.addOccurrenceIssueDiagnostics(result, common, issueCodes, assignments, timezoneResolution.timezoneVersion?.id);
          continue;
        }

        if (pauses.length > 1) {
          this.addDiagnostic(result, {
            reasonCode: 'INVALID_PAUSE_CONFIGURATION', message: 'More than one active pause covers this recurrence date.',
            organizationId, classGroupId, scheduleId: schedule.id, scheduleVersionId: version.id, occurrenceDate: date, occurrenceKey,
            relatedOccurrenceKeys: pauses.map((pause) => pause.id)
          });
        }
        if (timezoneResolution.reasonCode) {
          this.addDiagnostic(result, {
            reasonCode: timezoneResolution.reasonCode,
            message: timezoneResolution.reasonCode === 'DST_GAP'
              ? 'The local start time does not exist because of a daylight-saving transition.'
              : 'Exactly one effective timezone version could not be determined for this local occurrence.',
            organizationId, classGroupId, scheduleId: schedule.id, scheduleVersionId: version.id,
            occurrenceDate: date, occurrenceKey, timezoneVersionIds: timezoneResolution.candidateIds
          });
        }
        if (assignments.length === 0 || assignments.length > 1 || (assignment && assignment.instructor.organizationId !== organizationId) || assignment?.instructor.status !== 'ACTIVE') {
          this.addOccurrenceIssueDiagnostics(result, common, issueCodes.filter((code) => code !== timezoneResolution.reasonCode), assignments, timezoneResolution.timezoneVersion?.id);
        }

        const timeOccurrence = timezoneResolution.occurrence;
        if (!timezoneResolution.timezoneVersion || !timeOccurrence) {
          result.unresolvedOccurrences.push({
            ...common, reasonCodes: [...new Set<OccurrenceDiagnosticCode>(issueCodes.length ? issueCodes : ['NO_EFFECTIVE_TIMEZONE_VERSION'])],
            candidateTimezoneVersionIds: timezoneResolution.candidateIds,
            ...(assignments.length === 1 ? { instructorAssignmentId: assignments[0].id, instructorId: assignments[0].instructorId } : {}),
            ...(timezoneResolution.timezoneVersion ? { timezone: timezoneResolution.timezoneVersion.timezone, timezoneVersionId: timezoneResolution.timezoneVersion.id } : {}),
            ...(timeOccurrence ? { startsAt: timeOccurrence.startsAt, endsAt: timeOccurrence.endsAt, ambiguous: timeOccurrence.ambiguous, ambiguousTimeResolution: timeOccurrence.ambiguousTimeResolution } : {})
          });
          continue;
        }

        const instructor = assignment?.instructor;
        const temporal: UnresolvedOccurrence = {
          ...common, reasonCodes: [...issueCodes], timezone: timezoneResolution.timezoneVersion.timezone,
          timezoneVersionId: timezoneResolution.timezoneVersion.id, startsAt: timeOccurrence.startsAt, endsAt: timeOccurrence.endsAt,
          ambiguous: timeOccurrence.ambiguous, ambiguousTimeResolution: timeOccurrence.ambiguousTimeResolution,
          ...(assignment ? { instructorAssignmentId: assignment.id, instructorId: assignment.instructorId } : {}),
          ...(assignments.length > 1 ? { candidateInstructorAssignmentIds: assignments.flatMap((item) => item.id?[item.id]:[]) } : {})
        };
        candidates.push({ occurrence: temporal, instructorAssignment: assignment, overlapKeys: new Set(), overlapKinds: new Set() });
        if (instructor?.status !== 'ACTIVE') continue;
      }

      if (versionGapDates.length) {
        this.addDiagnostic(result, {
          reasonCode: 'NO_EFFECTIVE_SCHEDULE_VERSION',
          message: 'No recurrence version covers one or more local dates in the requested range.',
          organizationId, classGroupId, scheduleId: schedule.id,
          rangeStart: versionGapDates[0], rangeEnd: versionGapDates[versionGapDates.length - 1]
        });
      }
    }

    this.markOverlaps(result, candidates);
    for (const candidate of candidates) {
      if (candidate.overlapKeys.size) {
        candidate.occurrence.reasonCodes = [...new Set<OccurrenceDiagnosticCode>([...candidate.occurrence.reasonCodes, 'OVERLAPPING_OCCURRENCES'])];
        result.unresolvedOccurrences.push(candidate.occurrence);
        for (const conflictKind of candidate.overlapKinds) this.addDiagnostic(result, {
          reasonCode: 'OVERLAPPING_OCCURRENCES', message: 'This occurrence overlaps another active timetable occurrence.',
          organizationId, classGroupId, scheduleId: candidate.occurrence.scheduleId,
          scheduleVersionId: candidate.occurrence.scheduleVersionId, occurrenceDate: candidate.occurrence.localDate,
          occurrenceKey: candidate.occurrence.occurrenceKey, relatedOccurrenceKeys: [...candidate.overlapKeys].sort(), conflictKind
        });
        continue;
      }
      if (candidate.occurrence.reasonCodes.length) {
        result.unresolvedOccurrences.push(candidate.occurrence);
        continue;
      }
      const tzVersion = data.timezones.find((version) => version.id === candidate.occurrence.timezoneVersionId);
      const instructor = candidate.instructorAssignment?.instructor;
      if (!tzVersion || !candidate.instructorAssignment || !instructor) continue;
      result.resolvedOccurrences.push({
        ...candidate.occurrence,
        timezone: tzVersion.timezone,
        timezoneVersionId: tzVersion.id,
        timezoneProvenance: tzVersion.provenance,
        startsAt: candidate.occurrence.startsAt!, endsAt: candidate.occurrence.endsAt!,
        ambiguous: candidate.occurrence.ambiguous ?? false,
        ambiguousTimeResolution: candidate.occurrence.ambiguousTimeResolution ?? null,
        instructorAssignmentId: candidate.instructorAssignment.id,
        instructorAssignmentProvenance: candidate.instructorAssignment.provenance,
        instructorId: instructor.id,
        instructorName: `${instructor.firstName} ${instructor.lastName}`,
        instructorFirstName: instructor.firstName,
        instructorLastName: instructor.lastName
      });
    }

    result.resolvedOccurrences.sort(this.compareOccurrence);
    result.pauseSuppressedOccurrences.sort(this.compareOccurrence);
    result.unresolvedOccurrences.sort(this.compareOccurrence);
    result.diagnostics.sort((left, right) =>
      (left.occurrenceDate ?? left.rangeStart ?? '').localeCompare(right.occurrenceDate ?? right.rangeStart ?? '') ||
      (left.scheduleId ?? '').localeCompare(right.scheduleId ?? '') || left.reasonCode.localeCompare(right.reasonCode) ||
      (left.occurrenceKey ?? '').localeCompare(right.occurrenceKey ?? '')
    );
    return result;
  }

  /** Internal write-path entry point: resolve in the caller's locked transaction, without opening another snapshot. */
  async resolveOccurrencesWithinTransaction(tx: Prisma.TransactionClient, organizationId: string, classGroupIds: string[], fromDate: string, toDate: string): Promise<OccurrenceResolution[]> {
    this.validateRange(fromDate, toDate);
    const requestedIds = [...new Set(classGroupIds)].sort();
    if (!requestedIds.length) return [];
    const snapshots = await this.loadSnapshot(tx, organizationId, requestedIds);
    return snapshots.map((data) => this.resolveLoadedOccurrences(organizationId, fromDate, toDate, data));
  }

  private async loadReadOnlySnapshot(organizationId: string, classGroupIds: string[]): Promise<ResolverData[]> {
    const requestedIds = [...new Set(classGroupIds)].sort();
    if (!requestedIds.length) return [];
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return this.loadSnapshot(tx, organizationId, requestedIds);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  private async loadSnapshot(tx: Prisma.TransactionClient, organizationId: string, requestedIds: string[]): Promise<ResolverData[]> {
  const groups = await tx.classGroup.findMany({
    where: { id: { in: requestedIds }, organizationId }, orderBy: { id: 'asc' },
    select: {
      id: true, name: true, organizationId: true,
      recurringSchedules: {
        where: { archivedAt: null }, orderBy: { id: 'asc' }, select: {
          id: true, classGroupId: true, attendanceSectionId:true,
          versions: { orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }], select: {
            sessionSettings:true, id: true, timezoneVersionId: true, effectiveFrom: true, effectiveTo: true, anchorLocalDate: true,
            anchorProvenance: true, provenance: true, frequency: true, interval: true, pattern: true, weekdayMask: true,
            dayOfMonth: true, ordinal: true, weekday: true, startTime: true, endTime: true, ambiguousTimeResolution: true,
            timezoneVersion: { select: { id: true, timezone: true, effectiveFrom: true, effectiveTo: true, provenance: true } }
          } },
          pauses: { where: { cancelledAt: null }, orderBy: [{ startsOn: 'asc' }, { id: 'asc' }], select: { id: true, startsOn: true, endsBefore: true } }
        }
      }
    }
  });
  const [timezones, assignments] = await Promise.all([
    tx.organizationTimezoneVersion.findMany({ where: { organizationId }, orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }] }),
    tx.classGroupInstructorAssignment.findMany({
      where: { organizationId, classGroupId: { in: requestedIds } }, orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
      select: {
        id: true, instructorId: true, effectiveFrom: true, effectiveTo: true, provenance: true,
        classGroupId: true,
        instructor: { select: { id: true, organizationId: true, firstName: true, lastName: true, status: true } }
      }
    })
  ]);
  const organization = tx.holidayClosure ? await tx.organization.findUnique({where: {id: organizationId}, select: {timezone: true}}) : null;
  const closures = organization ? await tx.holidayClosure.findMany({where: {organizationId, enabled: true}}) : [];
  const overrideIds=groups.flatMap(g=>g.recurringSchedules.flatMap(s=>s.versions.map(v=>(v.sessionSettings as {instructorId?:string})?.instructorId).filter((id):id is string=>!!id)));
  const overrideTeachers=overrideIds.length?await tx.instructor.findMany({where:{organizationId,id:{in:overrideIds}},select:{id:true,organizationId:true,firstName:true,lastName:true,status:true}}):[];
  return groups.map((group) => ({
    holidays: organization && closures.length ? {timezone: organization.timezone, closures} : undefined,
    group: { id: group.id, name: group.name, organizationId: group.organizationId },
    schedules: group.recurringSchedules,
    timezones,
    assignments: [...assignments.filter((assignment) => assignment.classGroupId === group.id),...overrideTeachers.map(instructor=>({id:null,instructorId:instructor.id,effectiveFrom:new Date("9999-01-01"),effectiveTo:null,provenance:"PROVIDER_CREATED" as const,instructor}))]
  } as ResolverData));
  }

  private resolveTimezone(rule: RecurrenceDefinition, date: string, versions: ResolverData['timezones']): TimezoneResolution {
    const candidates: Array<{ version: ResolverData['timezones'][number]; occurrence: OccurrenceResult['occurrences'][number] }> = [];
    const gaps: string[] = [];
    const invalid: string[] = [];
    const plausibleVersionIds: string[] = [];
    const localStartAsUtc = Date.parse(`${date}T${rule.startTime}:00.000Z`);
    // IANA offsets are bounded by ±14 hours. This envelope only decides whether
    // an invalid identifier could possibly cover this local start; valid zones
    // still use exact candidate resolution below.
    const earliestPossibleInstant = new Date(localStartAsUtc - 14 * 60 * 60 * 1000);
    const latestPossibleInstant = new Date(localStartAsUtc + 14 * 60 * 60 * 1000);
    for (const version of versions) {
      const couldApply = version.effectiveFrom < latestPossibleInstant &&
        (version.effectiveTo === null || version.effectiveTo > earliestPossibleInstant);
      if (!couldApply) continue;
      plausibleVersionIds.push(version.id);
      if (!isValidIanaTimezone(version.timezone)) {
        invalid.push(version.id);
        continue;
      }
      try {
        const projection = calculateOccurrences(rule, date, date, version.timezone);
        const occurrence = projection.occurrences[0];
        if (occurrence && isInHalfOpenInstantRange(new Date(occurrence.startsAt), version.effectiveFrom, version.effectiveTo)) {
          candidates.push({ version, occurrence });
        }
        if (!occurrence && projection.skipped.some((item) => item.reason === 'DST_GAP')) gaps.push(version.id);
      } catch {
        invalid.push(version.id);
      }
    }
    if (candidates.length === 1) return { timezoneVersion: candidates[0].version, occurrence: candidates[0].occurrence, candidateIds: [candidates[0].version.id] };
    if (candidates.length > 1) return { reasonCode: 'AMBIGUOUS_TIMEZONE_VERSION' as const, candidateIds: candidates.map((item) => item.version.id) };
    const onlyGapOrInvalid = plausibleVersionIds.length > 0 && plausibleVersionIds.every((id) =>
      gaps.includes(id) || invalid.includes(id)
    );
    if (gaps.length > 0 && onlyGapOrInvalid) {
      return { reasonCode: 'DST_GAP' as const, candidateIds: gaps };
    }
    return {
      reasonCode: invalid.length > 0 ? 'INVALID_TIMEZONE_IDENTIFIER' : 'NO_EFFECTIVE_TIMEZONE_VERSION',
      candidateIds: [...new Set([...invalid, ...gaps])]
    };
  }

  private markOverlaps(result: OccurrenceResolution, candidates: TemporalCandidate[]) {
    const ordered = candidates.filter((candidate) => candidate.occurrence.startsAt && candidate.occurrence.endsAt)
      .sort((a, b) => Date.parse(a.occurrence.startsAt!) - Date.parse(b.occurrence.startsAt!) || this.compareOccurrence(a.occurrence, b.occurrence));
    for (let i = 0; i < ordered.length; i += 1) {
      const left = ordered[i];
      for (let j = i + 1; j < ordered.length; j += 1) {
        const right = ordered[j];
        if (Date.parse(right.occurrence.startsAt!) >= Date.parse(left.occurrence.endsAt!)) break;
        const overlaps = Date.parse(left.occurrence.startsAt!) < Date.parse(right.occurrence.endsAt!) &&
          Date.parse(right.occurrence.startsAt!) < Date.parse(left.occurrence.endsAt!);
        if (!overlaps) continue;
        const sameGroup = left.occurrence.classGroupId === right.occurrence.classGroupId;
        const sameInstructor = Boolean(left.instructorAssignment && right.instructorAssignment &&
          left.instructorAssignment.instructorId === right.instructorAssignment.instructorId);
        if (!sameGroup && !sameInstructor) continue;
        left.overlapKeys.add(right.occurrence.occurrenceKey);
        right.overlapKeys.add(left.occurrence.occurrenceKey);
        if (sameGroup) { left.overlapKinds.add('CLASS_GROUP'); right.overlapKinds.add('CLASS_GROUP'); }
        else if (sameInstructor) { left.overlapKinds.add('INSTRUCTOR'); right.overlapKinds.add('INSTRUCTOR'); }
      }
    }
  }

  private addOccurrenceIssueDiagnostics(
    result: OccurrenceResolution,
    occurrence: OccurrenceBase,
    codes: OccurrenceDiagnosticCode[],
    assignments: ResolverData['assignments'],
    timezoneVersionId?: string
  ) {
    for (const reasonCode of [...new Set(codes)]) {
      const messages: Record<OccurrenceDiagnosticCode, string> = {
        NO_EFFECTIVE_SCHEDULE_VERSION: 'No recurrence version is effective for this date.',
        AMBIGUOUS_SCHEDULE_VERSION: 'More than one recurrence version is effective for this date.',
        INVALID_RECURRENCE_CONFIGURATION: 'The recurrence version is invalid.',
        NO_EFFECTIVE_TIMEZONE_VERSION: 'No unique effective timezone version could be determined.',
        INVALID_TIMEZONE_IDENTIFIER: 'The timezone identifier is invalid.',
        AMBIGUOUS_TIMEZONE_VERSION: 'More than one timezone version matches the occurrence instant.',
        DST_GAP: 'The requested local start time does not exist because of a daylight-saving transition.',
        PAUSED: 'This recurrence date is suppressed by a schedule pause.',
        NO_EFFECTIVE_INSTRUCTOR_ASSIGNMENT: 'No instructor assignment is effective on this local date.',
        AMBIGUOUS_INSTRUCTOR_ASSIGNMENT: 'More than one instructor assignment is effective on this local date.',
        CROSS_ORGANIZATION_INSTRUCTOR_ASSIGNMENT: 'The effective instructor assignment is outside this organization.',
        INACTIVE_ASSIGNED_INSTRUCTOR: 'The effective instructor is inactive.',
        OVERLAPPING_OCCURRENCES: 'This occurrence overlaps another active timetable occurrence.',
        INVALID_PAUSE_CONFIGURATION: 'More than one active pause covers this recurrence date.'
      };
      this.addDiagnostic(result, {
        reasonCode, message: messages[reasonCode], organizationId: occurrence.organizationId,
        classGroupId: occurrence.classGroupId, scheduleId: occurrence.scheduleId,
        scheduleVersionId: occurrence.scheduleVersionId, occurrenceDate: occurrence.localDate,
        occurrenceKey: occurrence.occurrenceKey,
        ...(timezoneVersionId ? { timezoneVersionIds: [timezoneVersionId] } : {}),
        ...(assignments.length ? { instructorAssignmentIds: assignments.flatMap((item) => item.id?[item.id]:[]) } : {})
      });
    }
  }

  private addDiagnostic(result: OccurrenceResolution, diagnostic: OccurrenceDiagnostic) {
    result.diagnostics.push(diagnostic);
  }

  private validateRange(fromDate: string, toDate: string) {
    try { getCalendarDates(fromDate, toDate, 'UTC', 56); }
    catch (error) {
      const message = error instanceof Error ? error.message : 'The requested occurrence range is invalid.';
      const field = message.includes('fromDate') ? 'fromDate' : 'toDate';
      throw new BadRequestException({ message: 'Invalid occurrence date range', fields: { [field]: message } });
    }
  }

  private compareOccurrence(left: { localDate: string; localStartTime: string; scheduleId: string; scheduleVersionId: string }, right: { localDate: string; localStartTime: string; scheduleId: string; scheduleVersionId: string }) {
    return left.localDate.localeCompare(right.localDate) || left.localStartTime.localeCompare(right.localStartTime) ||
      left.scheduleId.localeCompare(right.scheduleId) || left.scheduleVersionId.localeCompare(right.scheduleVersionId);
  }

}
