import { compareIsoDates } from '../domain/dates';
import { compareMarketQuotes, isUserObservedQuote } from '../domain/market/quotes';
import type { MarketQuote } from '../domain/models';
import type { PortfolioView } from '../application/services/types';

export function latestQuoteMap(view: PortfolioView): Map<string, MarketQuote> {
  const latest = new Map<string, MarketQuote>();
  const quotes = view.quotes
    .filter((quote) => compareIsoDates(quote.date, view.portfolio.simulationDate) <= 0)
    .slice()
    .sort(compareMarketQuotes);
  for (const quote of quotes) {
    latest.set(quote.symbol, quote);
  }
  return latest;
}

export function manualObservationQuoteMap(
  view: PortfolioView,
): Map<string, MarketQuote> {
  return new Map(
    [...latestQuoteMap(view)].filter((entry) => isUserObservedQuote(entry[1])),
  );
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
