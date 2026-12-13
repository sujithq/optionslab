import { MAX_SAFE_MINOR_UNITS, MINOR_UNITS_PER_UNIT } from './constants';
import { ValidationError } from './errors';

const AMOUNT_PATTERN = /^(?:0|[1-9]\d*)(?:\.(\d{1,2}))?$/;

export function assertSafeMinorUnits(value: number, label = 'amount'): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(`${label} must be a safe integer minor-unit value.`);
  }

  if (Math.abs(value) > MAX_SAFE_MINOR_UNITS) {
    throw new ValidationError(`${label} exceeds the supported financial range.`);
  }
}

export function safeAdd(a: number, b: number, label = 'total'): number {
  assertSafeMinorUnits(a, `${label} operand`);
  assertSafeMinorUnits(b, `${label} operand`);
  const result = a + b;
  assertSafeMinorUnits(result, label);
  return result;
}

export function safeMultiply(a: number, b: number, label = 'product'): number {
  assertSafeMinorUnits(a, `${label} operand`);

  if (!Number.isSafeInteger(b)) {
    throw new ValidationError(`${label} multiplier must be an integer.`);
  }

  const result = a * b;
  assertSafeMinorUnits(result, label);
  return result;
}

export function parseMinorUnits(input: string, label = 'amount'): number {
  const normalized = input.trim();
  const match = AMOUNT_PATTERN.exec(normalized);

  if (!match) {
    throw new ValidationError(
      `${label} must use a non-negative number with at most two decimal places.`,
    );
  }

  const [unitsText, fractionText] = normalized.split('.');
  const units = Number(unitsText);
  const fraction = Number((fractionText ?? '').padEnd(2, '0'));
  const value = units * MINOR_UNITS_PER_UNIT + fraction;
  assertSafeMinorUnits(value, label);
  return value;
}

export function roundMinorUnits(decimalUnits: number, label = 'premium'): number {
  if (!Number.isFinite(decimalUnits) || decimalUnits < 0) {
    throw new ValidationError(`${label} must be a finite non-negative number.`);
  }

  const scaled = decimalUnits * MINOR_UNITS_PER_UNIT;
  const floor = Math.floor(scaled);
  const fraction = scaled - floor;
  const epsilon = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4;
  let rounded: number;

  if (Math.abs(fraction - 0.5) <= epsilon) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else {
    rounded = Math.round(scaled);
  }

  assertSafeMinorUnits(rounded, label);
  return rounded;
}

export function minorUnitsToDecimal(minorUnits: number): number {
  assertSafeMinorUnits(minorUnits);
  return minorUnits / MINOR_UNITS_PER_UNIT;
}

export function formatMoney(
  minorUnits: number,
  currency = 'EUR',
  locale = 'en-IE',
): string {
  assertSafeMinorUnits(minorUnits);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minorUnitsToDecimal(minorUnits));
}

export function formatSignedMoney(minorUnits: number, currency = 'EUR'): string {
  if (minorUnits > 0) {
    return `+${formatMoney(minorUnits, currency)}`;
  }
  return formatMoney(minorUnits, currency);
}
