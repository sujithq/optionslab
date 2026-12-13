import { compareIsoDates } from '../domain/dates';
import type { MarketQuote } from '../domain/models';
import type { PortfolioView } from '../application/services/types';

export function latestQuoteMap(view: PortfolioView): Map<string, MarketQuote> {
  const latest = new Map<string, MarketQuote>();
  const quotes = view.quotes
    .filter((quote) => compareIsoDates(quote.date, view.portfolio.simulationDate) <= 0)
    .slice()
    .sort((left, right) => left.date.localeCompare(right.date));
  for (const quote of quotes) {
    latest.set(quote.symbol, quote);
  }
  return latest;
}

export function latestPriceMap(view: PortfolioView): Map<string, number> {
  return new Map(
    [...latestQuoteMap(view)].map(([symbol, quote]) => [symbol, quote.priceCents]),
  );
}

export function latestVolatilityMap(view: PortfolioView): Map<string, number> {
  return new Map(
    [...latestQuoteMap(view)].map(([symbol, quote]) => [
      symbol,
      quote.annualVolatility,
    ]),
  );
}
