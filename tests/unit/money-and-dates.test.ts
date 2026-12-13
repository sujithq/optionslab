import { describe, expect, it } from 'vitest';

import {
  addCalendarMonths,
  addDays,
  daysBetween,
  FixedClock,
  parseIsoDate,
  timeToExpiryYears,
} from '../../src/domain/dates';
import { ValidationError } from '../../src/domain/errors';
import {
  parseMinorUnits,
  roundMinorUnits,
  safeAdd,
  safeMultiply,
} from '../../src/domain/money';

describe('integer money handling', () => {
  it('parses decimal input into exact integer minor units', () => {
    expect(parseMinorUnits('0')).toBe(0);
    expect(parseMinorUnits('5')).toBe(500);
    expect(parseMinorUnits('5.1')).toBe(510);
    expect(parseMinorUnits('123456.78')).toBe(12_345_678);
  });

  it('rejects ambiguous or unsafe money input', () => {
    expect(() => parseMinorUnits('1.999')).toThrow(ValidationError);
    expect(() => parseMinorUnits('-1')).toThrow(ValidationError);
    expect(() => parseMinorUnits('1e3')).toThrow(ValidationError);
    expect(() => safeAdd(Number.MAX_SAFE_INTEGER, 1)).toThrow(ValidationError);
    expect(() => safeMultiply(Number.MAX_SAFE_INTEGER, 2)).toThrow(ValidationError);
  });

  it('uses half-to-even rounding for theoretical premiums', () => {
    expect(roundMinorUnits(1.245)).toBe(124);
    expect(roundMinorUnits(1.255)).toBe(126);
    expect(roundMinorUnits(1.251)).toBe(125);
  });
});

describe('UTC calendar date helpers', () => {
  it('adds calendar days and months without local timezone drift', () => {
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addCalendarMonths('2027-01-31', 3)).toBe('2027-04-30');
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('uses ACT/365', () => {
    expect(timeToExpiryYears('2027-01-01', '2027-01-11')).toBeCloseTo(10 / 365, 12);
  });

  it('rejects invalid dates and supports an injected fixed clock', () => {
    expect(() => parseIsoDate('2027-02-29')).toThrow(ValidationError);
    expect(new FixedClock('2027-03-15').today()).toBe('2027-03-15');
  });
});
