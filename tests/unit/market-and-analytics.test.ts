import { describe, expect, it } from 'vitest';

import {
  buyAndHoldBenchmarkValue,
  calculatePortfolioMetrics,
  maximumDrawdownPercent,
  summarizeTrades,
} from '../../src/domain/analytics/portfolio';
import { buildOptionChain } from '../../src/domain/options/chain';
import { nextRandom, seedFromString } from '../../src/domain/market/random';
import {
  datesToAdvance,
  simulateNextDailyPrice,
} from '../../src/domain/market/simulation';
import type {
  DailySnapshot,
  Portfolio,
  PortfolioProjection,
  PositionProjection,
  RealizedTrade,
  Underlying,
} from '../../src/domain/models';
import { buildCompletedReport } from '../../src/domain/portfolio/completion';

const portfolio: Portfolio = {
  id: 'portfolio-a',
  name: 'Market',
  status: 'active',
  timeMode: 'sandbox',
  currency: 'EUR',
  startingCapitalCents: 1_000_000,
  contractMultiplier: 100,
  startDate: '2027-01-01',
  endDate: '2027-04-01',
  simulationDate: '2027-01-15',
  benchmarkSymbol: 'TECH',
  pricingAssumptions: {
    annualVolatility: 0.25,
    riskFreeRate: 0,
    dividendYield: 0,
    dayCountDays: 365,
  },
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

describe('seeded market simulation', () => {
  it('reproduces the same price path from the same portfolio seed state', () => {
    const seed = seedFromString('portfolio-a');
    let firstState = seed;
    let secondState = seed;
    let firstPrice = 10_000;
    let secondPrice = 10_000;
    const firstPath: number[] = [];
    const secondPath: number[] = [];

    for (let index = 0; index < 30; index += 1) {
      const first = simulateNextDailyPrice({
        priceCents: firstPrice,
        annualVolatility: 0.25,
        rngState: firstState,
      });
      const second = simulateNextDailyPrice({
        priceCents: secondPrice,
        annualVolatility: 0.25,
        rngState: secondState,
      });
      firstPath.push(first.priceCents);
      secondPath.push(second.priceCents);
      firstPrice = first.priceCents;
      firstState = first.rngState;
      secondPrice = second.priceCents;
      secondState = second.rngState;
    }

    expect(firstPath).toEqual(secondPath);
    expect(firstState).toBe(secondState);
    expect(firstPath.every((price) => price > 0)).toBe(true);
  });

  it('keeps zero equal to the normalized repeatable stream', () => {
    expect(nextRandom(0)).toEqual(nextRandom(0x6d2b79f5));
    expect(() => nextRandom(-1)).toThrow();
  });

  it('generates each missing calendar day exactly once', () => {
    expect(datesToAdvance('2027-01-01', '2027-01-04')).toEqual([
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
    ]);
    expect(datesToAdvance('2027-01-04', '2027-01-01')).toEqual([]);
  });
});

describe('option chain and analytics', () => {
  const position: PositionProjection = {
    id: 'portfolio-a:call',
    portfolioId: 'portfolio-a',
    contract: {
      id: 'TECH:CALL:10000:2027-02-15:100',
      underlyingSymbol: 'TECH',
      optionType: 'CALL',
      strikeCents: 10_000,
      expirationDate: '2027-02-15',
      multiplier: 100,
      currency: 'EUR',
    },
    openQuantity: 1,
    costBasisCents: 50_000,
    lots: [],
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };

  it('builds call and put quotes with explicit model provenance', () => {
    const chain = buildOptionChain(
      portfolio,
      {
        id: 'portfolio-a:TECH',
        portfolioId: portfolio.id,
        symbol: 'TECH',
        name: 'Technology Lab',
        source: 'simulated',
        currency: 'EUR',
        startingPriceCents: 10_000,
        annualVolatility: 0.25,
        isBenchmark: true,
        createdAt: portfolio.createdAt,
      },
      10_000,
      portfolio.simulationDate,
      '2027-02-15',
    );

    expect(chain.rows).toHaveLength(7);
    expect(chain.rows.every((row) => row.call.contract.optionType === 'CALL')).toBe(
      true,
    );
    expect(chain.rows.every((row) => row.put.contract.optionType === 'PUT')).toBe(true);
  });

  it('uses each underlying volatility for chain and position pricing', () => {
    const underlying: Underlying = {
      id: 'portfolio-a:TECH',
      portfolioId: portfolio.id,
      symbol: 'TECH',
      name: 'Technology Lab',
      source: 'simulated',
      currency: 'EUR',
      startingPriceCents: 10_000,
      annualVolatility: 0.45,
      isBenchmark: true,
      createdAt: portfolio.createdAt,
    };
    const chain = buildOptionChain(
      portfolio,
      underlying,
      10_000,
      portfolio.simulationDate,
      '2027-02-15',
    );
    const defaultChain = buildOptionChain(
      portfolio,
      { ...underlying, annualVolatility: 0.25 },
      10_000,
      portfolio.simulationDate,
      '2027-02-15',
    );
    const atTheMoney = chain.rows.find((row) => row.strikeCents === 10_000);
    const defaultAtTheMoney = defaultChain.rows.find(
      (row) => row.strikeCents === 10_000,
    );
    if (!atTheMoney || !defaultAtTheMoney) {
      throw new Error('The option-chain fixture is incomplete.');
    }
    expect(atTheMoney.call.pricing.premiumPerShareCents).toBeGreaterThan(
      defaultAtTheMoney.call.pricing.premiumPerShareCents,
    );

    const projection: PortfolioProjection = {
      portfolioId: portfolio.id,
      cashCents: 950_000,
      depositsCents: 1_000_000,
      paidPremiumCents: 50_000,
      recoveredPremiumCents: 0,
      realizedPnlCents: 0,
      positions: [position],
      closedTrades: [],
      lastSequence: 2,
    };
    const prices = new Map([['TECH', 10_000]]);
    const defaultMetrics = calculatePortfolioMetrics(
      portfolio,
      projection,
      prices,
      new Map([['TECH', 0.25]]),
    );
    const highVolatilityMetrics = calculatePortfolioMetrics(
      portfolio,
      projection,
      prices,
      new Map([['TECH', 0.45]]),
    );
    expect(highVolatilityMetrics.optionsMarketValueCents).toBeGreaterThan(
      defaultMetrics.optionsMarketValueCents,
    );
  });

  it('calculates account, unrealized, benchmark, and drawdown values', () => {
    const projection: PortfolioProjection = {
      portfolioId: portfolio.id,
      cashCents: 950_000,
      depositsCents: 1_000_000,
      paidPremiumCents: 50_000,
      recoveredPremiumCents: 0,
      realizedPnlCents: 0,
      positions: [position],
      closedTrades: [],
      lastSequence: 2,
    };
    const metrics = calculatePortfolioMetrics(
      portfolio,
      projection,
      new Map([['TECH', 12_000]]),
    );

    expect(metrics.accountValueCents).toBe(
      metrics.cashCents + metrics.optionsMarketValueCents,
    );
    expect(metrics.unrealizedPnlCents).toBeGreaterThan(0);
    expect(buyAndHoldBenchmarkValue(1_000_000, 10_000, 12_000)).toBe(1_200_000);
    expect(maximumDrawdownPercent([100, 120, 110, 130, 90])).toBeCloseTo(30.7692307, 5);
  });

  it('summarizes completed trades and worthless expirations', () => {
    const base = {
      transactionId: 'x',
      portfolioId: portfolio.id,
      contract: position.contract,
      quantity: 1,
      openedAt: '2027-01-01',
      closedAt: '2027-02-01',
      costBasisCents: 50_000,
      settlementKey: 'x',
    };
    const trades: RealizedTrade[] = [
      {
        ...base,
        transactionId: 'win',
        transactionType: 'SELL_TO_CLOSE',
        proceedsCents: 75_000,
        realizedPnlCents: 25_000,
        settlementKey: 'win',
      },
      {
        ...base,
        transactionId: 'loss',
        transactionType: 'EXPIRATION_SETTLEMENT',
        proceedsCents: 0,
        realizedPnlCents: -50_000,
        settlementKey: 'loss',
      },
    ];
    expect(summarizeTrades(trades)).toEqual({
      profitable: 1,
      losing: 1,
      breakEven: 0,
      expiredWorthless: 1,
      averageGainCents: 25_000,
      averageLossCents: -50_000,
      winRatePercent: 50,
    });
  });

  it('includes starting capital when calculating completed drawdown', () => {
    const completed: Portfolio = {
      ...portfolio,
      status: 'completed',
      simulationDate: portfolio.endDate,
      completedAt: '2027-04-01T00:00:00.000Z',
    };
    const snapshot: DailySnapshot = {
      id: 'snapshot-1',
      portfolioId: portfolio.id,
      date: portfolio.endDate,
      cashCents: 950_000,
      optionsMarketValueCents: 0,
      accountValueCents: 950_000,
      realizedPnlCents: -50_000,
      unrealizedPnlCents: 0,
      benchmarkValueCents: 1_000_000,
      createdAt: '2027-04-01T00:00:00.000Z',
    };
    const report = buildCompletedReport({
      portfolio: completed,
      projection: {
        portfolioId: portfolio.id,
        cashCents: 900_000,
        depositsCents: 1_000_000,
        paidPremiumCents: 0,
        recoveredPremiumCents: 0,
        realizedPnlCents: -100_000,
        positions: [],
        closedTrades: [],
        lastSequence: 1,
      },
      snapshots: [snapshot],
      currentAccountValueCents: 900_000,
      benchmarkStartingPriceCents: 10_000,
      benchmarkCurrentPriceCents: 10_000,
    });

    expect(report.maximumDrawdownPercent).toBe(10);
  });
});
