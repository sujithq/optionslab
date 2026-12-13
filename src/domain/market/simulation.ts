import { addDays, compareIsoDates, parseIsoDate } from '../dates';
import { ValidationError } from '../errors';
import { assertSafeMinorUnits, roundMinorUnits } from '../money';
import type { MarketQuote, Underlying } from '../models';
import { nextStandardNormal } from './random';

const TRADING_DAYS_PER_YEAR = 365;

export interface SimulatePriceInput {
  priceCents: number;
  annualVolatility: number;
  annualDrift?: number;
  rngState: number;
}

export interface SimulatePriceResult {
  priceCents: number;
  changePercent: number;
  rngState: number;
}

function assertSimulationInput(input: SimulatePriceInput): void {
  assertSafeMinorUnits(input.priceCents, 'underlying price');
  if (input.priceCents <= 0) {
    throw new ValidationError('Underlying price must be positive.');
  }
  if (
    !Number.isFinite(input.annualVolatility) ||
    input.annualVolatility < 0 ||
    input.annualVolatility > 5
  ) {
    throw new ValidationError('Annual volatility must be between 0 and 5.');
  }
  if (
    input.annualDrift !== undefined &&
    (!Number.isFinite(input.annualDrift) ||
      input.annualDrift < -1 ||
      input.annualDrift > 1)
  ) {
    throw new ValidationError('Annual drift must be between -1 and 1.');
  }
}

export function simulateNextDailyPrice(input: SimulatePriceInput): SimulatePriceResult {
  assertSimulationInput(input);
  if (input.annualVolatility === 0) {
    const drift = input.annualDrift ?? 0;
    const priceCents = roundMinorUnits(
      (input.priceCents / 100) * Math.exp(drift / TRADING_DAYS_PER_YEAR),
    );
    return {
      priceCents,
      changePercent: priceCents / input.priceCents - 1,
      rngState: input.rngState,
    };
  }

  const drift = input.annualDrift ?? 0;
  const timeStep = 1 / TRADING_DAYS_PER_YEAR;
  const normal = nextStandardNormal(input.rngState);
  const exponent =
    (drift - 0.5 * input.annualVolatility * input.annualVolatility) * timeStep +
    input.annualVolatility * Math.sqrt(timeStep) * normal.value;
  const rawPriceCents = Math.max(1, input.priceCents * Math.exp(exponent));
  const priceCents = roundMinorUnits(rawPriceCents / 100);
  assertSafeMinorUnits(priceCents, 'simulated underlying price');

  return {
    priceCents: Math.max(1, priceCents),
    changePercent: Math.max(1, priceCents) / input.priceCents - 1,
    rngState: normal.state,
  };
}

export interface AdvanceUnderlyingInput {
  portfolioId: string;
  underlying: Underlying;
  latestQuote: MarketQuote;
  rngState: number;
  timestamp: string;
}

export interface AdvanceUnderlyingResult {
  quote: MarketQuote;
  rngState: number;
}

export function simulateNextUnderlyingQuote(
  input: AdvanceUnderlyingInput,
): AdvanceUnderlyingResult {
  parseIsoDate(input.latestQuote.date);
  if (
    input.latestQuote.portfolioId !== input.portfolioId ||
    input.latestQuote.symbol !== input.underlying.symbol
  ) {
    throw new ValidationError('Quote and underlying identities must match.');
  }

  const simulation = simulateNextDailyPrice({
    priceCents: input.latestQuote.priceCents,
    annualVolatility: input.underlying.annualVolatility,
    rngState: input.rngState,
  });
  const date = addDays(input.latestQuote.date, 1);

  return {
    quote: {
      id: `${input.portfolioId}:${input.underlying.symbol}:${date}`,
      portfolioId: input.portfolioId,
      symbol: input.underlying.symbol,
      date,
      timestamp: input.timestamp,
      priceCents: simulation.priceCents,
      annualVolatility: input.underlying.annualVolatility,
      source: 'simulated',
    },
    rngState: simulation.rngState,
  };
}

export function datesToAdvance(fromDate: string, targetDate: string): string[] {
  const days = Math.max(0, compareIsoDates(targetDate, fromDate));
  return Array.from({ length: days }, (_, index) => addDays(fromDate, index + 1));
}
