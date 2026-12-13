import { compareIsoDates } from '../dates';
import { ValidationError } from '../errors';
import {
  maximumDrawdownPercent,
  buyAndHoldBenchmarkValue,
  summarizeTrades,
} from '../analytics/portfolio';
import type {
  ClosedPortfolioReport,
  DailySnapshot,
  Portfolio,
  PortfolioProjection,
} from '../models';

export interface CompleteReportInput {
  portfolio: Portfolio;
  projection: PortfolioProjection;
  snapshots: readonly DailySnapshot[];
  currentAccountValueCents: number;
  benchmarkStartingPriceCents: number;
  benchmarkCurrentPriceCents: number;
}

export function buildCompletedReport(
  input: CompleteReportInput,
): ClosedPortfolioReport {
  if (input.portfolio.status !== 'completed') {
    throw new ValidationError('Completion reports require a completed portfolio.');
  }
  if (compareIsoDates(input.portfolio.simulationDate, input.portfolio.endDate) < 0) {
    throw new ValidationError(
      'A portfolio cannot be completed before its experiment end date in the MVP.',
    );
  }

  const benchmarkValue = buyAndHoldBenchmarkValue(
    input.portfolio.startingCapitalCents,
    input.benchmarkStartingPriceCents,
    input.benchmarkCurrentPriceCents,
  );
  const tradeSummary = summarizeTrades(input.projection.closedTrades);
  const sortedSnapshots = input.snapshots
    .slice()
    .sort((left, right) => left.date.localeCompare(right.date));
  const values = [
    input.portfolio.startingCapitalCents,
    ...sortedSnapshots.map((snapshot) => snapshot.accountValueCents),
  ];
  if (
    sortedSnapshots.length === 0 ||
    values[values.length - 1] !== input.currentAccountValueCents
  ) {
    values.push(input.currentAccountValueCents);
  }

  return {
    portfolio: input.portfolio,
    startingValueCents: input.portfolio.startingCapitalCents,
    endingValueCents: input.currentAccountValueCents,
    returnPercent:
      ((input.currentAccountValueCents - input.portfolio.startingCapitalCents) /
        input.portfolio.startingCapitalCents) *
      100,
    benchmarkReturnPercent:
      ((benchmarkValue - input.portfolio.startingCapitalCents) /
        input.portfolio.startingCapitalCents) *
      100,
    realizedPnlCents: input.projection.realizedPnlCents,
    unrealizedPnlCents:
      input.currentAccountValueCents -
      input.projection.cashCents -
      input.projection.positions.reduce(
        (total, position) => total + position.costBasisCents,
        0,
      ),
    maximumDrawdownPercent: maximumDrawdownPercent(values),
    profitableTrades: tradeSummary.profitable,
    losingTrades: tradeSummary.losing,
    expiredWorthlessTrades: tradeSummary.expiredWorthless,
    snapshots: sortedSnapshots,
  };
}
