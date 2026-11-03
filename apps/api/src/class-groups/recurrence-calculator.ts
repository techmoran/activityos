import { AmbiguousTimeResolution } from '@prisma/client';
import { getCalendarDates, getIsoWeekday, resolveLocalDateTime } from '../class-sessions/session-time';

export type RecurrenceFrequency = 'WEEKLY' | 'MONTHLY';
export type RecurrencePattern = 'WEEKLY_DAYS' | 'MONTHLY_DAY_OF_MONTH' | 'MONTHLY_NTH_WEEKDAY' | 'MONTHLY_LAST_WEEKDAY' | 'MONTHLY_LAST_DAY';

export interface RecurrenceDefinition {
  frequency: RecurrenceFrequency;
  pattern: RecurrencePattern;
  interval: number;
  weekdayMask: number | null;
  dayOfMonth: number | null;
  ordinal: number | null;
  weekday: number | null;
  anchorLocalDate: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  startTime: string;
  endTime: string;
  ambiguousTimeResolution: AmbiguousTimeResolution;
}

export interface OccurrenceResult {
  occurrences: Array<{
    date: string;
    startTime: string;
    endTime: string;
    timeZone: string;
    startsAt: string;
    endsAt: string;
    ambiguous: boolean;
    ambiguousTimeResolution: AmbiguousTimeResolution | null;
  }>;
  skipped: Array<
    | { date: string; reason: 'DST_GAP' }
    | { date: string; reason: 'PAUSED'; pauseId: string; pauseStartsOn: string; pauseEndsBefore: string | null }
  >;
}

export interface RecurrencePauseInterval {
  id: string;
  startsOn: string;
  endsBefore: string | null;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ONLY = /^([01]\d|2[0-3]):[0-5]\d$/;

function epochDay(date: string): number {
  const timestamp = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    throw new RangeError('Recurrence dates must be valid YYYY-MM-DD calendar dates.');
  }
  return Math.floor(timestamp / 86_400_000);
}

function validateDefinition(rule: RecurrenceDefinition) {
  if (rule.frequency === 'WEEKLY') {
    if (rule.pattern !== 'WEEKLY_DAYS' || !Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 52 ||
        !Number.isInteger(rule.weekdayMask) || rule.weekdayMask! < 1 || rule.weekdayMask! > 127 ||
        rule.dayOfMonth !== null || rule.ordinal !== null || rule.weekday !== null) {
      throw new RangeError('Weekly recurrence requires a valid 1–52 week interval and one or more weekdays only.');
    }
  } else {
    if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 12 || rule.weekdayMask !== null) {
      throw new RangeError('Monthly recurrence requires a valid 1–12 month interval and no weekly weekdays.');
    }
    const validPattern = rule.pattern === 'MONTHLY_DAY_OF_MONTH'
      ? Number.isInteger(rule.dayOfMonth) && rule.dayOfMonth! >= 1 && rule.dayOfMonth! <= 31 && rule.ordinal === null && rule.weekday === null
      : rule.pattern === 'MONTHLY_NTH_WEEKDAY'
        ? rule.dayOfMonth === null && Number.isInteger(rule.ordinal) && rule.ordinal! >= 1 && rule.ordinal! <= 5 && Number.isInteger(rule.weekday) && rule.weekday! >= 1 && rule.weekday! <= 7
        : rule.pattern === 'MONTHLY_LAST_WEEKDAY'
          ? rule.dayOfMonth === null && rule.ordinal === null && Number.isInteger(rule.weekday) && rule.weekday! >= 1 && rule.weekday! <= 7
          : rule.pattern === 'MONTHLY_LAST_DAY'
            ? rule.dayOfMonth === null && rule.ordinal === null && rule.weekday === null
            : false;
    if (!validPattern) throw new RangeError('Monthly recurrence pattern fields are invalid or conflict with each other.');
  }
  if (!TIME_ONLY.test(rule.startTime) || !TIME_ONLY.test(rule.endTime) || rule.endTime <= rule.startTime) {
    throw new RangeError('Recurrence start and end times must be valid local HH:mm times with end after start.');
  }
  if (!DATE_ONLY.test(rule.anchorLocalDate) || !DATE_ONLY.test(rule.effectiveFrom) ||
      (rule.effectiveTo !== null && !DATE_ONLY.test(rule.effectiveTo))) {
    throw new RangeError('Recurrence anchor and effective dates must use YYYY-MM-DD format.');
  }
  const anchorDay = epochDay(rule.anchorLocalDate);
  const fromDay = epochDay(rule.effectiveFrom);
  const toDay = rule.effectiveTo === null ? null : epochDay(rule.effectiveTo);
  if (anchorDay > fromDay) throw new RangeError('The recurrence anchor cannot be later than effectiveFrom.');
  if (toDay !== null && toDay <= fromDay) throw new RangeError('effectiveTo must be later than effectiveFrom.');
}

function isMonthlyPatternDate(rule: RecurrenceDefinition, date: string): boolean {
  const [, yearText, monthText, dayText] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)!;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (rule.pattern === 'MONTHLY_DAY_OF_MONTH') return day === rule.dayOfMonth;
  if (rule.pattern === 'MONTHLY_LAST_DAY') return day === daysInMonth;
  if (rule.weekday !== getIsoWeekday(date)) return false;
  if (rule.pattern === 'MONTHLY_NTH_WEEKDAY') return Math.floor((day - 1) / 7) + 1 === rule.ordinal;
  return rule.pattern === 'MONTHLY_LAST_WEEKDAY' && day + 7 > daysInMonth;
}

function cadenceMatches(rule: RecurrenceDefinition, date: string): boolean {
  if (rule.frequency === 'WEEKLY') {
    const anchorDay = epochDay(rule.anchorLocalDate);
    const anchorMonday = anchorDay - (getIsoWeekday(rule.anchorLocalDate) - 1);
    const weekIndex = Math.floor((epochDay(date) - anchorMonday) / 7);
    return weekIndex >= 0 && weekIndex % rule.interval === 0 &&
      (rule.weekdayMask! & (1 << (getIsoWeekday(date) - 1))) !== 0;
  }
  const [anchorYear, anchorMonth] = rule.anchorLocalDate.split('-').map(Number);
  const [year, month] = date.split('-').map(Number);
  const monthIndex = (year - anchorYear) * 12 + month - anchorMonth;
  return monthIndex >= 0 && monthIndex % rule.interval === 0 && isMonthlyPatternDate(rule, date);
}

/** Pure recurrence projection over local dates. It never persists ClassSession records. */
export function calculateOccurrences(
  rule: RecurrenceDefinition,
  fromDate: string,
  toDate: string,
  timeZone: string,
  pauses: RecurrencePauseInterval[] = []
): OccurrenceResult {
  validateDefinition(rule);
  const dates = getCalendarDates(fromDate, toDate, timeZone, 56);
  const normalizedPauses = pauses.map((pause) => {
    const start = epochDay(pause.startsOn);
    const end = pause.endsBefore === null ? null : epochDay(pause.endsBefore);
    if (end !== null && end <= start) throw new RangeError('Pause end must be later than pause start.');
    return { ...pause, start, end };
  });
  const anchorDay = epochDay(rule.anchorLocalDate);
  const effectiveFrom = epochDay(rule.effectiveFrom);
  const effectiveTo = rule.effectiveTo === null ? null : epochDay(rule.effectiveTo);
  const occurrences: OccurrenceResult['occurrences'] = [];
  const skipped: OccurrenceResult['skipped'] = [];

  for (const date of dates) {
    const day = epochDay(date);
    if (day < anchorDay || day < effectiveFrom || (effectiveTo !== null && day >= effectiveTo) || !cadenceMatches(rule, date)) continue;
    const pause = normalizedPauses.find((candidate) => day >= candidate.start && (candidate.end === null || day < candidate.end));
    if (pause) {
      skipped.push({ date, reason: 'PAUSED', pauseId: pause.id, pauseStartsOn: pause.startsOn, pauseEndsBefore: pause.endsBefore });
      continue;
    }
    const start = resolveLocalDateTime(date, rule.startTime, timeZone, rule.ambiguousTimeResolution);
    const end = resolveLocalDateTime(date, rule.endTime, timeZone, rule.ambiguousTimeResolution);
    if (start.kind === 'NONEXISTENT' || end.kind === 'NONEXISTENT') {
      skipped.push({ date, reason: 'DST_GAP' });
      continue;
    }
    if (start.kind !== 'RESOLVED' || end.kind !== 'RESOLVED') {
      throw new RangeError('Ambiguous local times require an EARLIER or LATER resolution policy.');
    }
    if (end.instant <= start.instant) throw new RangeError('The resolved occurrence end must be later than its start.');
    const ambiguity = start.ambiguous || end.ambiguous;
    occurrences.push({
      date,
      startTime: rule.startTime,
      endTime: rule.endTime,
      timeZone,
      startsAt: start.instant.toISOString(),
      endsAt: end.instant.toISOString(),
      ambiguous: ambiguity,
      ambiguousTimeResolution: ambiguity ? rule.ambiguousTimeResolution : null
    });
  }

  return { occurrences, skipped };
}
