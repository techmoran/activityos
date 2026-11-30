import { ConflictException, Injectable } from '@nestjs/common';
import type { BillingPrice, Prisma } from '@prisma/client';
import { OccurrenceResolverService } from '../class-groups/occurrence-resolver.service';
import { addDays, dateKey, localDate, period } from './billing-calendar';

type Tx = Prisma.TransactionClient;
type Slot = { key: string; date: string; startsAt: string; section: string | null; excluded?: string; exclusion?: 'HOLIDAY' | 'CANCELLED'; scheduleVersion?: string; sessionId?: string };
type Participant = { key: string; enrollmentId: string; studentId: string; firstName: string; lastName: string; planId: string | null; membershipId: string | null };
export const latestPrice = (prices: BillingPrice[], date: Date) => prices.find(price => price.effectiveFrom <= date);

@Injectable()
export class TuitionService {
  constructor(private readonly resolver: OccurrenceResolverService) {}

  async calculate(tx: Tx, org: string, groupId: string, start: Date, frequency: number, timezone: string, prices: BillingPrice[]) {
    const {end} = period(start, frequency);
    const group = await tx.classGroup.findFirstOrThrow({where: {id: groupId, organizationId: org}, select: {name: true}});
    const sessions = await tx.classSession.findMany({
      where: {organizationId: org, classGroupId: groupId, OR: [
        {sessionDate: {gte: addDays(start, -2), lte: addDays(end, 2)}},
        {sourceOccurrenceDate: {gte: addDays(start, -2), lte: addDays(end, 2)}}
      ]}
    });
    const first = dateKey(start);
    const last = dateKey(end);
    const shadow = new Set(sessions.filter(s => s.recurringScheduleId).map(s => `${s.recurringScheduleId}:${dateKey(s.sourceOccurrenceDate ?? s.sessionDate)}`));
    const slots: Slot[] = [];
    const warnings: string[] = [];
    for (let cursor = addDays(start, -2); cursor <= addDays(end, 2); cursor = addDays(cursor, 56)) {
      const through = new Date(Math.min(+addDays(cursor, 55), +addDays(end, 2)));
      const [projection] = await this.resolver.resolveOccurrencesWithinTransaction(tx, org, [groupId], dateKey(cursor), dateKey(through));
      for (const occurrence of [...projection.resolvedOccurrences, ...(projection.holidaySuppressedOccurrences ?? [])]) {
        const key = `${occurrence.scheduleId}:${occurrence.localDate}`;
        const date = dateKey(localDate(new Date(occurrence.startsAt), timezone));
        if (shadow.has(key) || date < first || date > last) continue;
        slots.push({key, date, startsAt: occurrence.startsAt, section: occurrence.attendanceSectionId ?? null,
          scheduleVersion: occurrence.scheduleVersionId, ...('closure' in occurrence ? {excluded: occurrence.closure, exclusion: 'HOLIDAY' as const} : {})});
      }
      for (const occurrence of projection.unresolvedOccurrences) {
        if (occurrence.localDate < first || occurrence.localDate > last || shadow.has(`${occurrence.scheduleId}:${occurrence.localDate}`)) continue;
        warnings.push(`${occurrence.localDate} · ${occurrence.reasonCodes.join(', ')}`);
      }
      for (const diagnostic of projection.diagnostics) {
        if (['INVALID_RECURRENCE_CONFIGURATION', 'INVALID_PAUSE_CONFIGURATION', 'AMBIGUOUS_SCHEDULE_VERSION'].includes(diagnostic.reasonCode)) {
          warnings.push(diagnostic.message);
        }
      }
    }

    const closures = await tx.holidayClosure.findMany({where: {organizationId: org, enabled: true, startsOn: {lte: end}, endsOn: {gte: start}}});
    for (const session of sessions) {
      const day = localDate(session.startsAt, timezone);
      if (day < start || day > end) continue;
      const closure = session.status === 'CANCELLED' || (session.status === 'SCHEDULED' && session.startsAt > new Date())
        ? closures.find(h => h.startsOn <= day && h.endsOn >= day) : undefined;
      const excluded = closure?.name ?? (session.status === 'CANCELLED' ? 'Cancelled or replaced' : undefined);
      slots.push({key: session.id, sessionId: session.id, date: dateKey(day), startsAt: session.startsAt.toISOString(),
        section: session.attendanceSectionId, ...(excluded ? {excluded, exclusion: closure ? 'HOLIDAY' : 'CANCELLED'} : {})});
    }
    slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.key.localeCompare(b.key));
    const participants = await tx.$queryRaw<Participant[]>`
      SELECT slot.key, r.enrollment_id AS "enrollmentId", s.id AS "studentId", s.first_name AS "firstName", s.last_name AS "lastName",
        r.plan_id AS "planId", r.membership_id AS "membershipId"
      FROM jsonb_to_recordset(${JSON.stringify(slots)}::jsonb) AS slot(key text, "startsAt" timestamptz, section uuid)
      CROSS JOIN LATERAL regular_participation(${org}::uuid,${groupId}::uuid,slot.section,slot."startsAt") r
      JOIN students s ON s.id=r.student_id AND s.organization_id=${org}::uuid`;
    const enrollments = await tx.enrollment.findMany({where: {
      organizationId: org, classGroupId: groupId, enrolledAt: {lt: addDays(end, 2)},
      OR: [{endedAt: null}, {endedAt: {gte: addDays(start, -1)}}]
    }, include: {student: {select: {firstName: true, lastName: true}}}});
    const adjustments = await tx.billingRateAdjustment.findMany({where: {organizationId: org, enrollmentId: {in: enrollments.map(e => e.id)}, effectiveFrom: {lte: end}}, orderBy: {effectiveFrom: 'desc'}});
    const byStudent = new Map<string, Participant[]>();
    for (const person of participants) {
      const rows = byStudent.get(person.studentId) ?? [];
      rows.push(person);
      byStudent.set(person.studentId, rows);
    }
    const slotByKey = new Map(slots.map(slot => [slot.key, slot]));
    const date = (value: string) => new Date(value + 'T00:00:00Z');
    const fixedPrice = latestPrice(prices, start);
    if (fixedPrice?.mode === 'FIXED') {
      for (const enrollment of enrollments) {
        if (!slots.length && localDate(enrollment.enrolledAt, timezone) <= end &&
          (!enrollment.endedAt || localDate(enrollment.endedAt, timezone) >= start) &&
          !byStudent.has(enrollment.studentId)) {
          byStudent.set(enrollment.studentId, [{key: '', studentId: enrollment.studentId, enrollmentId: enrollment.id,
            ...enrollment.student, planId: null, membershipId: null}]);
        }
      }
    }
    const lines = [...byStudent.entries()].flatMap(([studentId, rows]) => {
      const evidence = rows.flatMap(person => {
        const slot = slotByKey.get(person.key);
        if (!slot) return [];
        const price = latestPrice(prices, date(slot.date));
        const rate = adjustments.find(item => item.enrollmentId === person.enrollmentId && item.effectiveFrom <= date(slot.date));
        const reason = slot.excluded ?? (!price ? 'No effective price' : undefined);
        const {exclusion: _exclusion, ...evidenceSlot} = slot;
        return [{...evidenceSlot, ...person, priceId: price?.id ?? null, mode: price?.mode ?? null, rate,
          amount: reason || price?.mode !== 'PER_CLASS' ? 0 : Math.max(0, price.amount + (rate?.amount ?? 0)),
          ...(reason ? {excluded: reason} : {})}];
      }).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.key.localeCompare(b.key));
      const billable = evidence.filter(slot => !slot.excluded);
      const fixed = billable.find(slot => slot.mode === 'FIXED');
      const fixedVersion = fixed ? prices.find(price => price.id === fixed.priceId) : (!evidence.length && fixedPrice?.mode === 'FIXED' ? fixedPrice : undefined);
      const fixedAdjustment = fixed?.rate ?? (!evidence.length ? adjustments.find(item => item.enrollmentId === rows[0].enrollmentId && item.effectiveFrom <= start) : undefined);
      const amount = (fixedVersion ? Math.max(0, fixedVersion.amount + (fixedAdjustment?.amount ?? 0)) : 0) + billable.reduce((sum, slot) => sum + slot.amount, 0);
      if (!billable.length && !fixedVersion && !evidence.length) return [];
      const enrollmentIds = [...new Set(rows.map(row => row.enrollmentId))];
      const midPeriod = enrollments.some(e => enrollmentIds.includes(e.id) && localDate(e.enrolledAt, timezone) > start);
      return [{
        studentId, student: `${rows[0].firstName} ${rows[0].lastName}`, groupId, group: group.name, start: first, end: last,
        enrollmentIds, midPeriod, billableCount: billable.length, amount, dates: evidence,
        fixed: fixedVersion ? {priceId: fixedVersion.id, amount: fixedVersion.amount, adjustment: fixedAdjustment ?? null} : null
      }];
    });
    return { group: group.name, start: first, end: last, slots, enrolledStudentIds: [...new Set(enrollments.map(e => e.studentId))], warnings: [...new Set(warnings)], lines };
  }

  assertResolved(warnings: string[]) {
    if (warnings.length) throw new ConflictException(`Resolve scheduling warnings before generating tuition. ${warnings[0]}`);
  }
}

export type TuitionLine = Awaited<ReturnType<TuitionService['calculate']>>['lines'][number];
