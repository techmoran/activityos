import { calculateOccurrences, RecurrenceDefinition } from './recurrence-calculator';

const base: RecurrenceDefinition = {
  frequency: 'WEEKLY', pattern: 'WEEKLY_DAYS', interval: 1, weekdayMask: 1 << 1,
  dayOfMonth: null, ordinal: null, weekday: null,
  anchorLocalDate: '2026-01-05', effectiveFrom: '2026-01-05', effectiveTo: null,
  startTime: '17:00', endTime: '18:00', ambiguousTimeResolution: 'EARLIER'
};

describe('calculateWeeklyOccurrences', () => {
  it('projects every other week on multiple weekdays from the anchor week', () => {
    const result = calculateOccurrences({ ...base, interval: 2, weekdayMask: (1 << 1) | (1 << 3) }, '2026-01-05', '2026-01-25', 'America/Los_Angeles');
    expect(result.occurrences.map((item) => item.date)).toEqual(['2026-01-06', '2026-01-08', '2026-01-20', '2026-01-22']);
  });

  it('keeps every-three-week cadence stable when a version starts mid-cycle', () => {
    const transitioned = { ...base, interval: 3, weekdayMask: 1, effectiveFrom: '2026-01-19', anchorLocalDate: '2026-01-05' };
    const result = calculateOccurrences(transitioned, '2026-01-19', '2026-02-15', 'America/Los_Angeles');
    expect(result.occurrences.map((item) => item.date)).toEqual(['2026-01-26', '2026-02-16'].filter((date) => date <= '2026-02-15'));
  });

  it('treats effective ranges as half-open and does not emit dates before the anchor', () => {
    const rule = { ...base, anchorLocalDate: '2026-01-05', effectiveFrom: '2026-01-06', effectiveTo: '2026-01-20' };
    const result = calculateOccurrences(rule, '2026-01-05', '2026-01-27', 'America/Los_Angeles');
    expect(result.occurrences.map((item) => item.date)).toEqual(['2026-01-06', '2026-01-13']);
  });

  it('uses the configured earlier/later policy for fall-back ambiguity', () => {
    const rule = { ...base, weekdayMask: 1 << 6, anchorLocalDate: '2026-10-26', effectiveFrom: '2026-10-26', startTime: '01:30', endTime: '02:30' };
    const earlier = calculateOccurrences(rule, '2026-11-01', '2026-11-01', 'America/Los_Angeles').occurrences[0];
    const later = calculateOccurrences({ ...rule, ambiguousTimeResolution: 'LATER' }, '2026-11-01', '2026-11-01', 'America/Los_Angeles').occurrences[0];
    expect(earlier).toMatchObject({ date: '2026-11-01', ambiguous: true, ambiguousTimeResolution: 'EARLIER' });
    expect(later.ambiguousTimeResolution).toBe('LATER');
    expect(new Date(later.startsAt).getTime() - new Date(earlier.startsAt).getTime()).toBe(3_600_000);
  });

  it('reports a spring-forward local time gap as skipped without emitting an occurrence', () => {
    const rule = { ...base, weekdayMask: 1 << 6, anchorLocalDate: '2026-03-02', effectiveFrom: '2026-03-02', startTime: '02:30', endTime: '03:30' };
    const result = calculateOccurrences(rule, '2026-03-08', '2026-03-08', 'America/Los_Angeles');
    expect(result.occurrences).toEqual([]);
    expect(result.skipped).toEqual([{ date: '2026-03-08', reason: 'DST_GAP' }]);
  });

  it('applies pause dates in the organization local calendar across a DST transition', () => {
    const rule = { ...base, weekdayMask: 1 << 6, anchorLocalDate: '2026-03-02', effectiveFrom: '2026-03-02', startTime: '02:30', endTime: '03:30' };
    const result = calculateOccurrences(rule, '2026-03-08', '2026-03-08', 'America/Los_Angeles', [
      { id: 'dst-pause', startsOn: '2026-03-08', endsBefore: '2026-03-09' }
    ]);
    expect(result.occurrences).toEqual([]);
    expect(result.skipped).toEqual([{ date: '2026-03-08', reason: 'PAUSED', pauseId: 'dst-pause', pauseStartsOn: '2026-03-08', pauseEndsBefore: '2026-03-09' }]);
  });

  it('is deterministic across repeated calculations', () => {
    const args: [RecurrenceDefinition, string, string, string] = [{ ...base, weekdayMask: 10 }, '2026-01-05', '2026-02-01', 'America/Los_Angeles'];
    expect(calculateOccurrences(...args)).toEqual(calculateOccurrences(...args));
  });

  it('suppresses weekly and biweekly occurrences inside half-open pause intervals', () => {
    const weekly = calculateOccurrences({ ...base, weekdayMask: 1 }, '2026-01-05', '2026-01-26', 'America/Los_Angeles', [
      { id: 'pause-1', startsOn: '2026-01-12', endsBefore: '2026-01-19' }
    ]);
    expect(weekly.occurrences.map((item) => item.date)).toEqual(['2026-01-05', '2026-01-19', '2026-01-26']);
    expect(weekly.skipped).toEqual([{ date: '2026-01-12', reason: 'PAUSED', pauseId: 'pause-1', pauseStartsOn: '2026-01-12', pauseEndsBefore: '2026-01-19' }]);

    const biweeklyRule = { ...base, interval: 2 };
    const biweekly = calculateOccurrences(biweeklyRule, '2026-01-05', '2026-01-26', 'America/Los_Angeles', [
      { id: 'pause-2', startsOn: '2026-01-20', endsBefore: null }
    ]);
    expect(biweekly.occurrences.map((item) => item.date)).toEqual(['2026-01-06']);
    expect(biweekly.skipped.map((item) => item.date)).toEqual(['2026-01-20']);
  });

  it.each([
    [{ ...base, interval: 0 }, 'interval'],
    [{ ...base, weekdayMask: 0 }, 'weekday'],
    [{ ...base, endTime: '16:00' }, 'time'],
    [{ ...base, anchorLocalDate: '2026-01-06' }, 'anchor'],
    [{ ...base, effectiveTo: '2026-01-05' }, 'effective']
  ])('rejects invalid recurrence definitions (%s)', (rule) => {
    expect(() => calculateOccurrences(rule as RecurrenceDefinition, '2026-01-05', '2026-01-11', 'America/Los_Angeles')).toThrow();
  });
});

const monthlyBase: RecurrenceDefinition = {
  frequency: 'MONTHLY', pattern: 'MONTHLY_DAY_OF_MONTH', interval: 1, weekdayMask: null,
  dayOfMonth: 15, ordinal: null, weekday: null,
  anchorLocalDate: '2026-01-01', effectiveFrom: '2026-01-01', effectiveTo: null,
  startTime: '17:00', endTime: '18:00', ambiguousTimeResolution: 'EARLIER'
};

describe('monthly recurrence', () => {
  it('runs on the fifteenth and skips nonexistent day 31 occurrences', () => {
    const fifteenth = ['2026-01', '2026-02'].flatMap((month) => calculateOccurrences(monthlyBase, `${month}-01`, `${month}-${month.endsWith('02') ? '28' : '31'}`, 'America/Los_Angeles').occurrences);
    expect(fifteenth.map((item) => item.date)).toEqual(['2026-01-15', '2026-02-15']);
    const day31Rule = { ...monthlyBase, dayOfMonth: 31 };
    const thirtyFirst = ['2026-01', '2026-02', '2026-03'].flatMap((month) => calculateOccurrences(day31Rule, `${month}-01`, `${month}-${month.endsWith('02') ? '28' : month.endsWith('03') ? '31' : '31'}`, 'America/Los_Angeles').occurrences);
    expect(thirtyFirst.map((item) => item.date)).toEqual(['2026-01-31', '2026-03-31']);
  });

  it('calculates the last calendar day including February in leap and common years', () => {
    const rule = { ...monthlyBase, pattern: 'MONTHLY_LAST_DAY' as const, dayOfMonth: null, anchorLocalDate: '2024-02-01', effectiveFrom: '2024-02-01' };
    const leap = ['2024-02', '2024-03'].flatMap((month) => calculateOccurrences(rule, `${month}-01`, `${month}-${month.endsWith('02') ? '29' : '31'}`, 'America/Los_Angeles').occurrences);
    const commonRule = { ...rule, anchorLocalDate: '2023-02-01', effectiveFrom: '2023-02-01' };
    const common = ['2023-02', '2023-03'].flatMap((month) => calculateOccurrences(commonRule, `${month}-01`, `${month}-${month.endsWith('02') ? '28' : '31'}`, 'America/Los_Angeles').occurrences);
    expect(leap.map((item) => item.date)).toEqual(['2024-02-29', '2024-03-31']);
    expect(common.map((item) => item.date)).toEqual(['2023-02-28', '2023-03-31']);
  });

  it('calculates first Saturday, second Wednesday, and last Friday as distinct patterns', () => {
    const firstRule = { ...monthlyBase, pattern: 'MONTHLY_NTH_WEEKDAY' as const, dayOfMonth: null, ordinal: 1, weekday: 6 };
    const secondRule = { ...monthlyBase, pattern: 'MONTHLY_NTH_WEEKDAY' as const, dayOfMonth: null, ordinal: 2, weekday: 3 };
    const lastRule = { ...monthlyBase, pattern: 'MONTHLY_LAST_WEEKDAY' as const, dayOfMonth: null, weekday: 5 };
    const monthlyDates = (rule: RecurrenceDefinition) => ['2026-01', '2026-02'].flatMap((month) => calculateOccurrences(rule, `${month}-01`, `${month}-${month.endsWith('02') ? '28' : '31'}`, 'America/Los_Angeles').occurrences.map((item) => item.date));
    expect(monthlyDates(firstRule)).toEqual(['2026-01-03', '2026-02-07']);
    expect(monthlyDates(secondRule)).toEqual(['2026-01-14', '2026-02-11']);
    expect(monthlyDates(lastRule)).toEqual(['2026-01-30', '2026-02-27']);
  });

  it('skips a fifth weekday when the month has only four', () => {
    const fifthFriday = { ...monthlyBase, pattern: 'MONTHLY_NTH_WEEKDAY' as const, dayOfMonth: null, ordinal: 5, weekday: 5 };
    expect(calculateOccurrences(fifthFriday, '2026-02-01', '2026-02-28', 'America/Los_Angeles').occurrences).toEqual([]);
    expect(calculateOccurrences(fifthFriday, '2026-05-01', '2026-05-31', 'America/Los_Angeles').occurrences.map((item) => item.date)).toEqual(['2026-05-29']);
  });

  it('anchors two- and three-month intervals to the original anchor month across versions', () => {
    const everyTwoRule = { ...monthlyBase, interval: 2 };
    const everyTwo = ['2026-01', '2026-03', '2026-05'].flatMap((month) => calculateOccurrences(everyTwoRule, `${month}-01`, `${month}-31`, 'America/Los_Angeles').occurrences);
    expect(everyTwo.map((item) => item.date)).toEqual(['2026-01-15', '2026-03-15', '2026-05-15']);
    const middleVersion = { ...monthlyBase, interval: 3, effectiveFrom: '2026-02-01' };
    const everyThree = ['2026-04', '2026-07'].flatMap((month) => calculateOccurrences(middleVersion, `${month}-01`, `${month}-${month.endsWith('04') ? '30' : '31'}`, 'America/Los_Angeles').occurrences);
    expect(everyThree.map((item) => item.date)).toEqual(['2026-04-15', '2026-07-15']);
  });

  it('applies half-open effective boundaries', () => {
    const rule = { ...monthlyBase, effectiveFrom: '2026-02-01', effectiveTo: '2026-04-15' };
    const within = [calculateOccurrences(rule, '2026-02-01', '2026-03-15', 'America/Los_Angeles'), calculateOccurrences(rule, '2026-03-16', '2026-04-30', 'America/Los_Angeles')].flatMap((result) => result.occurrences.map((item) => item.date));
    expect(within).toEqual(['2026-02-15', '2026-03-15']);
  });

  it('applies the existing DST gap and fall-back policies to monthly dates', () => {
    const spring = { ...monthlyBase, pattern: 'MONTHLY_NTH_WEEKDAY' as const, dayOfMonth: null, ordinal: 2, weekday: 7, startTime: '02:30', endTime: '03:30' };
    const gap = calculateOccurrences(spring, '2026-03-01', '2026-03-31', 'America/Los_Angeles');
    expect(gap.skipped).toEqual([{ date: '2026-03-08', reason: 'DST_GAP' }]);
    const fall = { ...spring, ordinal: 1, startTime: '01:30', endTime: '02:30', anchorLocalDate: '2026-11-01', effectiveFrom: '2026-11-01' };
    const folded = calculateOccurrences(fall, '2026-11-01', '2026-11-30', 'America/Los_Angeles').occurrences[0];
    expect(folded).toMatchObject({ date: '2026-11-01', ambiguous: true, ambiguousTimeResolution: 'EARLIER' });
  });

  it('suppresses monthly occurrences during a pause and resumes on the original cadence', () => {
    const rule = { ...monthlyBase, dayOfMonth: 15 };
    const pause = { id: 'pause-monthly', startsOn: '2026-02-01', endsBefore: '2026-04-15' };
    const januaryAndFebruary = calculateOccurrences(rule, '2026-01-01', '2026-02-25', 'America/Los_Angeles', [pause]);
    const marchAndApril = calculateOccurrences(rule, '2026-03-01', '2026-04-25', 'America/Los_Angeles', [pause]);
    expect([...januaryAndFebruary.occurrences, ...marchAndApril.occurrences].map((item) => item.date)).toEqual(['2026-01-15', '2026-04-15']);
    const skipped = [...januaryAndFebruary.skipped, ...marchAndApril.skipped];
    expect(skipped.map((item) => item.date)).toEqual(['2026-02-15', '2026-03-15']);
    expect(skipped.every((item) => item.reason === 'PAUSED')).toBe(true);
  });

  it('rejects mutually exclusive monthly fields and invalid monthly intervals', () => {
    expect(() => calculateOccurrences({ ...monthlyBase, interval: 13 }, '2026-01-01', '2026-01-31', 'America/Los_Angeles')).toThrow(/1–12/);
    expect(() => calculateOccurrences({ ...monthlyBase, weekdayMask: 2 }, '2026-01-01', '2026-01-31', 'America/Los_Angeles')).toThrow(/no weekly weekdays/);
    expect(() => calculateOccurrences({ ...monthlyBase, pattern: 'MONTHLY_LAST_DAY', weekday: 2 }, '2026-01-01', '2026-01-31', 'America/Los_Angeles')).toThrow(/pattern fields/);
  });
});
