import { ValidationError } from './errors';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MILLISECONDS = 86_400_000;

export interface Clock {
  today(): string;
}

export function parseIsoDate(value: string): Date {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    throw new ValidationError(`"${value}" is not an ISO calendar date.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new ValidationError(`"${value}" is not a valid calendar date.`);
  }

  return date;
}

export function toIsoDate(date: Date): string {
  if (!Number.isFinite(date.getTime())) {
    throw new ValidationError('Cannot convert an invalid timestamp to a date.');
  }
  return date.toISOString().slice(0, 10);
}

export function isoDateToEpochDay(value: string): number {
  return Math.floor(parseIsoDate(value).getTime() / DAY_MILLISECONDS);
}

export function epochDayToIsoDate(epochDay: number): string {
  if (!Number.isSafeInteger(epochDay)) {
    throw new ValidationError('Epoch day must be an integer.');
  }
  return toIsoDate(new Date(epochDay * DAY_MILLISECONDS));
}

export function addDays(value: string, days: number): string {
  if (!Number.isSafeInteger(days)) {
    throw new ValidationError('Day progression must use a whole number of days.');
  }
  return epochDayToIsoDate(isoDateToEpochDay(value) + days);
}

export function addCalendarMonths(value: string, months: number): string {
  if (!Number.isSafeInteger(months)) {
    throw new ValidationError('Calendar month progression must be an integer.');
  }

  const date = parseIsoDate(value);
  const day = date.getUTCDate();
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  );
  const finalDay = Math.min(
    day,
    new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
    ).getUTCDate(),
  );
  target.setUTCDate(finalDay);
  return toIsoDate(target);
}

export function compareIsoDates(left: string, right: string): number {
  return isoDateToEpochDay(left) - isoDateToEpochDay(right);
}

export function daysBetween(from: string, to: string): number {
  return isoDateToEpochDay(to) - isoDateToEpochDay(from);
}

export function timeToExpiryYears(
  valuationDate: string,
  expirationDate: string,
): number {
  return Math.max(0, daysBetween(valuationDate, expirationDate)) / 365;
}

export class SystemClock implements Clock {
  today(): string {
    return toIsoDate(new Date());
  }
}

export class FixedClock implements Clock {
  constructor(private readonly date: string) {
    parseIsoDate(date);
  }

  today(): string {
    return this.date;
  }
}
