import {
  getGenerationDates,
  getCalendarDates,
  getIsoWeekday,
  intervalsOverlap,
  resolveLocalDateTime
} from './session-time';

describe('session timezone and range utilities', () => {
  it('matches ISO weekdays with Monday equal to one and Sunday equal to seven', () => {
    expect(getIsoWeekday('2026-03-02')).toBe(1);
    expect(getIsoWeekday('2026-03-08')).toBe(7);
  });

  it('converts normal local wall-clock times to UTC using the IANA zone rules', () => {
    const result = resolveLocalDateTime('2026-01-05', '17:00', 'America/Los_Angeles');
    expect(result).toMatchObject({ kind: 'RESOLVED', ambiguous: false });
    if (result.kind === 'RESOLVED') expect(result.instant.toISOString()).toBe('2026-01-06T01:00:00.000Z');
  });

  it('detects and does not resolve a nonexistent spring-forward local time', () => {
    expect(resolveLocalDateTime('2026-03-08', '02:30', 'America/Los_Angeles')).toEqual({ kind: 'NONEXISTENT' });
  });

  it('requires explicit earlier/later resolution for an ambiguous fall-back time', () => {
    const unresolved = resolveLocalDateTime('2026-11-01', '01:30', 'America/Los_Angeles');
    expect(unresolved.kind).toBe('AMBIGUOUS');
    if (unresolved.kind === 'AMBIGUOUS') {
      expect(unresolved.earlier.toISOString()).toBe('2026-11-01T08:30:00.000Z');
      expect(unresolved.later.toISOString()).toBe('2026-11-01T09:30:00.000Z');
      expect(unresolved.later.getTime() - unresolved.earlier.getTime()).toBe(60 * 60 * 1000);
    }
    expect(resolveLocalDateTime('2026-11-01', '01:30', 'America/Los_Angeles', 'EARLIER')).toMatchObject({
      kind: 'RESOLVED', ambiguous: true, resolution: 'EARLIER', instant: new Date('2026-11-01T08:30:00.000Z')
    });
    expect(resolveLocalDateTime('2026-11-01', '01:30', 'America/Los_Angeles', 'LATER')).toMatchObject({
      kind: 'RESOLVED', ambiguous: true, resolution: 'LATER', instant: new Date('2026-11-01T09:30:00.000Z')
    });
  });

  it('rejects invalid timezone identifiers and invalid ranges', () => {
    expect(() => resolveLocalDateTime('2026-01-05', '17:00', 'Not/A_Timezone')).toThrow(/IANA/);
    expect(() => getGenerationDates('2026-02-30', '2026-03-01', 'America/Los_Angeles', '2026-03-01')).toThrow(/valid calendar date/);
    expect(() => getGenerationDates('2026-03-02', '2026-03-01', 'America/Los_Angeles', '2026-03-01')).toThrow(/on or after/);
    expect(() => getGenerationDates('2026-02-28', '2026-03-01', 'America/Los_Angeles', '2026-03-01')).toThrow(/today or future/);
    expect(() => getGenerationDates('2026-03-01', '2026-04-26', 'America/Los_Angeles', '2026-03-01')).toThrow(/next 56/);
  });

  it('allows at most 56 local calendar dates in the rolling eight-week horizon', () => {
    const dates = getGenerationDates('2026-03-01', '2026-04-25', 'America/Los_Angeles', '2026-03-01');
    expect(dates).toHaveLength(56);
    expect(dates[0]).toBe('2026-03-01');
    expect(dates[55]).toBe('2026-04-25');
  });

  it('validates bounded calendar weeks while allowing previously elapsed local dates', () => {
    expect(getCalendarDates('2026-03-02', '2026-03-08', 'America/Los_Angeles')).toHaveLength(7);
    expect(() => getCalendarDates('2026-03-02', '2026-03-09', 'America/Los_Angeles')).toThrow(/cannot exceed 7/);
    expect(() => getCalendarDates('2026-02-30', '2026-03-01', 'America/Los_Angeles')).toThrow(/valid calendar date/);
    expect(() => getCalendarDates('2026-03-01', '2026-03-07', 'Not/A_Timezone')).toThrow(/IANA/);
  });

  it('treats adjacent session times as non-overlapping and true intersections as conflicts', () => {
    const one = new Date('2026-01-05T17:00:00.000Z');
    const two = new Date('2026-01-05T18:00:00.000Z');
    const three = new Date('2026-01-05T19:00:00.000Z');
    expect(intervalsOverlap(one, two, two, three)).toBe(false);
    expect(intervalsOverlap(one, three, two, three)).toBe(true);
  });
});
