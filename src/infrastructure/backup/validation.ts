import { ZodError } from 'zod';

import {
  APPLICATION_VERSION,
  BACKUP_APPLICATION_ID,
  BACKUP_SCHEMA_VERSION,
  MAX_SAFE_MINOR_UNITS,
} from '../../domain/constants';
import { compareIsoDates } from '../../domain/dates';
import { FinancialInvariantError, ValidationError } from '../../domain/errors';
import { latestQuoteOnOrBefore } from '../../domain/market/quotes';
import type {
  LedgerTransaction,
  OptionContract,
  Portfolio,
  PortfolioProjection,
  PositionProjection,
} from '../../domain/models';
import { safeAdd } from '../../domain/money';
import { optionIntrinsicValueCents } from '../../domain/options/pricing';
import { replayPortfolioTransactions } from '../../domain/portfolio/replay';
import { backupSchema, type ValidatedBackup } from './schemas';

export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniqueBy<T>(rows: T[], key: (row: T) => string, label: string): void {
  const values = new Set<string>();
  for (const row of rows) {
    const value = key(row);
    if (!value || values.has(value)) {
      throw new ValidationError(`${label} contains a duplicate key: ${value}`);
    }
    values.add(value);
  }
}

function assertDateInPortfolio(
  date: string,
  portfolio: Portfolio,
  label: string,
): void {
  if (
    compareIsoDates(date, portfolio.startDate) < 0 ||
    compareIsoDates(date, portfolio.simulationDate) > 0
  ) {
    throw new ValidationError(
      `${label} is outside the simulation range for ${portfolio.name}.`,
    );
  }
}

function matchingContract(left: OptionContract, right: OptionContract): boolean {
  return (
    left.id === right.id &&
    left.underlyingSymbol === right.underlyingSymbol &&
    left.optionType === right.optionType &&
    left.strikeCents === right.strikeCents &&
    left.expirationDate === right.expirationDate &&
    left.multiplier === right.multiplier &&
    left.currency === right.currency
  );
}

function matchingPosition(
  left: PositionProjection,
  right: PositionProjection,
): boolean {
  return (
    left.id === right.id &&
    left.portfolioId === right.portfolioId &&
    matchingContract(left.contract, right.contract) &&
    left.openQuantity === right.openQuantity &&
    left.costBasisCents === right.costBasisCents &&
    left.createdAt === right.createdAt &&
    left.updatedAt === right.updatedAt &&
    left.lots.length === right.lots.length &&
    left.lots.every((lot, index) => {
      const other = right.lots[index];
      return (
        other !== undefined &&
        lot.transactionId === other.transactionId &&
        lot.openedAt === other.openedAt &&
        lot.quantity === other.quantity &&
        lot.premiumPerShareCents === other.premiumPerShareCents &&
        lot.costBasisPerShareCents === other.costBasisPerShareCents &&
        lot.purchaseSequence === other.purchaseSequence
      );
    })
  );
}

function migrateVersionZero(raw: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(raw.data)) {
    throw new ValidationError('Legacy backup data is missing.');
  }
  const settings = isRecord(raw.data.settings)
    ? Object.entries(raw.data.settings).map(([key, value]) => ({
        key,
        value,
      }))
    : raw.data.settings;
  return {
    ...raw,
    schemaVersion: 1,
    applicationVersion: APPLICATION_VERSION,
    data: {
      ...raw.data,
      positions: raw.data.positions ?? [],
      settings,
    },
  };
}

function migrateRecordArray(
  value: unknown,
  migrate: (row: Record<string, unknown>) => Record<string, unknown>,
): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value.map((row: unknown) => (isRecord(row) ? migrate(row) : row));
}

function migrateVersionOne(raw: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(raw.data)) {
    throw new ValidationError('Backup data must be a JSON object.');
  }
  const portfolioCurrencies = new Map<string, unknown>();
  if (Array.isArray(raw.data.portfolios)) {
    for (const value of raw.data.portfolios) {
      if (isRecord(value) && typeof value.id === 'string') {
        portfolioCurrencies.set(value.id, value.currency ?? 'EUR');
      }
    }
  }
  const currencyFor = (portfolioId: unknown): unknown =>
    typeof portfolioId === 'string'
      ? (portfolioCurrencies.get(portfolioId) ?? 'EUR')
      : 'EUR';

  const migrateContract = (contract: unknown): unknown =>
    isRecord(contract)
      ? { ...contract, currency: contract.currency ?? 'EUR' }
      : contract;
  const migrateLedgerRow = (row: Record<string, unknown>) => ({
    ...row,
    currency: row.currency ?? currencyFor(row.portfolioId),
    ...(row.contract === undefined ? {} : { contract: migrateContract(row.contract) }),
  });
  const migratePosition = (row: Record<string, unknown>) => ({
    ...row,
    ...(row.contract === undefined ? {} : { contract: migrateContract(row.contract) }),
  });

  return {
    ...raw,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    applicationVersion: APPLICATION_VERSION,
    data: {
      ...raw.data,
      portfolios: migrateRecordArray(raw.data.portfolios, (row) => ({
        ...row,
        currency: row.currency ?? 'EUR',
      })),
      transactions: migrateRecordArray(raw.data.transactions, migrateLedgerRow),
      positions: migrateRecordArray(raw.data.positions, migratePosition),
      underlyings: migrateRecordArray(raw.data.underlyings, (row) => ({
        ...row,
        source: row.source ?? 'simulated',
        currency: row.currency ?? currencyFor(row.portfolioId),
      })),
      marketQuotes: migrateRecordArray(raw.data.marketQuotes, (row) => {
        const source = row.source;
        return {
          ...row,
          currency: row.currency ?? currencyFor(row.portfolioId),
          provenance:
            row.provenance ??
            (source === 'manual' ? 'manual-scenario' : 'local-simulation'),
        };
      }),
    },
  };
}

function migrateBackup(raw: unknown): unknown {
  if (!isRecord(raw)) {
    throw new ValidationError('Backup root must be a JSON object.');
  }
  if (raw.application !== BACKUP_APPLICATION_ID) {
    throw new ValidationError('The selected file is not an OptionsLab backup.');
  }

  if (raw.schemaVersion === BACKUP_SCHEMA_VERSION) {
    return raw;
  }
  if (raw.schemaVersion === 0) {
    return migrateVersionOne(migrateVersionZero(raw));
  }
  if (raw.schemaVersion === 1) {
    return migrateVersionOne(raw);
  }

  throw new ValidationError(
    `Backup schema ${String(raw.schemaVersion)} is not supported by this application.`,
  );
}

export function validateBackupConsistency(backup: ValidatedBackup): ValidatedBackup {
  const {
    portfolios,
    transactions,
    positions,
    underlyings,
    marketQuotes,
    dailySnapshots,
    journal,
    settings,
    metadata,
    simulationState,
  } = backup.data;

  uniqueBy(portfolios, (row) => row.id, 'Portfolios');
  uniqueBy(transactions, (row) => row.id, 'Transactions');
  uniqueBy(positions, (row) => row.id, 'Position projections');
  uniqueBy(underlyings, (row) => row.id, 'Underlyings');
  uniqueBy(marketQuotes, (row) => row.id, 'Market quotes');
  uniqueBy(dailySnapshots, (row) => row.id, 'Daily snapshots');
  uniqueBy(journal, (row) => row.id, 'Journal');
  uniqueBy(settings, (row) => row.key, 'Settings');
  uniqueBy(metadata, (row) => row.key, 'Metadata');
  uniqueBy(simulationState, (row) => row.portfolioId, 'Simulation state');

  uniqueBy(
    transactions,
    (row) => `${row.portfolioId}:${row.sequence}`,
    'Transaction sequences',
  );
  uniqueBy(
    underlyings,
    (row) => `${row.portfolioId}:${row.symbol}`,
    'Underlying symbols',
  );
  uniqueBy(dailySnapshots, (row) => `${row.portfolioId}:${row.date}`, 'Snapshot dates');

  const portfolioIds = new Set(portfolios.map((portfolio) => portfolio.id));
  const portfoliosById = new Map(
    portfolios.map((portfolio) => [portfolio.id, portfolio]),
  );
  const projections = new Map<string, PortfolioProjection>();
  const ensurePortfolio = (portfolioId: string, label: string) => {
    if (!portfolioIds.has(portfolioId)) {
      throw new ValidationError(`${label} references an unknown portfolio.`);
    }
  };

  for (const portfolio of portfolios) {
    if (compareIsoDates(portfolio.startDate, portfolio.endDate) >= 0) {
      throw new ValidationError(
        `${portfolio.name} end date must be after its start date.`,
      );
    }
    if (compareIsoDates(portfolio.simulationDate, portfolio.startDate) < 0) {
      throw new ValidationError(
        `${portfolio.name} has a simulation date before its start date.`,
      );
    }
    if (compareIsoDates(portfolio.simulationDate, portfolio.endDate) > 0) {
      throw new ValidationError(
        `${portfolio.name} has a simulation date after its end date.`,
      );
    }
    if (
      portfolio.startingCapitalCents <= 0 ||
      portfolio.startingCapitalCents > MAX_SAFE_MINOR_UNITS
    ) {
      throw new ValidationError(`${portfolio.name} has invalid starting capital.`);
    }
    const ledger = transactions.filter(
      (transaction) => transaction.portfolioId === portfolio.id,
    );
    const projection = replayPortfolioTransactions(portfolio.id, ledger);
    projections.set(portfolio.id, projection);
    if (projection.depositsCents !== portfolio.startingCapitalCents) {
      throw new FinancialInvariantError(
        `${portfolio.name} ledger deposit does not match its configuration.`,
      );
    }
    const portfolioUnderlyings = underlyings.filter(
      (underlying) => underlying.portfolioId === portfolio.id,
    );
    if (
      !portfolioUnderlyings.some(
        (underlying) => underlying.symbol === portfolio.benchmarkSymbol,
      )
    ) {
      throw new ValidationError(
        `${portfolio.name} references an unknown benchmark underlying.`,
      );
    }
    const benchmarkFlags = portfolioUnderlyings.filter(
      (underlying) => underlying.isBenchmark,
    );
    const benchmark = benchmarkFlags[0];
    if (
      !benchmark ||
      benchmarkFlags.length !== 1 ||
      benchmark.symbol !== portfolio.benchmarkSymbol ||
      benchmark.source !== 'simulated'
    ) {
      throw new ValidationError(
        `${portfolio.name} benchmark flag does not match its configuration.`,
      );
    }
    const symbols = new Set(
      portfolioUnderlyings.map((underlying) => underlying.symbol),
    );
    for (const underlying of portfolioUnderlyings) {
      if (underlying.currency !== portfolio.currency) {
        throw new ValidationError(
          `${underlying.symbol} currency does not match ${portfolio.name}.`,
        );
      }
      const currentQuote = latestQuoteOnOrBefore(
        marketQuotes,
        portfolio.id,
        underlying.symbol,
        portfolio.simulationDate,
      );
      if (!currentQuote) {
        throw new ValidationError(
          `${underlying.symbol} has no price history for ${portfolio.name}.`,
        );
      }
      if (currentQuote.annualVolatility !== underlying.annualVolatility) {
        throw new ValidationError(
          `${underlying.symbol} volatility does not match its current quote.`,
        );
      }
      if (currentQuote.currency !== portfolio.currency) {
        throw new ValidationError(
          `${underlying.symbol} quote currency does not match ${portfolio.name}.`,
        );
      }
    }
    for (const transaction of ledger) {
      if (transaction.currency !== portfolio.currency) {
        throw new ValidationError(
          `Transaction ${transaction.id} currency does not match ${portfolio.name}.`,
        );
      }
      if (
        transaction.type !== 'INITIAL_DEPOSIT' &&
        !symbols.has(transaction.contract.underlyingSymbol)
      ) {
        throw new ValidationError(
          `${portfolio.name} contains a transaction with an unknown underlying.`,
        );
      }
      assertDateInPortfolio(
        transaction.effectiveDate,
        portfolio,
        `Transaction ${transaction.id}`,
      );
      if (transaction.type === 'INITIAL_DEPOSIT') {
        if (transaction.effectiveDate !== portfolio.startDate) {
          throw new ValidationError(
            `${portfolio.name} initial deposit date does not match its start date.`,
          );
        }
        continue;
      }
      if (compareIsoDates(transaction.contract.expirationDate, portfolio.endDate) > 0) {
        throw new ValidationError(
          `Transaction ${transaction.id} references a contract beyond the experiment.`,
        );
      }
      if (transaction.contract.multiplier !== portfolio.contractMultiplier) {
        throw new ValidationError(
          `Transaction ${transaction.id} has a contract multiplier that differs from its portfolio.`,
        );
      }
      if (transaction.contract.currency !== portfolio.currency) {
        throw new ValidationError(
          `Transaction ${transaction.id} contract currency differs from its portfolio.`,
        );
      }
      if (
        transaction.type === 'EXERCISE' ||
        transaction.type === 'EXPIRATION_SETTLEMENT'
      ) {
        const quote = latestQuoteOnOrBefore(
          marketQuotes,
          portfolio.id,
          transaction.contract.underlyingSymbol,
          transaction.effectiveDate,
        );
        if (!quote) {
          throw new ValidationError(
            `Transaction ${transaction.id} has no underlying quote for settlement.`,
          );
        }
        const intrinsic = optionIntrinsicValueCents(
          quote.priceCents,
          transaction.contract,
        );
        if (transaction.premiumPerShareCents !== intrinsic) {
          throw new FinancialInvariantError(
            `Transaction ${transaction.id} does not match intrinsic settlement value.`,
          );
        }
      }
    }
    if (Date.parse(portfolio.updatedAt) < Date.parse(portfolio.createdAt)) {
      throw new ValidationError(`${portfolio.name} has inconsistent timestamps.`);
    }
    if (
      (portfolio.completedAt &&
        Date.parse(portfolio.completedAt) < Date.parse(portfolio.createdAt)) ||
      (portfolio.archivedAt &&
        Date.parse(portfolio.archivedAt) < Date.parse(portfolio.createdAt)) ||
      (portfolio.completedAt && portfolio.updatedAt < portfolio.completedAt) ||
      (portfolio.archivedAt && portfolio.updatedAt < portfolio.archivedAt)
    ) {
      throw new ValidationError(
        `${portfolio.name} lifecycle timestamps are inconsistent.`,
      );
    }
    if (
      portfolio.status === 'completed' &&
      (!portfolio.completedAt ||
        portfolio.archivedAt ||
        portfolio.simulationDate !== portfolio.endDate ||
        projection.positions.length > 0)
    ) {
      throw new ValidationError(`${portfolio.name} is not fully completed.`);
    }
    if (portfolio.status === 'archived' && !portfolio.archivedAt) {
      throw new ValidationError(`${portfolio.name} has an invalid archive timestamp.`);
    }
    if (
      portfolio.status === 'archived' &&
      portfolio.completedAt &&
      ((portfolio.archivedAt ?? '') < portfolio.completedAt ||
        portfolio.simulationDate !== portfolio.endDate ||
        projection.positions.length > 0)
    ) {
      throw new ValidationError(`${portfolio.name} archived state is inconsistent.`);
    }
    if (
      (portfolio.status === 'active' || portfolio.status === 'paused') &&
      (portfolio.completedAt || portfolio.archivedAt)
    ) {
      throw new ValidationError(
        `${portfolio.name} has completion metadata while not completed.`,
      );
    }
  }

  for (const rows of [
    positions,
    underlyings,
    marketQuotes,
    dailySnapshots,
    journal,
    simulationState,
  ]) {
    for (const row of rows) {
      ensurePortfolio(row.portfolioId, 'A backup row');
    }
  }
  for (const transaction of transactions) {
    ensurePortfolio(transaction.portfolioId, 'A transaction');
  }
  for (const position of positions) {
    const expected = projections
      .get(position.portfolioId)
      ?.positions.find((candidate) => candidate.id === position.id);
    if (!expected || !matchingPosition(position, expected)) {
      throw new ValidationError(
        `Position projection ${position.id} does not match the ledger.`,
      );
    }
  }
  for (const quote of marketQuotes) {
    const portfolio = portfoliosById.get(quote.portfolioId);
    if (!portfolio) {
      throw new ValidationError(`Quote ${quote.id} references an unknown portfolio.`);
    }
    if (compareIsoDates(quote.date, portfolio.simulationDate) > 0) {
      throw new ValidationError(
        `Quote ${quote.id} is outside the simulation range because it is later than the portfolio simulation date.`,
      );
    }
    if (
      quote.provenance !== 'user-observation' &&
      compareIsoDates(quote.date, portfolio.startDate) < 0
    ) {
      throw new ValidationError(
        `Quote ${quote.id} predates ${portfolio.name} but is not a user observation.`,
      );
    }
    const underlying = underlyings.find(
      (candidate) =>
        candidate.portfolioId === quote.portfolioId &&
        candidate.symbol === quote.symbol,
    );
    if (!underlying) {
      throw new ValidationError(
        `Quote ${quote.id} references an unknown underlying symbol.`,
      );
    }
    if (
      quote.currency !== portfolio.currency ||
      quote.currency !== underlying.currency
    ) {
      throw new ValidationError(
        `Quote ${quote.id} currency does not match its portfolio and underlying.`,
      );
    }
    if (
      (underlying.source === 'manual' && quote.provenance !== 'user-observation') ||
      (underlying.source === 'simulated' && quote.provenance === 'user-observation')
    ) {
      throw new ValidationError(
        `Quote ${quote.id} provenance does not match its underlying source.`,
      );
    }
  }
  for (const snapshot of dailySnapshots) {
    const portfolio = portfoliosById.get(snapshot.portfolioId);
    if (!portfolio) {
      throw new ValidationError(
        `Snapshot ${snapshot.id} references an unknown portfolio.`,
      );
    }
    assertDateInPortfolio(snapshot.date, portfolio, `Snapshot ${snapshot.id}`);
    const accountValue = safeAdd(
      snapshot.cashCents,
      snapshot.optionsMarketValueCents,
      'snapshot account value',
    );
    const totalPnl = safeAdd(
      snapshot.realizedPnlCents,
      snapshot.unrealizedPnlCents,
      'snapshot total P&L',
    );
    if (
      snapshot.cashCents < 0 ||
      accountValue !== snapshot.accountValueCents ||
      totalPnl !==
        safeAdd(
          snapshot.accountValueCents,
          -portfolio.startingCapitalCents,
          'snapshot capital change',
        )
    ) {
      throw new FinancialInvariantError(
        `Snapshot ${snapshot.id} has inconsistent financial totals.`,
      );
    }
  }
  const transactionById = new Map(
    transactions.map((transaction: LedgerTransaction) => [transaction.id, transaction]),
  );
  const transactionsByPositionId = new Map<string, LedgerTransaction[]>();
  for (const transaction of transactions) {
    if (transaction.type === 'INITIAL_DEPOSIT') {
      continue;
    }
    const positionId = `${transaction.portfolioId}:${transaction.contract.id}`;
    const rows = transactionsByPositionId.get(positionId) ?? [];
    rows.push(transaction);
    transactionsByPositionId.set(positionId, rows);
  }
  for (const entry of journal) {
    if (entry.transactionId) {
      const transaction = transactionById.get(entry.transactionId);
      if (!transaction || transaction.portfolioId !== entry.portfolioId) {
        throw new ValidationError(
          `Journal entry ${entry.id} references a transaction from another portfolio.`,
        );
      }
      if (compareIsoDates(entry.date, transaction.effectiveDate) < 0) {
        throw new ValidationError(
          `Journal entry ${entry.id} predates its referenced transaction.`,
        );
      }
    }
    if (entry.positionId) {
      const rows = transactionsByPositionId.get(entry.positionId);
      const firstBuy = rows?.find((transaction) => transaction.type === 'BUY_TO_OPEN');
      if (
        !rows ||
        !firstBuy ||
        rows.some((transaction) => transaction.portfolioId !== entry.portfolioId) ||
        compareIsoDates(entry.date, firstBuy.effectiveDate) < 0
      ) {
        throw new ValidationError(
          `Journal entry ${entry.id} references an invalid position.`,
        );
      }
    }
    const portfolio = portfoliosById.get(entry.portfolioId);
    if (!portfolio) {
      throw new ValidationError(
        `Journal entry ${entry.id} references an unknown portfolio.`,
      );
    }
    assertDateInPortfolio(entry.date, portfolio, `Journal entry ${entry.id}`);
    if (Date.parse(entry.updatedAt) < Date.parse(entry.createdAt)) {
      throw new ValidationError(
        `Journal entry ${entry.id} has inconsistent timestamps.`,
      );
    }
  }
  for (const portfolio of portfolios) {
    const states = simulationState.filter(
      (state) => state.portfolioId === portfolio.id,
    );
    if (states.length !== 1) {
      throw new ValidationError(
        `${portfolio.name} must have exactly one simulation state.`,
      );
    }
    if (states[0]?.lastProcessedDate !== portfolio.simulationDate) {
      throw new ValidationError(`${portfolio.name} simulation clock is inconsistent.`);
    }
  }
  const selectedPortfolio = settings.find(
    (setting) => setting.key === 'selectedPortfolioId',
  );
  if (
    selectedPortfolio &&
    selectedPortfolio.value !== null &&
    (typeof selectedPortfolio.value !== 'string' ||
      !portfolioIds.has(selectedPortfolio.value))
  ) {
    throw new ValidationError(
      'The selected portfolio setting references an unknown portfolio.',
    );
  }

  return backup;
}

export function parseAndValidateBackup(json: string): ValidatedBackup {
  if (new TextEncoder().encode(json).byteLength > MAX_BACKUP_BYTES) {
    throw new ValidationError('Backup files larger than 20 MB are not supported.');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch {
    throw new ValidationError('The selected file is not valid JSON.');
  }

  const migrated = migrateBackup(raw);
  try {
    const parsed = backupSchema.parse(migrated);
    return validateBackupConsistency(parsed);
  } catch (error) {
    if (error instanceof ZodError) {
      const first = error.issues[0];
      const location = first?.path.length ? ` at ${first.path.join('.')}` : '';
      throw new ValidationError(
        `Backup validation failed${location}: ${first?.message ?? 'invalid data'}.`,
      );
    }
    throw error;
  }
}
