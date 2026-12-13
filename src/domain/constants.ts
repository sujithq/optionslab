import type { Currency, PortfolioDefaults, PricingAssumptions } from './models';

export const MINOR_UNITS_PER_UNIT = 100;
export const MAX_SAFE_MINOR_UNITS = Number.MAX_SAFE_INTEGER - 1;
export const MAX_OPTION_QUANTITY = 1_000_000;
export const MAX_CONTRACT_MULTIPLIER = 10_000;
export const SUPPORTED_CURRENCIES = ['EUR', 'USD'] as const;

export function isSupportedCurrency(value: unknown): value is Currency {
  return SUPPORTED_CURRENCIES.some((currency) => value === currency);
}

export const DEFAULT_PORTFOLIO: PortfolioDefaults = {
  startingCapitalCents: 1_000_000,
  durationMonths: 3,
  contractMultiplier: 100,
  benchmarkSymbol: 'TECH',
  currency: 'EUR',
  timeMode: 'calendar',
};

export const DEFAULT_PRICING_ASSUMPTIONS: PricingAssumptions = {
  annualVolatility: 0.25,
  riskFreeRate: 0,
  dividendYield: 0,
  dayCountDays: 365,
};

export const DEFAULT_UNDERLYINGS = [
  {
    symbol: 'TECH',
    name: 'Technology Lab',
    priceCents: 10_000,
    annualVolatility: 0.25,
  },
  {
    symbol: 'INDUSTRIAL',
    name: 'Industrial Lab',
    priceCents: 6_000,
    annualVolatility: 0.18,
  },
  {
    symbol: 'GROWTH',
    name: 'Growth Lab',
    priceCents: 15_000,
    annualVolatility: 0.45,
  },
] as const;

export const APPLICATION_VERSION = '0.1.0';
export const BACKUP_APPLICATION_ID = 'optionslab';
export const BACKUP_SCHEMA_VERSION = 2;
