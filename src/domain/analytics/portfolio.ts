import { FinancialInvariantError, ValidationError } from '../errors';
import { safeAdd, safeMultiply } from '../money';
import type {
  DailySnapshot,
  LedgerTransaction,
  OptionContract,
  Portfolio,
  PortfolioProjection,
  PositionProjection,
  RealizedTrade,
} from '../models';
import { optionIntrinsicValueCents, priceContract } from '../options/pricing';

export interface PositionValuation {
  position: PositionProjection;
  premiumPerShareCents: number;
  marketValueCents: number;
  unrealizedPnlCents: number;
  intrinsicValuePerShareCents: number;
  timeValuePerShareCents: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  rho: number;
}

export interface PortfolioMetrics {
  cashCents: number;
  investedPremiumCents: number;
  optionsMarketValueCents: number;
  accountValueCents: number;
  totalPnlCents: number;
  realizedPnlCents: number;
  unrealizedPnlCents: number;
  returnPercent: number;
  openPositions: number;
  openContracts: number;
  valuations: PositionValuation[];
}

export function positionValue(
  portfolio: Portfolio,
  position: PositionProjection,
  underlyingPriceCents: number,
  annualVolatility = portfolio.pricingAssumptions.annualVolatility,
): PositionValuation {
  const pricing = priceContract(
    position.contract,
    underlyingPriceCents,
    portfolio.simulationDate,
    {
      ...portfolio.pricingAssumptions,
      annualVolatility,
    },
    position.openQuantity,
  );
  const intrinsic = optionIntrinsicValueCents(underlyingPriceCents, position.contract);
  const marketValueCents = safeMultiply(
    safeMultiply(pricing.premiumPerShareCents, position.contract.multiplier),
    position.openQuantity,
  );

  return {
    position,
    premiumPerShareCents: pricing.premiumPerShareCents,
    marketValueCents,
    unrealizedPnlCents: marketValueCents - position.costBasisCents,
    intrinsicValuePerShareCents: intrinsic,
    timeValuePerShareCents: pricing.premiumPerShareCents - intrinsic,
    delta: pricing.delta,
    gamma: pricing.gamma,
    theta: pricing.theta,
    vega: pricing.vega,
    rho: pricing.rho,
  };
}

export function calculatePortfolioMetrics(
  portfolio: Portfolio,
  projection: PortfolioProjection,
  underlyingPricesCents: ReadonlyMap<string, number>,
  annualVolatilities: ReadonlyMap<string, number> = new Map(),
): PortfolioMetrics {
  const valuations = projection.positions.map((position) => {
    const underlyingPriceCents = underlyingPricesCents.get(
      position.contract.underlyingSymbol,
    );
    if (underlyingPriceCents === undefined) {
      throw new ValidationError(
        `Missing ${position.contract.underlyingSymbol} quote for valuation.`,
      );
    }
    return positionValue(
      portfolio,
      position,
      underlyingPriceCents,
      annualVolatilities.get(position.contract.underlyingSymbol),
    );
  });
  const optionsMarketValueCents = valuations.reduce(
    (total, valuation) => safeAdd(total, valuation.marketValueCents),
    0,
  );
  const investedPremiumCents = projection.positions.reduce(
    (total, position) => safeAdd(total, position.costBasisCents),
    0,
  );
  const accountValueCents = safeAdd(projection.cashCents, optionsMarketValueCents);
  const unrealizedPnlCents = valuations.reduce(
    (total, valuation) => safeAdd(total, valuation.unrealizedPnlCents),
    0,
  );
  const totalPnlCents = safeAdd(projection.realizedPnlCents, unrealizedPnlCents);

  return {
    cashCents: projection.cashCents,
    investedPremiumCents,
    optionsMarketValueCents,
    accountValueCents,
    totalPnlCents,
    realizedPnlCents: projection.realizedPnlCents,
    unrealizedPnlCents,
    returnPercent:
      portfolio.startingCapitalCents === 0
        ? 0
        : (totalPnlCents / portfolio.startingCapitalCents) * 100,
    openPositions: projection.positions.length,
    openContracts: projection.positions.reduce(
      (total, position) => total + position.openQuantity,
      0,
    ),
    valuations,
  };
}

export function maximumDrawdownPercent(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  let peak = values[0]!;
  let maximumDrawdown = 0;
  for (const value of values) {
    if (!Number.isFinite(value) || value < 0) {
      throw new FinancialInvariantError(
        'Account values must be finite and non-negative.',
      );
    }
    peak = Math.max(peak, value);
    if (peak > 0) {
      maximumDrawdown = Math.max(maximumDrawdown, (peak - value) / peak);
    }
  }
  return maximumDrawdown * 100;
}

export function buyAndHoldBenchmarkValue(
  startingCapitalCents: number,
  startingPriceCents: number,
  currentPriceCents: number,
): number {
  if (startingCapitalCents <= 0 || startingPriceCents <= 0 || currentPriceCents <= 0) {
    throw new ValidationError('Benchmark values must be positive.');
  }
  const value = Math.round(
    (startingCapitalCents / startingPriceCents) * currentPriceCents,
  );
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError('Benchmark value exceeds the supported range.');
  }
  return value;
}

export interface TradeSummary {
  profitable: number;
  losing: number;
  breakEven: number;
  expiredWorthless: number;
  averageGainCents: number;
  averageLossCents: number;
  winRatePercent: number;
}

export function summarizeTrades(trades: readonly RealizedTrade[]): TradeSummary {
  const gains = trades
    .map((trade) => trade.realizedPnlCents)
    .filter((profit) => profit > 0);
  const losses = trades
    .map((trade) => trade.realizedPnlCents)
    .filter((profit) => profit < 0);
  const profitable = gains.length;
  const losing = losses.length;
  const completed = trades.length;
  const totalGainCents = gains.reduce((total, gain) => safeAdd(total, gain), 0);
  const totalLossCents = losses.reduce((total, loss) => safeAdd(total, loss), 0);
  return {
    profitable,
    losing,
    breakEven: completed - profitable - losing,
    expiredWorthless: trades.filter(
      (trade) =>
        trade.transactionType === 'EXPIRATION_SETTLEMENT' && trade.proceedsCents === 0,
    ).length,
    averageGainCents: profitable === 0 ? 0 : Math.round(totalGainCents / profitable),
    averageLossCents: losing === 0 ? 0 : Math.round(totalLossCents / losing),
    winRatePercent: completed === 0 ? 0 : (profitable / completed) * 100,
  };
}

export interface PerformanceGroup {
  key: string;
  trades: number;
  realizedPnlCents: number;
}

export function groupPerformance(
  trades: readonly RealizedTrade[],
  by: 'underlying' | 'optionType',
): PerformanceGroup[] {
  const groups = new Map<string, PerformanceGroup>();
  for (const trade of trades) {
    const key =
      by === 'underlying' ? trade.contract.underlyingSymbol : trade.contract.optionType;
    const existing = groups.get(key) ?? {
      key,
      trades: 0,
      realizedPnlCents: 0,
    };
    existing.trades += 1;
    existing.realizedPnlCents = safeAdd(
      existing.realizedPnlCents,
      trade.realizedPnlCents,
    );
    groups.set(key, existing);
  }
  return [...groups.values()].sort((left, right) => left.key.localeCompare(right.key));
}

export function createDailySnapshot(
  portfolio: Portfolio,
  metrics: PortfolioMetrics,
  benchmarkValueCents: number,
  id: string,
  timestamp: string,
): DailySnapshot {
  return {
    id,
    portfolioId: portfolio.id,
    date: portfolio.simulationDate,
    cashCents: metrics.cashCents,
    optionsMarketValueCents: metrics.optionsMarketValueCents,
    accountValueCents: metrics.accountValueCents,
    realizedPnlCents: metrics.realizedPnlCents,
    unrealizedPnlCents: metrics.unrealizedPnlCents,
    benchmarkValueCents: benchmarkValueCents,
    createdAt: timestamp,
  };
}

export function contractKey(contract: OptionContract): string {
  return `${contract.underlyingSymbol}:${contract.optionType}:${contract.strikeCents}:${contract.expirationDate}`;
}

export function recentTransactions(
  transactions: readonly LedgerTransaction[],
  limit = 6,
): LedgerTransaction[] {
  return transactions
    .slice()
    .sort((left, right) => right.sequence - left.sequence)
    .slice(0, limit);
}
