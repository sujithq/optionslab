import { parseIsoDate } from '../dates';
import { ValidationError } from '../errors';

const TICKER_PATTERN = /^[A-Z][A-Z0-9.-]{0,23}$/;

export function normalizeManualTicker(value: string): string {
  const symbol = value.trim().toUpperCase();
  if (!TICKER_PATTERN.test(symbol)) {
    throw new ValidationError(
      'Ticker must start with a letter and contain only letters, numbers, dots, or hyphens.',
    );
  }
  return symbol;
}

export function observationTimestamp(date: string): string {
  parseIsoDate(date);
  return `${date}T00:00:00.000Z`;
}
