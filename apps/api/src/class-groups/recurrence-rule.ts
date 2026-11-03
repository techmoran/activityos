import { BadRequestException } from '@nestjs/common';
import { RecurrenceFrequency, RecurrencePattern } from '@prisma/client';

export interface RecurrenceRuleInput {
  frequency?: RecurrenceFrequency;
  pattern?: RecurrencePattern;
  intervalWeeks?: number;
  intervalMonths?: number;
  weekdays?: number[];
  dayOfMonth?: number;
  ordinal?: number;
  weekday?: number;
}

export interface NormalizedRecurrenceRule {
  frequency: RecurrenceFrequency;
  pattern: RecurrencePattern;
  interval: number;
  weekdayMask: number | null;
  dayOfMonth: number | null;
  ordinal: number | null;
  weekday: number | null;
  weekdays: number[];
}

function invalid(field: string, message: string): never {
  throw new BadRequestException({ message: 'Invalid recurrence rule', fields: { [field]: message } });
}

/** Validates mutually exclusive structured rule fields and maps them to schema columns. */
export function normalizeRecurrenceRule(input: RecurrenceRuleInput, defaultWeekday?: number): NormalizedRecurrenceRule {
  const frequency = input.frequency ?? RecurrenceFrequency.WEEKLY;
  if (frequency === RecurrenceFrequency.WEEKLY) {
    if (input.pattern !== undefined && input.pattern !== RecurrencePattern.WEEKLY_DAYS) {
      invalid('pattern', 'Weekly frequency requires the WEEKLY_DAYS pattern.');
    }
    if (input.intervalMonths !== undefined) invalid('intervalMonths', 'Choose either weekly or monthly interval, not both.');
    if (input.dayOfMonth !== undefined || input.ordinal !== undefined || input.weekday !== undefined) {
      invalid('pattern', 'Monthly pattern fields cannot be used with weekly recurrence.');
    }
    const interval = input.intervalWeeks ?? 1;
    if (!Number.isInteger(interval) || interval < 1 || interval > 52) invalid('intervalWeeks', 'Weekly interval must be a whole number from 1 to 52.');
    const weekdays = input.weekdays ?? (defaultWeekday === undefined ? [] : [defaultWeekday]);
    if (weekdays.length < 1 || weekdays.length > 7 || weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7) || new Set(weekdays).size !== weekdays.length) {
      invalid('weekdays', 'Select one or more unique weekdays from Monday (1) through Sunday (7).');
    }
    return {
      frequency, pattern: RecurrencePattern.WEEKLY_DAYS, interval,
      weekdayMask: weekdays.reduce((mask, day) => mask | (1 << (day - 1)), 0),
      dayOfMonth: null, ordinal: null, weekday: null, weekdays
    };
  }

  if (frequency !== RecurrenceFrequency.MONTHLY) invalid('frequency', 'Choose weekly or monthly recurrence.');
  if (input.intervalWeeks !== undefined) invalid('intervalWeeks', 'Choose either weekly or monthly interval, not both.');
  if (input.weekdays !== undefined) invalid('weekdays', 'Weekly weekday lists cannot be used with monthly recurrence.');
  const interval = input.intervalMonths ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 12) invalid('intervalMonths', 'Monthly interval must be a whole number from 1 to 12.');
  const pattern = input.pattern;
  if (!pattern || pattern === RecurrencePattern.WEEKLY_DAYS) invalid('pattern', 'Choose a monthly day, ordinal weekday, last weekday, or last day pattern.');

  let dayOfMonth: number | null = null;
  let ordinal: number | null = null;
  let weekday: number | null = null;
  if (pattern === RecurrencePattern.MONTHLY_DAY_OF_MONTH) {
    if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth! < 1 || input.dayOfMonth! > 31 || input.ordinal !== undefined || input.weekday !== undefined) {
      invalid('dayOfMonth', 'Choose a day from 1 to 31 only for this pattern.');
    }
    dayOfMonth = input.dayOfMonth!;
  } else if (pattern === RecurrencePattern.MONTHLY_NTH_WEEKDAY) {
    if (!Number.isInteger(input.ordinal) || input.ordinal! < 1 || input.ordinal! > 5) invalid('ordinal', 'Choose the first through fifth weekday. A missing fifth weekday is skipped.');
    if (!Number.isInteger(input.weekday) || input.weekday! < 1 || input.weekday! > 7) invalid('weekday', 'Choose a weekday from Monday (1) through Sunday (7).');
    if (input.dayOfMonth !== undefined) invalid('dayOfMonth', 'Day of month does not apply to an ordinal weekday pattern.');
    ordinal = input.ordinal!;
    weekday = input.weekday!;
  } else if (pattern === RecurrencePattern.MONTHLY_LAST_WEEKDAY) {
    if (!Number.isInteger(input.weekday) || input.weekday! < 1 || input.weekday! > 7 || input.dayOfMonth !== undefined || input.ordinal !== undefined) {
      invalid('weekday', 'Choose a weekday only for the last-weekday pattern.');
    }
    weekday = input.weekday!;
  } else if (pattern === RecurrencePattern.MONTHLY_LAST_DAY) {
    if (input.dayOfMonth !== undefined || input.ordinal !== undefined || input.weekday !== undefined) {
      invalid('pattern', 'The last-day pattern does not take day-of-month or weekday fields.');
    }
  } else {
    invalid('pattern', 'Unsupported recurrence pattern.');
  }

  return { frequency, pattern, interval, weekdayMask: null, dayOfMonth, ordinal, weekday, weekdays: [] };
}
