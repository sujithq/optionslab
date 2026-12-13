import type { Table } from 'dexie';

import {
  buyAndHoldBenchmarkValue,
  calculatePortfolioMetrics,
  createDailySnapshot,
} from '../../domain/analytics/portfolio';
import { MAX_SAFE_MINOR_UNITS, isSupportedCurrency } from '../../domain/constants';
import { addCalendarMonths, addDays, compareIsoDates } from '../../domain/dates';
import type { Clock } from '../../domain/dates';
import { SystemClock } from '../../domain/dates';
import { FinancialInvariantError, ValidationError } from '../../domain/errors';
import {
  normalizeManualTicker,
  observationTimestamp,
} from '../../domain/market/observations';
import {
  compareMarketQuotes,
  latestQuoteOnOrBefore,
  nextAppendQuoteTimestamp,
} from '../../domain/market/quotes';
import { simulateNextUnderlyingQuote } from '../../domain/market/simulation';
import type {
  DailySnapshot,
  LedgerTransaction,
  MarketQuote,
  Portfolio,
  PortfolioProjection,
  SimulationState,
  Underlying,
} from '../../domain/models';
import { optionIntrinsicValueCents, priceContract } from '../../domain/options/pricing';
import {
  archivePortfolio,
  completePortfolio,
  createExperiment,
  pausePortfolio,
  resumePortfolio,
} from '../../domain/portfolio/experiment';
import { replayPortfolioTransactions } from '../../domain/portfolio/replay';
import {
  createBuyToOpenTransaction,
  createExerciseTransaction,
  createExpirationTransactions,
  createSellToCloseTransaction,
} from '../../domain/portfolio/transactions';
import {
  settingSchema,
  type ValidatedBackup,
} from '../../infrastructure/backup/schemas';
import { validateBackupConsistency } from '../../infrastructure/backup/validation';
import {
  exportBackup,
  replaceDatabaseFromBackup,
} from '../../infrastructure/backup/service';
import {
  createOptionsLabDatabase,
  DATABASE_VERSION,
  initializeDatabase,
  type OptionsLabDatabase,
} from '../../infrastructure/persistence/database';
import type {
  AddManualUnderlyingInput,
  AddSimulatedUnderlyingInput,
  CreateExperimentSettings,
  JournalDraft,
  MarketQuoteInput,
  PortfolioView,
  RecordManualQuoteInput,
  TradeInput,
} from './types';

export type PortfolioLifecycleAction = 'pause' | 'resume' | 'complete' | 'archive';

interface ServiceOptions {
  clock?: Clock | undefined;
  now?: (() => string) | undefined;
  idFactory?: (() => string) | undefined;
}

function defaultId(): string {
  return crypto.randomUUID();
}

function latestQuotes(
  quotes: readonly MarketQuote[],
  date: string,
): Map<string, MarketQuote> {
  const latest = new Map<string, MarketQuote>();
  const sorted = quotes
    .filter((quote) => compareIsoDates(quote.date, date) <= 0)
    .slice()
    .sort(compareMarketQuotes);
  for (const quote of sorted) {
    latest.set(quote.symbol, quote);
  }
  return latest;
}

function pricesMap(quotes: ReadonlyMap<string, MarketQuote>): Map<string, number> {
  return new Map(
    [...quotes.entries()].map(([symbol, quote]) => [symbol, quote.priceCents]),
  );
}

function assertActive(portfolio: Portfolio): void {
  if (portfolio.status !== 'active') {
    throw new ValidationError(
      `Portfolio is ${portfolio.status}; resume or select an active experiment.`,
    );
  }
}

function requireSimulationState(
  state: SimulationState | undefined,
  portfolioId: string,
): SimulationState {
  if (!state) {
    throw new FinancialInvariantError(
      `Portfolio ${portfolioId} is missing its simulation state.`,
    );
  }
  return state;
}

export class OptionsLabService {
  private readonly clock: Clock;
  private readonly now: () => string;
  private readonly idFactory: () => string;

  constructor(
    readonly database: OptionsLabDatabase = createOptionsLabDatabase(),
    options: ServiceOptions = {},
  ) {
    this.clock = options.clock ?? new SystemClock();
    this.now = options.now ?? (() => new Date().toISOString());
    this.idFactory = options.idFactory ?? defaultId;
  }

  async initialize(): Promise<void> {
    await initializeDatabase(this.database);
  }

  async listPortfolios(): Promise<Portfolio[]> {
    return (await this.database.portfolios.toArray())
      .filter((portfolio) => portfolio.status !== 'archived')
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async listArchivedPortfolios(): Promise<Portfolio[]> {
    return (
      await this.database.portfolios.where('status').equals('archived').toArray()
    ).sort((left, right) => left.name.localeCompare(right.name));
  }

  async getPortfolioView(portfolioId: string): Promise<PortfolioView> {
    return this.database.transaction(
      'r',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.dailySnapshots,
        this.database.journal,
        this.database.simulationState,
      ],
      async () => {
        const [
          portfolio,
          transactions,
          underlyings,
          quotes,
          snapshots,
          journal,
          simulationState,
        ] = await Promise.all([
          this.database.portfolios.get(portfolioId),
          this.database.transactions
            .where('portfolioId')
            .equals(portfolioId)
            .sortBy('sequence'),
          this.database.underlyings
            .where('portfolioId')
            .equals(portfolioId)
            .sortBy('symbol'),
          this.database.marketQuotes
            .where('portfolioId')
            .equals(portfolioId)
            .sortBy('date'),
          this.database.dailySnapshots
            .where('portfolioId')
            .equals(portfolioId)
            .sortBy('date'),
          this.database.journal.where('portfolioId').equals(portfolioId).sortBy('date'),
          this.database.simulationState.get(portfolioId),
        ]);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
        }
        return {
          portfolio,
          projection: replayPortfolioTransactions(portfolioId, transactions),
          transactions,
          underlyings,
          quotes: quotes.slice().sort(compareMarketQuotes),
          snapshots,
          journal,
          simulationState: requireSimulationState(simulationState, portfolioId),
        };
      },
    );
  }

  async createPortfolio(settings: CreateExperimentSettings): Promise<PortfolioView> {
    const timestamp = this.now();
    const id = this.idFactory();
    const defaults = {
      ...(settings.startingCapitalCents !== undefined
        ? { startingCapitalCents: settings.startingCapitalCents }
        : {}),
      ...(settings.durationMonths !== undefined
        ? { durationMonths: settings.durationMonths }
        : {}),
      ...(settings.currency !== undefined ? { currency: settings.currency } : {}),
    };
    const created = createExperiment({
      id,
      depositTransactionId: this.idFactory(),
      name: settings.name,
      startDate: this.clock.today(),
      timestamp,
      ...(settings.timeMode ? { timeMode: settings.timeMode } : {}),
      defaults,
      ...(settings.pricingAssumptions
        ? { pricingAssumptions: settings.pricingAssumptions }
        : {}),
    });

    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.simulationState,
        this.database.metadata,
      ],
      async () => {
        await this.database.portfolios.add(created.portfolio);
        await this.database.transactions.add(created.deposit);
        await this.database.underlyings.bulkAdd(created.underlyings);
        await this.database.marketQuotes.bulkAdd(created.initialQuotes);
        await this.database.simulationState.add(created.simulationState);
        await this.markDataChanged(timestamp);
      },
    );
    return this.getPortfolioView(id);
  }

  private async markDataChanged(timestamp: string): Promise<void> {
    await this.database.metadata.put({
      key: 'dataChangedAt',
      value: timestamp,
    });
  }

  private async writeProjection(projection: PortfolioProjection): Promise<void> {
    await this.database.positions
      .where('portfolioId')
      .equals(projection.portfolioId)
      .delete();
    if (projection.positions.length > 0) {
      await this.database.positions.bulkAdd(projection.positions);
    }
  }

  private async loadLedgerState(portfolioId: string): Promise<{
    portfolio: Portfolio;
    transactions: LedgerTransaction[];
    projection: PortfolioProjection;
  }> {
    const [portfolio, transactions] = await Promise.all([
      this.database.portfolios.get(portfolioId),
      this.database.transactions
        .where('portfolioId')
        .equals(portfolioId)
        .sortBy('sequence'),
    ]);
    if (!portfolio) {
      throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
    }
    return {
      portfolio,
      transactions,
      projection: replayPortfolioTransactions(portfolioId, transactions),
    };
  }

  private async currentQuote(
    portfolioId: string,
    symbol: string,
    date: string,
  ): Promise<MarketQuote> {
    const quotes = await this.database.marketQuotes
      .where('portfolioId')
      .equals(portfolioId)
      .and((quote) => quote.symbol === symbol)
      .toArray();
    const quote = latestQuoteOnOrBefore(quotes, portfolioId, symbol, date);
    if (!quote) {
      throw new ValidationError(`${symbol} has no market quote for ${date}.`);
    }
    return quote;
  }

  private async currentMarket(
    portfolio: Portfolio,
    symbol: string,
  ): Promise<{ underlying: Underlying; quote: MarketQuote }> {
    const underlying = await this.database.underlyings
      .where('[portfolioId+symbol]')
      .equals([portfolio.id, symbol])
      .first();
    if (!underlying) {
      throw new ValidationError(`Unknown underlying ${symbol}.`);
    }
    const quote = await this.currentQuote(
      portfolio.id,
      symbol,
      portfolio.simulationDate,
    );
    if (
      underlying.currency !== portfolio.currency ||
      quote.currency !== portfolio.currency
    ) {
      throw new ValidationError(
        `${symbol} currency does not match the portfolio currency.`,
      );
    }
    return { underlying, quote };
  }

  async buyOption(input: TradeInput): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const { portfolio, transactions, projection } = await this.loadLedgerState(
          input.portfolioId,
        );
        assertActive(portfolio);
        if (compareIsoDates(input.contract.expirationDate, portfolio.endDate) > 0) {
          throw new ValidationError(
            'The selected contract expires beyond this experiment.',
          );
        }
        const { quote } = await this.currentMarket(
          portfolio,
          input.contract.underlyingSymbol,
        );
        const theoretical = priceContract(
          input.contract,
          quote.priceCents,
          portfolio.simulationDate,
          {
            ...portfolio.pricingAssumptions,
            annualVolatility: quote.annualVolatility,
          },
          input.quantity,
        );
        const transaction = createBuyToOpenTransaction({
          id: this.idFactory(),
          portfolio,
          projection,
          timestamp,
          effectiveDate: portfolio.simulationDate,
          contract: input.contract,
          quantity: input.quantity,
          premiumPerShareCents:
            input.manualPremiumPerShareCents ?? theoretical.premiumPerShareCents,
          executionPremiumSource:
            input.manualPremiumPerShareCents === undefined ? 'theoretical' : 'manual',
          theoreticalPremiumPerShareCents: theoretical.premiumPerShareCents,
          ...(input.notes ? { notes: input.notes } : {}),
        });
        const nextProjection = replayPortfolioTransactions(portfolio.id, [
          ...transactions,
          transaction,
        ]);
        await this.database.transactions.add(transaction);
        await this.writeProjection(nextProjection);
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async sellOption(input: TradeInput): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const { portfolio, transactions, projection } = await this.loadLedgerState(
          input.portfolioId,
        );
        assertActive(portfolio);
        const { quote } = await this.currentMarket(
          portfolio,
          input.contract.underlyingSymbol,
        );
        const theoretical = priceContract(
          input.contract,
          quote.priceCents,
          portfolio.simulationDate,
          {
            ...portfolio.pricingAssumptions,
            annualVolatility: quote.annualVolatility,
          },
          input.quantity,
        );
        const transaction = createSellToCloseTransaction({
          id: this.idFactory(),
          portfolio,
          projection,
          timestamp,
          effectiveDate: portfolio.simulationDate,
          contract: input.contract,
          quantity: input.quantity,
          premiumPerShareCents:
            input.manualPremiumPerShareCents ?? theoretical.premiumPerShareCents,
          executionPremiumSource:
            input.manualPremiumPerShareCents === undefined ? 'theoretical' : 'manual',
          theoreticalPremiumPerShareCents: theoretical.premiumPerShareCents,
          settlementKey: `sell:${portfolio.id}:${this.idFactory()}`,
          ...(input.notes ? { notes: input.notes } : {}),
        });
        const nextProjection = replayPortfolioTransactions(portfolio.id, [
          ...transactions,
          transaction,
        ]);
        await this.database.transactions.add(transaction);
        await this.writeProjection(nextProjection);
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async exerciseOption(input: TradeInput): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const { portfolio, transactions, projection } = await this.loadLedgerState(
          input.portfolioId,
        );
        assertActive(portfolio);
        const { quote } = await this.currentMarket(
          portfolio,
          input.contract.underlyingSymbol,
        );
        const intrinsic = optionIntrinsicValueCents(quote.priceCents, input.contract);
        const transaction = createExerciseTransaction({
          id: this.idFactory(),
          portfolio,
          projection,
          timestamp,
          effectiveDate: portfolio.simulationDate,
          contract: input.contract,
          quantity: input.quantity,
          premiumPerShareCents: intrinsic,
          underlyingPriceCents: quote.priceCents,
          settlementKey: `exercise:${portfolio.id}:${this.idFactory()}`,
          ...(input.notes ? { notes: input.notes } : {}),
        });
        const nextProjection = replayPortfolioTransactions(portfolio.id, [
          ...transactions,
          transaction,
        ]);
        await this.database.transactions.add(transaction);
        await this.writeProjection(nextProjection);
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async processCalendarCatchup(portfolioId: string): Promise<void> {
    const portfolio = await this.database.portfolios.get(portfolioId);
    if (!portfolio) {
      throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
    }
    if (portfolio.timeMode !== 'calendar' || portfolio.status !== 'active') {
      return;
    }
    const targetDate =
      compareIsoDates(this.clock.today(), portfolio.endDate) > 0
        ? portfolio.endDate
        : this.clock.today();
    await this.advanceToDate(portfolioId, targetDate);
  }

  async advanceSandbox(portfolioId: string, days: number): Promise<void> {
    const portfolio = await this.database.portfolios.get(portfolioId);
    if (!portfolio) {
      throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
    }
    if (portfolio.timeMode !== 'sandbox') {
      throw new ValidationError(
        'Automatic day advancement is only available in sandbox mode.',
      );
    }
    if (!Number.isSafeInteger(days) || days < 1) {
      throw new ValidationError('Advance count must be a positive whole number.');
    }
    const requestedDate = addDays(portfolio.simulationDate, days);
    const targetDate =
      compareIsoDates(requestedDate, portfolio.endDate) > 0
        ? portfolio.endDate
        : requestedDate;
    await this.advanceToDate(portfolioId, targetDate);
  }

  async advanceSandboxMonth(portfolioId: string): Promise<void> {
    const portfolio = await this.database.portfolios.get(portfolioId);
    if (!portfolio) {
      throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
    }
    if (portfolio.timeMode !== 'sandbox') {
      throw new ValidationError('Calendar-month advancement requires sandbox mode.');
    }
    const requestedDate = addCalendarMonths(portfolio.simulationDate, 1);
    const targetDate =
      compareIsoDates(requestedDate, portfolio.endDate) > 0
        ? portfolio.endDate
        : requestedDate;
    await this.advanceToDate(portfolioId, targetDate);
  }

  private async advanceToDate(portfolioId: string, targetDate: string): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.dailySnapshots,
        this.database.simulationState,
        this.database.metadata,
      ],
      async () => {
        const {
          portfolio,
          transactions: initialTransactions,
          projection: initialProjection,
        } = await this.loadLedgerState(portfolioId);
        assertActive(portfolio);
        if (compareIsoDates(targetDate, portfolio.simulationDate) <= 0) {
          return;
        }
        if (compareIsoDates(targetDate, portfolio.endDate) > 0) {
          throw new ValidationError(
            'The simulation cannot advance beyond the experiment end date.',
          );
        }

        const underlyings = await this.database.underlyings
          .where('portfolioId')
          .equals(portfolioId)
          .toArray();
        const existingQuotes = await this.database.marketQuotes
          .where('portfolioId')
          .equals(portfolioId)
          .sortBy('date');
        let simulationState = requireSimulationState(
          await this.database.simulationState.get(portfolioId),
          portfolioId,
        );
        let evolvingPortfolio = { ...portfolio };
        let transactions = initialTransactions.slice();
        let projection = initialProjection;
        const quotes = existingQuotes.slice();
        const snapshots: DailySnapshot[] = [];

        while (compareIsoDates(evolvingPortfolio.simulationDate, targetDate) < 0) {
          const nextDate = addDays(evolvingPortfolio.simulationDate, 1);
          const currentQuotes = latestQuotes(quotes, evolvingPortfolio.simulationDate);
          for (const underlying of underlyings) {
            if (underlying.source === 'manual') {
              if (!currentQuotes.has(underlying.symbol)) {
                throw new FinancialInvariantError(
                  `Missing observation history for ${underlying.symbol}.`,
                );
              }
              continue;
            }
            const existing = quotes.find(
              (quote) => quote.symbol === underlying.symbol && quote.date === nextDate,
            );
            if (existing) {
              continue;
            }
            const previous = currentQuotes.get(underlying.symbol);
            if (!previous) {
              throw new FinancialInvariantError(
                `Missing price history for ${underlying.symbol}.`,
              );
            }
            const simulated = simulateNextUnderlyingQuote({
              portfolioId,
              underlying,
              latestQuote: previous,
              rngState: simulationState.rngState,
              timestamp,
            });
            quotes.push(simulated.quote);
            await this.database.marketQuotes.add(simulated.quote);
            simulationState = {
              ...simulationState,
              rngState: simulated.rngState,
            };
          }

          simulationState = {
            ...simulationState,
            lastProcessedDate: nextDate,
            updatedAt: timestamp,
          };
          evolvingPortfolio = {
            ...evolvingPortfolio,
            simulationDate: nextDate,
            updatedAt: timestamp,
          };
          const quotesForDate = latestQuotes(quotes, nextDate);
          const expirations = createExpirationTransactions({
            portfolio: evolvingPortfolio,
            projection,
            transactions,
            timestamp,
            effectiveDate: nextDate,
            underlyingPricesCents: pricesMap(quotesForDate),
            idFor: () => this.idFactory(),
          });
          if (expirations.length > 0) {
            await this.database.transactions.bulkAdd(expirations);
            transactions = [...transactions, ...expirations];
            projection = replayPortfolioTransactions(portfolioId, transactions);
          }

          const metrics = calculatePortfolioMetrics(
            evolvingPortfolio,
            projection,
            pricesMap(quotesForDate),
            new Map(
              [...quotesForDate].map(([symbol, quote]) => [
                symbol,
                quote.annualVolatility,
              ]),
            ),
          );
          const benchmarkQuote = quotesForDate.get(evolvingPortfolio.benchmarkSymbol);
          const benchmarkStart = quotes.find(
            (quote) =>
              quote.symbol === evolvingPortfolio.benchmarkSymbol &&
              quote.date === evolvingPortfolio.startDate,
          );
          if (!benchmarkQuote || !benchmarkStart) {
            throw new FinancialInvariantError('Benchmark history is incomplete.');
          }
          const benchmarkValueCents = buyAndHoldBenchmarkValue(
            evolvingPortfolio.startingCapitalCents,
            benchmarkStart.priceCents,
            benchmarkQuote.priceCents,
          );
          snapshots.push(
            createDailySnapshot(
              evolvingPortfolio,
              metrics,
              benchmarkValueCents,
              this.idFactory(),
              timestamp,
            ),
          );
        }

        await this.writeProjection(projection);
        if (snapshots.length > 0) {
          await this.database.dailySnapshots.bulkPut(snapshots);
        }
        await this.database.portfolios.put(evolvingPortfolio);
        await this.database.simulationState.put(simulationState);
        await this.markDataChanged(timestamp);
      },
    );
  }

  async setUnderlyingPrice(input: MarketQuoteInput): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const portfolio = await this.database.portfolios.get(input.portfolioId);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${input.portfolioId} was not found.`);
        }
        assertActive(portfolio);
        if (portfolio.timeMode !== 'sandbox') {
          throw new ValidationError(
            'Manual prices are available only for sandbox portfolios.',
          );
        }
        const underlying = await this.database.underlyings
          .where('[portfolioId+symbol]')
          .equals([portfolio.id, input.symbol])
          .first();
        if (!underlying) {
          throw new ValidationError(`Unknown underlying ${input.symbol}.`);
        }
        if (underlying.source !== 'simulated') {
          throw new ValidationError(
            'Record a dated observation for manual stock underlyings.',
          );
        }
        if (
          !Number.isSafeInteger(input.priceCents) ||
          input.priceCents <= 0 ||
          input.priceCents > MAX_SAFE_MINOR_UNITS
        ) {
          throw new ValidationError('Underlying price must be positive integer cents.');
        }
        const currentQuote = await this.currentQuote(
          portfolio.id,
          underlying.symbol,
          portfolio.simulationDate,
        );
        await this.database.marketQuotes.add({
          id: this.idFactory(),
          portfolioId: portfolio.id,
          symbol: underlying.symbol,
          date: portfolio.simulationDate,
          timestamp: nextAppendQuoteTimestamp(
            portfolio.simulationDate,
            timestamp,
            currentQuote,
          ),
          currency: portfolio.currency,
          priceCents: input.priceCents,
          annualVolatility: underlying.annualVolatility,
          source: 'manual',
          provenance: 'manual-scenario',
        });
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async setUnderlyingVolatility(
    portfolioId: string,
    symbol: string,
    annualVolatility: number,
  ): Promise<void> {
    const timestamp = this.now();
    if (
      !Number.isFinite(annualVolatility) ||
      annualVolatility < 0 ||
      annualVolatility > 5
    ) {
      throw new ValidationError('Volatility must be between 0 and 5.');
    }
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const portfolio = await this.database.portfolios.get(portfolioId);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
        }
        assertActive(portfolio);
        const normalizedSymbol = symbol.trim().toUpperCase();
        const underlying = await this.database.underlyings
          .where('[portfolioId+symbol]')
          .equals([portfolioId, normalizedSymbol])
          .first();
        if (!underlying) {
          throw new ValidationError(`Unknown underlying ${normalizedSymbol}.`);
        }
        if (underlying.source !== 'simulated') {
          throw new ValidationError(
            'Update manual stock volatility by recording a new dated observation.',
          );
        }
        await this.database.underlyings.update(underlying.id, {
          annualVolatility,
        });
        const quote = await this.currentQuote(
          portfolioId,
          normalizedSymbol,
          portfolio.simulationDate,
        );
        if (quote.currency !== portfolio.currency) {
          throw new ValidationError(
            'Underlying quote currency does not match the portfolio.',
          );
        }
        await this.database.marketQuotes.add({
          id: this.idFactory(),
          portfolioId,
          symbol: normalizedSymbol,
          date: portfolio.simulationDate,
          timestamp: nextAppendQuoteTimestamp(
            portfolio.simulationDate,
            timestamp,
            quote,
          ),
          currency: portfolio.currency,
          priceCents: quote.priceCents,
          annualVolatility,
          source: 'manual',
          provenance: 'manual-scenario',
        });
        await this.database.portfolios.update(portfolioId, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async addUnderlying(input: AddSimulatedUnderlyingInput): Promise<void> {
    const timestamp = this.now();
    const symbol = input.symbol.trim().toUpperCase();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const portfolio = await this.database.portfolios.get(input.portfolioId);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${input.portfolioId} was not found.`);
        }
        assertActive(portfolio);
        if (!symbol || !input.name.trim()) {
          throw new ValidationError('Underlying symbol and name are required.');
        }
        if (
          !Number.isSafeInteger(input.startingPriceCents) ||
          input.startingPriceCents <= 0 ||
          input.startingPriceCents > MAX_SAFE_MINOR_UNITS ||
          !Number.isFinite(input.annualVolatility) ||
          input.annualVolatility < 0 ||
          input.annualVolatility > 5
        ) {
          throw new ValidationError('Underlying price or volatility is invalid.');
        }
        const existing = await this.database.underlyings
          .where('[portfolioId+symbol]')
          .equals([portfolio.id, symbol])
          .first();
        if (existing) {
          throw new ValidationError(`${symbol} already exists in this experiment.`);
        }
        const underlying: Underlying = {
          id: `${portfolio.id}:${symbol}`,
          portfolioId: portfolio.id,
          symbol,
          name: input.name.trim(),
          source: 'simulated',
          currency: portfolio.currency,
          startingPriceCents: input.startingPriceCents,
          annualVolatility: input.annualVolatility,
          isBenchmark: false,
          createdAt: timestamp,
        };
        await this.database.underlyings.add(underlying);
        await this.database.marketQuotes.add({
          id: this.idFactory(),
          portfolioId: portfolio.id,
          symbol,
          date: portfolio.simulationDate,
          timestamp,
          currency: portfolio.currency,
          priceCents: input.startingPriceCents,
          annualVolatility: input.annualVolatility,
          source: 'manual',
          provenance: 'manual-scenario',
        });
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async addManualUnderlying(input: AddManualUnderlyingInput): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const portfolio = await this.database.portfolios.get(input.portfolioId);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${input.portfolioId} was not found.`);
        }
        assertActive(portfolio);
        const symbol = normalizeManualTicker(input.symbol);
        if (!input.name.trim()) {
          throw new ValidationError('Company or display name is required.');
        }
        if (!isSupportedCurrency(input.currency)) {
          throw new ValidationError('Observation currency is not supported.');
        }
        if (input.currency !== portfolio.currency) {
          throw new ValidationError(
            `Quote currency ${input.currency} does not match portfolio currency ${portfolio.currency}; no FX conversion is applied.`,
          );
        }
        if (
          !Number.isSafeInteger(input.priceCents) ||
          input.priceCents <= 0 ||
          input.priceCents > MAX_SAFE_MINOR_UNITS
        ) {
          throw new ValidationError('Observed price must be positive integer cents.');
        }
        if (
          !Number.isFinite(input.annualVolatility) ||
          input.annualVolatility < 0 ||
          input.annualVolatility > 5
        ) {
          throw new ValidationError('Model volatility must be between 0 and 5.');
        }
        const observedAt = observationTimestamp(input.asOfDate);
        if (compareIsoDates(input.asOfDate, portfolio.simulationDate) > 0) {
          throw new ValidationError(
            'Observation date cannot be later than the portfolio simulation date.',
          );
        }
        const existing = await this.database.underlyings
          .where('[portfolioId+symbol]')
          .equals([portfolio.id, symbol])
          .first();
        if (existing) {
          throw new ValidationError(`${symbol} already exists in this experiment.`);
        }
        const underlying: Underlying = {
          id: `${portfolio.id}:${symbol}`,
          portfolioId: portfolio.id,
          symbol,
          name: input.name.trim(),
          source: 'manual',
          currency: input.currency,
          startingPriceCents: input.priceCents,
          annualVolatility: input.annualVolatility,
          isBenchmark: false,
          createdAt: timestamp,
        };
        await this.database.underlyings.add(underlying);
        await this.database.marketQuotes.add({
          id: this.idFactory(),
          portfolioId: portfolio.id,
          symbol,
          date: input.asOfDate,
          timestamp,
          observedAt,
          currency: input.currency,
          priceCents: input.priceCents,
          annualVolatility: input.annualVolatility,
          source: 'manual',
          provenance: 'user-observation',
        });
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async recordManualObservation(input: RecordManualQuoteInput): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.metadata,
      ],
      async () => {
        const portfolio = await this.database.portfolios.get(input.portfolioId);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${input.portfolioId} was not found.`);
        }
        assertActive(portfolio);
        const symbol = normalizeManualTicker(input.symbol);
        const underlying = await this.database.underlyings
          .where('[portfolioId+symbol]')
          .equals([portfolio.id, symbol])
          .first();
        if (!underlying || underlying.source !== 'manual') {
          throw new ValidationError(
            `${symbol} is not a manual-observation underlying in this portfolio.`,
          );
        }
        if (!input.name.trim()) {
          throw new ValidationError('Company or display name is required.');
        }
        if (
          !isSupportedCurrency(input.currency) ||
          input.currency !== portfolio.currency ||
          input.currency !== underlying.currency
        ) {
          throw new ValidationError(
            `${symbol} observation currency must match the portfolio; no FX conversion is applied.`,
          );
        }
        if (
          !Number.isSafeInteger(input.priceCents) ||
          input.priceCents <= 0 ||
          input.priceCents > MAX_SAFE_MINOR_UNITS
        ) {
          throw new ValidationError('Observed price must be positive integer cents.');
        }
        if (
          !Number.isFinite(input.annualVolatility) ||
          input.annualVolatility < 0 ||
          input.annualVolatility > 5
        ) {
          throw new ValidationError('Model volatility must be between 0 and 5.');
        }
        const observedAt = observationTimestamp(input.asOfDate);
        if (compareIsoDates(input.asOfDate, portfolio.simulationDate) > 0) {
          throw new ValidationError(
            'Observation date cannot be later than the portfolio simulation date.',
          );
        }
        const latest = await this.currentQuote(
          portfolio.id,
          symbol,
          portfolio.simulationDate,
        );
        if (compareIsoDates(input.asOfDate, latest.date) < 0) {
          throw new ValidationError(
            'New observation dates cannot precede the latest recorded observation.',
          );
        }
        const entryTimestamp = nextAppendQuoteTimestamp(
          input.asOfDate,
          timestamp,
          latest,
        );
        await this.database.underlyings.update(underlying.id, {
          name: input.name.trim(),
          annualVolatility: input.annualVolatility,
        });
        await this.database.marketQuotes.add({
          id: this.idFactory(),
          portfolioId: portfolio.id,
          symbol,
          date: input.asOfDate,
          timestamp: entryTimestamp,
          observedAt,
          currency: input.currency,
          priceCents: input.priceCents,
          annualVolatility: input.annualVolatility,
          source: 'manual',
          provenance: 'user-observation',
        });
        await this.database.portfolios.update(portfolio.id, {
          updatedAt: timestamp,
        });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async saveJournalEntry(draft: JournalDraft): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.journal,
        this.database.metadata,
      ],
      async () => {
        const portfolio = await this.database.portfolios.get(draft.portfolioId);
        if (!portfolio) {
          throw new ValidationError(`Portfolio ${draft.portfolioId} was not found.`);
        }
        if (draft.transactionId) {
          const transaction = await this.database.transactions.get(draft.transactionId);
          if (!transaction || transaction.portfolioId !== portfolio.id) {
            throw new ValidationError(
              'Journal transaction reference belongs to another portfolio.',
            );
          }
        }
        if (draft.positionId) {
          const historicalPosition = await this.database.transactions
            .where('portfolioId')
            .equals(portfolio.id)
            .and(
              (transaction) =>
                transaction.type !== 'INITIAL_DEPOSIT' &&
                `${transaction.portfolioId}:${transaction.contract.id}` ===
                  draft.positionId,
            )
            .first();
          if (!historicalPosition) {
            throw new ValidationError(
              'Journal position reference is not part of this portfolio.',
            );
          }
        }
        const existing = draft.id
          ? await this.database.journal.get(draft.id)
          : undefined;
        if (existing && existing.portfolioId !== draft.portfolioId) {
          throw new ValidationError(
            'Journal entry cannot be moved between portfolios.',
          );
        }
        const entry = {
          id: draft.id ?? this.idFactory(),
          portfolioId: draft.portfolioId,
          date: portfolio.simulationDate,
          createdAt: existing?.createdAt ?? timestamp,
          updatedAt: timestamp,
          rationale: draft.rationale,
          outlook: draft.outlook,
          timeframe: draft.timeframe,
          exitPlan: draft.exitPlan,
          outcome: draft.outcome,
          lessons: draft.lessons,
          ...(draft.transactionId ? { transactionId: draft.transactionId } : {}),
          ...(draft.positionId ? { positionId: draft.positionId } : {}),
        };
        await this.database.journal.put(entry);
        await this.markDataChanged(timestamp);
      },
    );
  }

  async transitionPortfolio(
    portfolioId: string,
    action: PortfolioLifecycleAction,
  ): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.metadata,
      ],
      async () => {
        const { portfolio, projection } = await this.loadLedgerState(portfolioId);
        let next: Portfolio;
        switch (action) {
          case 'pause':
            next = pausePortfolio(portfolio, timestamp);
            break;
          case 'resume':
            next = resumePortfolio(portfolio, timestamp);
            break;
          case 'complete':
            if (compareIsoDates(portfolio.simulationDate, portfolio.endDate) < 0) {
              throw new ValidationError(
                'Advance to the experiment end date before completion.',
              );
            }
            if (projection.positions.length > 0) {
              throw new ValidationError(
                'All positions must be settled before completion.',
              );
            }
            next = completePortfolio(portfolio, timestamp);
            break;
          case 'archive':
            next = archivePortfolio(portfolio, timestamp);
            break;
        }
        await this.database.portfolios.put(next);
        await this.markDataChanged(timestamp);
      },
    );
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    const timestamp = this.now();
    const parsed = settingSchema.safeParse({ key, value });
    if (!parsed.success) {
      throw new ValidationError(`Setting ${key} has an invalid value.`);
    }
    await this.database.transaction(
      'rw',
      [this.database.settings, this.database.metadata],
      async () => {
        await this.database.settings.put({ key, value });
        await this.markDataChanged(timestamp);
      },
    );
  }

  async getSetting<T>(key: string, fallback: T): Promise<T> {
    const setting = await this.database.settings.get(key);
    if (!setting) {
      return fallback;
    }
    const parsed = settingSchema.safeParse(setting);
    if (!parsed.success) {
      throw new ValidationError(`Stored setting ${key} has an invalid value.`);
    }
    return parsed.data.value as T;
  }

  async rebuildProjections(portfolioId?: string): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.metadata,
      ],
      async () => {
        const portfolios = portfolioId
          ? [await this.database.portfolios.get(portfolioId)].filter(
              (portfolio): portfolio is Portfolio => Boolean(portfolio),
            )
          : await this.database.portfolios.toArray();
        if (portfolioId && portfolios.length === 0) {
          throw new ValidationError(`Portfolio ${portfolioId} was not found.`);
        }
        for (const portfolio of portfolios) {
          const transactions = await this.database.transactions
            .where('portfolioId')
            .equals(portfolio.id)
            .sortBy('sequence');
          const projection = replayPortfolioTransactions(portfolio.id, transactions);
          await this.writeProjection(projection);
        }
        await this.markDataChanged(timestamp);
      },
    );
  }

  async generateBackup(): Promise<ValidatedBackup> {
    const timestamp = this.now();
    const backup = validateBackupConsistency(
      await exportBackup(this.database, timestamp),
    );
    await this.database.metadata.put({
      key: 'lastBackupGeneratedAt',
      value: timestamp,
    });
    return backup;
  }

  async importBackup(backup: ValidatedBackup): Promise<void> {
    await replaceDatabaseFromBackup(this.database, backup, this.now());
  }

  async resetApplication(): Promise<void> {
    const timestamp = this.now();
    await this.database.transaction(
      'rw',
      [
        this.database.portfolios,
        this.database.transactions,
        this.database.positions,
        this.database.underlyings,
        this.database.marketQuotes,
        this.database.dailySnapshots,
        this.database.journal,
        this.database.settings,
        this.database.metadata,
        this.database.simulationState,
      ],
      async () => {
        const tables: Table<object, string>[] = [
          this.database.portfolios,
          this.database.transactions,
          this.database.positions,
          this.database.underlyings,
          this.database.marketQuotes,
          this.database.dailySnapshots,
          this.database.journal,
          this.database.settings,
          this.database.metadata,
          this.database.simulationState,
        ];
        for (const table of tables) {
          await table.clear();
        }
        await this.database.metadata.bulkPut([
          { key: 'dataChangedAt', value: timestamp },
          { key: 'databaseVersion', value: String(DATABASE_VERSION) },
          { key: 'applicationVersion', value: '0.1.0' },
        ]);
      },
    );
  }
}

export const optionsLabService = new OptionsLabService();
