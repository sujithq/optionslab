import { describe, expect, it } from 'vitest';

import type {
  ExpirationTransaction,
  LedgerTransaction,
  OptionContract,
  Portfolio,
} from '../../src/domain/models';
import {
  createBuyToOpenTransaction,
  createExerciseTransaction,
  createExpirationTransactions,
  createInitialDepositTransaction,
  createSellToCloseTransaction,
} from '../../src/domain/portfolio/transactions';
import {
  replayPortfolioTransactions,
  hasSettlementKey,
} from '../../src/domain/portfolio/replay';
import { FinancialInvariantError } from '../../src/domain/errors';

const portfolio: Portfolio = {
  id: 'portfolio-a',
  name: 'Acceptance',
  status: 'active',
  timeMode: 'sandbox',
  currency: 'EUR',
  startingCapitalCents: 1_000_000,
  contractMultiplier: 100,
  startDate: '2027-01-01',
  endDate: '2027-04-01',
  simulationDate: '2027-01-01',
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

function callContract(): OptionContract {
  return {
    id: 'TECH:CALL:10000:2027-02-01:100',
    underlyingSymbol: 'TECH',
    optionType: 'CALL',
    strikeCents: 10_000,
    expirationDate: '2027-02-01',
    multiplier: 100,
    currency: 'EUR',
  };
}

function putContract(): OptionContract {
  return {
    ...callContract(),
    id: 'TECH:PUT:10000:2027-02-01:100',
    optionType: 'PUT',
  };
}

function depositAndBuy(
  contract = callContract(),
  premiumCents = 500,
): LedgerTransaction[] {
  const deposit = createInitialDepositTransaction(
    portfolio,
    'deposit',
    '2027-01-01T00:00:00.000Z',
  );
  const projection = replayPortfolioTransactions(portfolio.id, [deposit]);
  const buy = createBuyToOpenTransaction({
    id: 'buy',
    portfolio,
    projection,
    timestamp: '2027-01-01T00:01:00.000Z',
    effectiveDate: '2027-01-01',
    contract,
    quantity: 1,
    premiumPerShareCents: premiumCents,
  });
  return [deposit, buy];
}

function requiredTransaction(
  ledger: readonly LedgerTransaction[],
  index: number,
): LedgerTransaction {
  const transaction = ledger[index];
  if (!transaction) {
    throw new Error(`Missing ledger transaction ${index}.`);
  }
  return transaction;
}

function expire(ledger: LedgerTransaction[], spotCents: number): ExpirationTransaction {
  const projection = replayPortfolioTransactions(portfolio.id, ledger);
  const settlements = createExpirationTransactions({
    portfolio,
    projection,
    transactions: ledger,
    timestamp: '2027-02-01T00:00:00.000Z',
    effectiveDate: '2027-02-01',
    underlyingPricesCents: new Map([['TECH', spotCents]]),
    idFor: () => 'expiration',
  });
  expect(settlements).toHaveLength(1);
  const settlement = settlements[0];
  if (!settlement) {
    throw new Error('The expiration settlement fixture is incomplete.');
  }
  return settlement;
}

describe('financial acceptance scenarios', () => {
  it('A: profitable call settles to 12,500 EUR', () => {
    const ledger = depositAndBuy();
    ledger.push(expire(ledger, 13_000));
    const projection = replayPortfolioTransactions(portfolio.id, ledger);

    expect(projection.cashCents).toBe(1_250_000);
    expect(projection.realizedPnlCents).toBe(250_000);
    expect(projection.positions).toHaveLength(0);
  });

  it('B: worthless call loses 500 EUR', () => {
    const ledger = depositAndBuy();
    ledger.push(expire(ledger, 8_000));
    const projection = replayPortfolioTransactions(portfolio.id, ledger);

    expect(projection.cashCents).toBe(950_000);
    expect(projection.realizedPnlCents).toBe(-50_000);
  });

  it('C: profitable put settles to 12,500 EUR', () => {
    const ledger = depositAndBuy(putContract());
    ledger.push(expire(ledger, 7_000));
    const projection = replayPortfolioTransactions(portfolio.id, ledger);

    expect(projection.cashCents).toBe(1_250_000);
    expect(projection.realizedPnlCents).toBe(250_000);
  });

  it('D: selling at 12 EUR realizes 700 EUR', () => {
    const ledger = depositAndBuy();
    const projection = replayPortfolioTransactions(portfolio.id, ledger);
    const sell = createSellToCloseTransaction({
      id: 'sell',
      portfolio,
      projection,
      timestamp: '2027-01-15T00:00:00.000Z',
      effectiveDate: '2027-01-15',
      contract: callContract(),
      quantity: 1,
      premiumPerShareCents: 1_200,
      settlementKey: 'sell:buy',
    });
    const final = replayPortfolioTransactions(portfolio.id, [...ledger, sell]);

    expect(final.cashCents).toBe(1_070_000);
    expect(final.realizedPnlCents).toBe(70_000);
  });

  it('E: call intrinsic of 5 EUR breaks even', () => {
    const ledger = depositAndBuy();
    ledger.push(expire(ledger, 10_500));
    const projection = replayPortfolioTransactions(portfolio.id, ledger);

    expect(projection.cashCents).toBe(1_000_000);
    expect(projection.realizedPnlCents).toBe(0);
  });
});

describe('FIFO and settlement invariants', () => {
  it('exercises an open contract at intrinsic cash-settlement value', () => {
    const ledger = depositAndBuy();
    const projection = replayPortfolioTransactions(portfolio.id, ledger);
    const exercise = createExerciseTransaction({
      id: 'exercise',
      portfolio,
      projection,
      timestamp: '2027-01-15T00:00:00.000Z',
      effectiveDate: '2027-01-15',
      contract: callContract(),
      quantity: 1,
      premiumPerShareCents: 3_000,
      underlyingPriceCents: 13_000,
      settlementKey: 'exercise:buy',
    });
    const final = replayPortfolioTransactions(portfolio.id, [...ledger, exercise]);

    expect(final.positions).toHaveLength(0);
    expect(final.cashCents).toBe(1_250_000);
    expect(final.closedTrades).toEqual([
      expect.objectContaining({
        transactionType: 'EXERCISE',
        proceedsCents: 300_000,
        realizedPnlCents: 250_000,
      }),
    ]);
  });

  it('closes the oldest lot for a partial sale', () => {
    const ledger = depositAndBuy(callContract(), 400);
    const afterFirst = replayPortfolioTransactions(portfolio.id, ledger);
    const second = createBuyToOpenTransaction({
      id: 'buy-2',
      portfolio,
      projection: afterFirst,
      timestamp: '2027-01-05T00:00:00.000Z',
      effectiveDate: '2027-01-05',
      contract: callContract(),
      quantity: 2,
      premiumPerShareCents: 600,
    });
    const beforeSale = replayPortfolioTransactions(portfolio.id, [...ledger, second]);
    const sale = createSellToCloseTransaction({
      id: 'sell-partial',
      portfolio,
      projection: beforeSale,
      timestamp: '2027-01-10T00:00:00.000Z',
      effectiveDate: '2027-01-10',
      contract: callContract(),
      quantity: 2,
      premiumPerShareCents: 1_000,
      settlementKey: 'sell-partial',
    });
    const final = replayPortfolioTransactions(portfolio.id, [...ledger, second, sale]);

    expect(final.closedTrades[0]?.costBasisCents).toBe(100_000);
    expect(final.positions[0]?.lots).toEqual([
      expect.objectContaining({
        transactionId: 'buy-2',
        quantity: 1,
      }),
    ]);
  });

  it('does not create duplicate expiration settlements', () => {
    const ledger = depositAndBuy();
    const expiration = expire(ledger, 13_000);
    const settled = [...ledger, expiration];
    const projection = replayPortfolioTransactions(portfolio.id, settled);
    const secondPass = createExpirationTransactions({
      portfolio,
      projection,
      transactions: settled,
      timestamp: '2027-02-01T01:00:00.000Z',
      effectiveDate: '2027-02-01',
      underlyingPricesCents: new Map([['TECH', 13_000]]),
      idFor: () => 'expiration-2',
    });

    expect(secondPass).toHaveLength(0);
    expect(hasSettlementKey(settled, expiration.settlementKey)).toBe(true);
  });

  it('rejects sequence gaps, changed contract terms, and negative cash', () => {
    const ledger = depositAndBuy();
    const deposit = requiredTransaction(ledger, 0);
    const buy = requiredTransaction(ledger, 1);
    expect(() =>
      replayPortfolioTransactions(portfolio.id, [deposit, { ...buy, sequence: 3 }]),
    ).toThrow(FinancialInvariantError);
    expect(() =>
      replayPortfolioTransactions(portfolio.id, [
        deposit,
        {
          ...buy,
          cashMovementCents: -1_000_001,
        },
      ]),
    ).toThrow(FinancialInvariantError);
  });

  it('rejects buys at expiration and ledger dates that move backward', () => {
    const ledger = depositAndBuy();
    const deposit = requiredTransaction(ledger, 0);
    const buy = requiredTransaction(ledger, 1);
    expect(() =>
      replayPortfolioTransactions(portfolio.id, [
        deposit,
        {
          ...buy,
          effectiveDate: callContract().expirationDate,
        },
      ]),
    ).toThrow(/expiration/i);
    expect(() =>
      replayPortfolioTransactions(portfolio.id, [
        deposit,
        {
          ...buy,
          effectiveDate: '2026-12-31',
        },
      ]),
    ).toThrow(/backward in time/i);
  });
});
