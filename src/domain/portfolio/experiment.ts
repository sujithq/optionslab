import {
  DEFAULT_PORTFOLIO,
  DEFAULT_PRICING_ASSUMPTIONS,
  DEFAULT_UNDERLYINGS,
  MAX_CONTRACT_MULTIPLIER,
  MAX_SAFE_MINOR_UNITS,
  isSupportedCurrency,
} from '../constants';
import { addCalendarMonths, parseIsoDate } from '../dates';
import { ValidationError } from '../errors';
import { seedFromString } from '../market/random';
import type {
  InitialDepositTransaction,
  MarketQuote,
  Portfolio,
  PortfolioDefaults,
  PortfolioStatus,
  PricingAssumptions,
  SimulationState,
  TimeMode,
  Underlying,
} from '../models';
import { createInitialDepositTransaction } from './transactions';

export interface CreateExperimentInput {
  id: string;
  depositTransactionId: string;
  name: string;
  startDate: string;
  timestamp: string;
  timeMode?: TimeMode;
  defaults?: Partial<PortfolioDefaults>;
  pricingAssumptions?: Partial<PricingAssumptions>;
}

export interface CreatedExperiment {
  portfolio: Portfolio;
  deposit: InitialDepositTransaction;
  underlyings: Underlying[];
  initialQuotes: MarketQuote[];
  simulationState: SimulationState;
}

export function createExperiment(input: CreateExperimentInput): CreatedExperiment {
  if (!input.id.trim() || !input.depositTransactionId.trim()) {
    throw new ValidationError('Experiment and deposit transaction IDs are required.');
  }
  if (!input.name.trim()) {
    throw new ValidationError('Experiment name is required.');
  }
  parseIsoDate(input.startDate);

  const defaults = { ...DEFAULT_PORTFOLIO, ...input.defaults };
  const pricingAssumptions = {
    ...DEFAULT_PRICING_ASSUMPTIONS,
    ...input.pricingAssumptions,
  };
  const dayCountDays: number = pricingAssumptions.dayCountDays;
  if (
    !Number.isFinite(pricingAssumptions.annualVolatility) ||
    pricingAssumptions.annualVolatility < 0 ||
    pricingAssumptions.annualVolatility > 5 ||
    !Number.isFinite(pricingAssumptions.riskFreeRate) ||
    pricingAssumptions.riskFreeRate < -1 ||
    pricingAssumptions.riskFreeRate > 1 ||
    !Number.isFinite(pricingAssumptions.dividendYield) ||
    pricingAssumptions.dividendYield < -1 ||
    pricingAssumptions.dividendYield > 1 ||
    dayCountDays !== 365
  ) {
    throw new ValidationError('Pricing assumptions are invalid.');
  }
  if (!isSupportedCurrency(defaults.currency)) {
    throw new ValidationError('Portfolio currency is not supported.');
  }
  if (
    !Number.isSafeInteger(defaults.startingCapitalCents) ||
    defaults.startingCapitalCents <= 0 ||
    defaults.startingCapitalCents > MAX_SAFE_MINOR_UNITS
  ) {
    throw new ValidationError('Starting capital must be a positive integer amount.');
  }
  if (!Number.isSafeInteger(defaults.durationMonths) || defaults.durationMonths < 1) {
    throw new ValidationError('Experiment duration must be at least one month.');
  }
  if (
    !Number.isSafeInteger(defaults.contractMultiplier) ||
    defaults.contractMultiplier < 1 ||
    defaults.contractMultiplier > MAX_CONTRACT_MULTIPLIER
  ) {
    throw new ValidationError('Contract multiplier must be positive.');
  }

  const portfolio: Portfolio = {
    id: input.id,
    name: input.name.trim(),
    status: 'active',
    timeMode: input.timeMode ?? defaults.timeMode,
    currency: defaults.currency,
    startingCapitalCents: defaults.startingCapitalCents,
    contractMultiplier: defaults.contractMultiplier,
    startDate: input.startDate,
    endDate: addCalendarMonths(input.startDate, defaults.durationMonths),
    simulationDate: input.startDate,
    benchmarkSymbol: defaults.benchmarkSymbol,
    pricingAssumptions,
    createdAt: input.timestamp,
    updatedAt: input.timestamp,
  };

  const underlyings: Underlying[] = DEFAULT_UNDERLYINGS.map((underlying) => ({
    id: `${input.id}:${underlying.symbol}`,
    portfolioId: input.id,
    symbol: underlying.symbol,
    name: underlying.name,
    source: 'simulated',
    currency: portfolio.currency,
    startingPriceCents: underlying.priceCents,
    annualVolatility: underlying.annualVolatility,
    isBenchmark: underlying.symbol === portfolio.benchmarkSymbol,
    createdAt: input.timestamp,
  }));
  const initialQuotes: MarketQuote[] = underlyings.map((underlying) => ({
    id: `${input.id}:${underlying.symbol}:${input.startDate}`,
    portfolioId: input.id,
    symbol: underlying.symbol,
    date: input.startDate,
    timestamp: input.timestamp,
    currency: portfolio.currency,
    priceCents: underlying.startingPriceCents,
    annualVolatility: underlying.annualVolatility,
    source: 'simulated',
    provenance: 'local-simulation',
  }));

  return {
    portfolio,
    deposit: createInitialDepositTransaction(
      portfolio,
      input.depositTransactionId,
      input.timestamp,
    ),
    underlyings,
    initialQuotes,
    simulationState: {
      portfolioId: input.id,
      rngState: seedFromString(`${input.id}:optionslab`),
      lastProcessedDate: input.startDate,
      updatedAt: input.timestamp,
    },
  };
}

export interface LifecycleTransition {
  status: PortfolioStatus;
  timestamp: string;
}

export function pausePortfolio(portfolio: Portfolio, timestamp: string): Portfolio {
  if (portfolio.status !== 'active') {
    throw new ValidationError(`Cannot pause a ${portfolio.status} portfolio.`);
  }
  return { ...portfolio, status: 'paused', updatedAt: timestamp };
}

export function resumePortfolio(portfolio: Portfolio, timestamp: string): Portfolio {
  if (portfolio.status !== 'paused') {
    throw new ValidationError(`Cannot resume a ${portfolio.status} portfolio.`);
  }
  return { ...portfolio, status: 'active', updatedAt: timestamp };
}

export function completePortfolio(portfolio: Portfolio, timestamp: string): Portfolio {
  if (portfolio.status !== 'active' && portfolio.status !== 'paused') {
    throw new ValidationError(`Cannot complete a ${portfolio.status} portfolio.`);
  }
  return {
    ...portfolio,
    status: 'completed',
    completedAt: timestamp,
    updatedAt: timestamp,
  };
}

export function archivePortfolio(portfolio: Portfolio, timestamp: string): Portfolio {
  if (portfolio.status === 'archived') {
    throw new ValidationError('Portfolio is already archived.');
  }
  return {
    ...portfolio,
    status: 'archived',
    archivedAt: timestamp,
    updatedAt: timestamp,
  };
}
