import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export const dateKey = (date: Date) => date.toISOString().slice(0, 10);
export function calendarDate(value: string) {
  const date = new Date(value + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date) || dateKey(date) !== value) {
    throw new BadRequestException('Use a valid calendar date.');
  }
  return date;
}
export function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}
export function localDate(instant: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  return calendarDate(['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-'));
}
export function period(date: Date, frequency: number) {
  const month = Math.floor(date.getUTCMonth() / frequency) * frequency;
  const start = new Date(Date.UTC(date.getUTCFullYear(), month, 1));
  const next = new Date(Date.UTC(date.getUTCFullYear(), month + frequency, 1));
  return { start, end: addDays(next, -1), next };
}
export function federalHolidays(year: number) {
  const day = (month: number, number: number) => new Date(Date.UTC(year, month - 1, number));
  const weekday = (month: number, target: number, ordinal: number) => {
    const first = day(month, ordinal < 0 ? 0 : 1);
    if (ordinal < 0) first.setUTCMonth(month, 0);
    return addDays(first, ordinal < 0 ? -((first.getUTCDay() - target + 7) % 7) : (target - first.getUTCDay() + 7) % 7 + (ordinal - 1) * 7);
  };
  const holidays: Array<[string, string, Date]> = [
    ['new-year', "New Year's Day", day(1, 1)],
    ['mlk', 'Birthday of Martin Luther King, Jr.', weekday(1, 1, 3)],
    ['washington', "Washington's Birthday", weekday(2, 1, 3)],
    ['memorial', 'Memorial Day', weekday(5, 1, -1)],
    ['independence', 'Independence Day', day(7, 4)],
    ['labor', 'Labor Day', weekday(9, 1, 1)],
    ['columbus', 'Columbus Day', weekday(10, 1, 2)],
    ['veterans', 'Veterans Day', day(11, 11)],
    ['thanksgiving', 'Thanksgiving Day', weekday(11, 4, 4)],
    ['christmas', 'Christmas Day', day(12, 25)]
  ];
  if (year >= 2021) holidays.push(['juneteenth', 'Juneteenth National Independence Day', day(6, 19)]);
  return holidays.map(([key, name, nominalDate]) => {
    const weekday = nominalDate.getUTCDay();
    const observed = addDays(nominalDate, weekday === 6 ? -1 : weekday === 0 ? 1 : 0);
    return { federalKey: `${year}:${key}`, name, nominalDate, startsOn: observed, endsOn: observed };
  });
}

export async function assertOpenDate(tx: Prisma.TransactionClient, organizationId: string, instant: Date) {
  if (!tx.holidayClosure) return;
  const organization = await tx.organization.findUniqueOrThrow({where: {id: organizationId}, select: {timezone: true}});
  const date = localDate(instant, organization.timezone);
  const closure = await tx.holidayClosure.findFirst({where: {organizationId, enabled: true, startsOn: {lte: date}, endsOn: {gte: date}}});
  if (closure) throw new ConflictException({reasonCode: 'HOLIDAY_CLOSURE', message: `${dateKey(date)} is closed for ${closure.name}.`});
}
