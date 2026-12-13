import type { MarketDataProvider } from '../../domain/market/provider';
import type { MarketQuote, OptionContract, OptionQuote } from '../../domain/models';
import { priceContract } from '../../domain/options/pricing';
import type { OptionsLabDatabase } from '../persistence/database';

export class LocalMarketDataProvider implements MarketDataProvider {
  readonly id: string = 'local-simulated';
  readonly name: string = 'Local simulated market';

  constructor(private readonly database: OptionsLabDatabase) {}

  async getUnderlyingQuote(
    portfolioId: string,
    symbol: string,
    date: string,
  ): Promise<MarketQuote | undefined> {
    const quotes = await this.database.marketQuotes
      .where('portfolioId')
      .equals(portfolioId)
      .and((quote) => quote.symbol === symbol && quote.date <= date)
      .sortBy('date');
    return quotes.at(-1);
  }

  async getOptionQuote(
    portfolioId: string,
    contract: OptionContract,
    date: string,
  ): Promise<OptionQuote | undefined> {
    const [portfolio, quote] = await Promise.all([
      this.database.portfolios.get(portfolioId),
      this.getUnderlyingQuote(portfolioId, contract.underlyingSymbol, date),
    ]);
    if (!portfolio || !quote) {
      return undefined;
    }
    const pricing = priceContract(contract, quote.priceCents, date, {
      ...portfolio.pricingAssumptions,
      annualVolatility: quote.annualVolatility,
    });
    return {
      id: `${portfolioId}:${contract.id}:${date}`,
      portfolioId,
      contract,
      date,
      timestamp: quote.timestamp,
      premiumPerShareCents: pricing.premiumPerShareCents,
      source: 'theoretical',
    };
  }

  getHistoricalQuotes(
    portfolioId: string,
    symbol: string,
    fromDate: string,
    toDate: string,
  ): Promise<MarketQuote[]> {
    return this.database.marketQuotes
      .where('portfolioId')
      .equals(portfolioId)
      .and(
        (quote) =>
          quote.symbol === symbol && quote.date >= fromDate && quote.date <= toDate,
      )
      .sortBy('date');
  }
}

export class SimulatedMarketDataProvider extends LocalMarketDataProvider {
  override readonly id = 'simulated-market';
  override readonly name = 'Simulated local market';
}

export class ManualMarketDataProvider extends LocalMarketDataProvider {
  override readonly id = 'manual-market';
  override readonly name = 'Manual local market';

  override async getUnderlyingQuote(
    portfolioId: string,
    symbol: string,
    date: string,
  ): Promise<MarketQuote | undefined> {
    const quote = await super.getUnderlyingQuote(portfolioId, symbol, date);
    return quote?.source === 'manual' ? quote : undefined;
  }
}
