import { compareIsoDates } from '../dates';
import type { MarketQuote } from '../models';

export function compareMarketQuotes(left: MarketQuote, right: MarketQuote): number {
  return (
    compareIsoDates(left.date, right.date) ||
    left.timestamp.localeCompare(right.timestamp) ||
    left.id.localeCompare(right.id)
  );
}

export function nextAppendQuoteTimestamp(
  date: string,
  timestamp: string,
  latest: MarketQuote | undefined,
): string {
  if (
    !latest ||
    compareIsoDates(date, latest.date) !== 0 ||
    timestamp > latest.timestamp
  ) {
    return timestamp;
  }
  return new Date(Date.parse(latest.timestamp) + 1).toISOString();
}

export function latestQuoteOnOrBefore(
  quotes: readonly MarketQuote[],
  portfolioId: string,
  symbol: string,
  date: string,
): MarketQuote | undefined {
  let latest: MarketQuote | undefined;
  for (const quote of quotes) {
    if (
      quote.portfolioId !== portfolioId ||
      quote.symbol !== symbol ||
      compareIsoDates(quote.date, date) > 0
    ) {
      continue;
    }
    if (!latest || compareMarketQuotes(quote, latest) > 0) {
      latest = quote;
    }
  }
  return latest;
}

export function isUserObservedQuote(quote: MarketQuote): boolean {
  return quote.provenance === 'user-observation';
}
