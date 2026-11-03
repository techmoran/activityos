export type AmbiguousTimeResolution = 'EARLIER' | 'LATER';

interface PlainTimeValue {}

interface PlainDateTimeValue {
  equals(other: PlainDateTimeValue): boolean;
  toZonedDateTime(timeZone: string, options: { disambiguation: 'earlier' | 'later' }): ZonedDateTimeValue;
}

interface ZonedDateTimeValue {
  epochNanoseconds: bigint;
  toPlainDateTime(): PlainDateTimeValue;
}

interface PlainDateValue {
  readonly dayOfWeek: number;
  toString(): string;
  toPlainDateTime(time: PlainTimeValue): PlainDateTimeValue;
  add(duration: { days?: number; weeks?: number }): PlainDateValue;
}

interface TemporalRuntime {
  PlainDate: { from(value: string, options?: { overflow: 'reject' }): PlainDateValue; compare(one: PlainDateValue, two: PlainDateValue): number };
  PlainTime: { from(value: string): PlainTimeValue };
  Now: { plainDateISO(timeZone?: string): PlainDateValue };
}

// Node 26 supplies Temporal at runtime. The local structural type keeps this package on
// its existing TypeScript version without adding a polyfill dependency.
const temporal = (globalThis as typeof globalThis & { Temporal?: TemporalRuntime }).Temporal;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_GENERATION_DAYS = 56;

export class SessionDateRangeError extends Error {
  constructor(readonly field: 'fromDate' | 'toDate' | 'timezone', message: string) {
    super(message);
    this.name = 'SessionDateRangeError';
  }
}

export type LocalTimeResolution =
  | { kind: 'RESOLVED'; instant: Date; ambiguous: false }
  | { kind: 'RESOLVED'; instant: Date; ambiguous: true; resolution: AmbiguousTimeResolution }
  | { kind: 'AMBIGUOUS'; earlier: Date; later: Date }
  | { kind: 'NONEXISTENT' };

function getTemporal(): TemporalRuntime {
  if (!temporal) throw new Error('Session generation requires the Node.js Temporal API.');
  return temporal;
}

export function isValidIanaTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    getTemporal().Now.plainDateISO(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function getTodayInTimezone(timeZone: string): string {
  try {
    return getTemporal().Now.plainDateISO(timeZone).toString();
  } catch {
    throw new SessionDateRangeError('timezone', 'The organization timezone is not a valid IANA timezone identifier.');
  }
}

function parsePlainDate(value: string, field: 'fromDate' | 'toDate'): PlainDateValue {
  if (!ISO_DATE.test(value)) throw new SessionDateRangeError(field, `${field} must use YYYY-MM-DD format.`);
  try {
    const date = getTemporal().PlainDate.from(value, { overflow: 'reject' });
    if (date.toString() !== value) throw new Error('Date is not canonical.');
    return date;
  } catch {
    throw new SessionDateRangeError(field, `${field} must be a valid calendar date.`);
  }
}

export function getGenerationDates(fromDate: string, toDate: string, timeZone: string, today = getTodayInTimezone(timeZone)): string[] {
  if (!isValidIanaTimezone(timeZone)) {
    throw new SessionDateRangeError('timezone', 'The organization timezone is not a valid IANA timezone identifier.');
  }
  const start = parsePlainDate(fromDate, 'fromDate');
  const end = parsePlainDate(toDate, 'toDate');
  const localToday = parsePlainDate(today, 'fromDate');
  const temporalApi = getTemporal();
  if (temporalApi.PlainDate.compare(start, localToday) < 0) {
    throw new SessionDateRangeError('fromDate', 'Session generation is limited to today or future local dates.');
  }
  if (temporalApi.PlainDate.compare(end, start) < 0) {
    throw new SessionDateRangeError('toDate', 'toDate must be on or after fromDate.');
  }
  const maximumEnd = localToday.add({ days: MAX_GENERATION_DAYS - 1 });
  if (temporalApi.PlainDate.compare(end, maximumEnd) > 0) {
    throw new SessionDateRangeError('toDate', `Generation must stay within the next ${MAX_GENERATION_DAYS} local calendar days.`);
  }

  const dates: string[] = [];
  for (let date = start; temporalApi.PlainDate.compare(date, end) <= 0; date = date.add({ days: 1 })) {
    dates.push(date.toString());
    if (dates.length > MAX_GENERATION_DAYS) {
      throw new SessionDateRangeError('toDate', `A generation request cannot exceed ${MAX_GENERATION_DAYS} local calendar days.`);
    }
  }
  return dates;
}

/** Validates and expands a bounded local calendar range, including past weeks. */
export function getCalendarDates(fromDate: string, toDate: string, timeZone: string, maxDays = 7): string[] {
  if (!isValidIanaTimezone(timeZone)) {
    throw new SessionDateRangeError('timezone', 'The organization timezone is not a valid IANA timezone identifier.');
  }
  const start = parsePlainDate(fromDate, 'fromDate');
  const end = parsePlainDate(toDate, 'toDate');
  const temporalApi = getTemporal();
  if (temporalApi.PlainDate.compare(end, start) < 0) {
    throw new SessionDateRangeError('toDate', 'toDate must be on or after fromDate.');
  }
  const dates: string[] = [];
  for (let date = start; temporalApi.PlainDate.compare(date, end) <= 0; date = date.add({ days: 1 })) {
    dates.push(date.toString());
    if (dates.length > maxDays) {
      throw new SessionDateRangeError('toDate', `Calendar queries cannot exceed ${maxDays} local calendar days.`);
    }
  }
  return dates;
}

export function getIsoWeekday(date: string): number {
  const parsed = parsePlainDate(date, 'fromDate');
  return parsed.dayOfWeek;
}

/**
 * Resolves a local wall-clock date/time with Temporal's earlier/later disambiguation.
 * Comparing the resolved ZonedDateTime back to the requested PlainDateTime distinguishes
 * DST gaps (neither round-trips) from folds (both round-trip to different instants).
 */
export function resolveLocalDateTime(
  date: string,
  time: string,
  timeZone: string,
  resolution?: AmbiguousTimeResolution
): LocalTimeResolution {
  if (!isValidIanaTimezone(timeZone)) throw new RangeError('Timezone must be a valid IANA timezone identifier.');
  if (!ISO_TIME.test(time)) throw new RangeError('Local time must use valid 24-hour HH:mm format.');
  const temporalApi = getTemporal();
  const local = temporalApi.PlainDate.from(date, { overflow: 'reject' }).toPlainDateTime(temporalApi.PlainTime.from(time));
  const earlier = local.toZonedDateTime(timeZone, { disambiguation: 'earlier' });
  const later = local.toZonedDateTime(timeZone, { disambiguation: 'later' });
  const earlierMatches = earlier.toPlainDateTime().equals(local);
  const laterMatches = later.toPlainDateTime().equals(local);
  if (!earlierMatches && !laterMatches) return { kind: 'NONEXISTENT' };
  const earlierInstant = new Date(Number(earlier.epochNanoseconds / 1_000_000n));
  const laterInstant = new Date(Number(later.epochNanoseconds / 1_000_000n));
  if (earlierMatches && laterMatches && earlier.epochNanoseconds !== later.epochNanoseconds) {
    if (!resolution) return { kind: 'AMBIGUOUS', earlier: earlierInstant, later: laterInstant };
    return { kind: 'RESOLVED', instant: resolution === 'EARLIER' ? earlierInstant : laterInstant, ambiguous: true, resolution };
  }
  return { kind: 'RESOLVED', instant: earlierInstant, ambiguous: false };
}

export function intervalsOverlap(startA: Date, endA: Date, startB: Date, endB: Date): boolean {
  return startA.getTime() < endB.getTime() && startB.getTime() < endA.getTime();
}
