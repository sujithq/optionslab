import { describe, expect, it } from 'vitest';

import {
  archivePortfolio,
  completePortfolio,
  createExperiment,
  pausePortfolio,
  resumePortfolio,
} from '../../src/domain/portfolio/experiment';
import { replayPortfolioTransactions } from '../../src/domain/portfolio/replay';

describe('experiment lifecycle and defaults', () => {
  it('creates an isolated three-month 10,000 EUR portfolio', () => {
    const created = createExperiment({
      id: 'experiment-a',
      depositTransactionId: 'deposit-a',
      name: 'First experiment',
      startDate: '2027-01-31',
      timestamp: '2027-01-31T10:00:00.000Z',
    });

    expect(created.portfolio.endDate).toBe('2027-04-30');
    expect(created.portfolio.startingCapitalCents).toBe(1_000_000);
    expect(created.portfolio.contractMultiplier).toBe(100);
    expect(created.underlyings).toHaveLength(3);
    expect(
      created.initialQuotes.every(
        (quote) => quote.portfolioId === created.portfolio.id,
      ),
    ).toBe(true);
    expect(
      replayPortfolioTransactions(created.portfolio.id, [created.deposit]).cashCents,
    ).toBe(1_000_000);
  });

  it('supports pause, resume, complete, and archive', () => {
    const { portfolio } = createExperiment({
      id: 'experiment-a',
      depositTransactionId: 'deposit-a',
      name: 'Lifecycle',
      startDate: '2027-01-01',
      timestamp: '2027-01-01T00:00:00.000Z',
    });
    const paused = pausePortfolio(portfolio, '2027-01-02T00:00:00.000Z');
    const resumed = resumePortfolio(paused, '2027-01-03T00:00:00.000Z');
    const completed = {
      ...resumePortfolio(paused, '2027-01-03T00:00:00.000Z'),
      simulationDate: resumed.endDate,
    };
    const closed = completePortfolio(completed, '2027-04-01T00:00:00.000Z');
    const archived = archivePortfolio(closed, '2027-04-02T00:00:00.000Z');

    expect(paused.status).toBe('paused');
    expect(resumed.status).toBe('active');
    expect(closed.status).toBe('completed');
    expect(archived.status).toBe('archived');
  });

  it('rejects invalid pricing assumptions at the domain boundary', () => {
    expect(() =>
      createExperiment({
        id: 'invalid-pricing',
        depositTransactionId: 'invalid-pricing-deposit',
        name: 'Invalid pricing',
        startDate: '2027-01-01',
        timestamp: '2027-01-01T00:00:00.000Z',
        pricingAssumptions: { annualVolatility: -1 },
      }),
    ).toThrow(/pricing assumptions/i);
  });
});
