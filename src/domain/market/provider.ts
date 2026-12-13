import type { MarketQuote, OptionContract, OptionQuote } from '../models';

export interface MarketDataProvider {
  readonly id: string;
  readonly name: string;
  getUnderlyingQuote(
    portfolioId: string,
    symbol: string,
    date: string,
  ): Promise<MarketQuote | undefined>;
  getOptionQuote(
    portfolioId: string,
    contract: OptionContract,
    date: string,
  ): Promise<OptionQuote | undefined>;
  getHistoricalQuotes(
    portfolioId: string,
    symbol: string,
    fromDate: string,
    toDate: string,
  ): Promise<MarketQuote[]>;
}
