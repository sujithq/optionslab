import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';

import { OptionsLabService } from '../../src/application/services/OptionsLabService';
import { FixedClock } from '../../src/domain/dates';
import type { OptionContract } from '../../src/domain/models';
import { createExperiment } from '../../src/domain/portfolio/experiment';
import {
  backupFilename,
  backupToJson,
  previewBackup,
} from '../../src/infrastructure/backup/service';
import { parseAndValidateBackup } from '../../src/infrastructure/backup/validation';
import {
  createOptionsLabDatabase,
  DATABASE_VERSION,
  type OptionsLabDatabase,
} from '../../src/infrastructure/persistence/database';

const databases: OptionsLabDatabase[] = [];

function createService(name: string) {
  const database = createOptionsLabDatabase(name);
  databases.push(database);
  let sequence = 0;
  const service = new OptionsLabService(database, {
    clock: new FixedClock('2027-01-01'),
    now: () => `2027-01-01T00:00:${String(sequence).padStart(2, '0')}.000Z`,
    idFactory: () => {
      sequence += 1;
      return `id-${sequence}`;
    },
  });
  return { database, service };
}

const callContract: OptionContract = {
  id: 'TECH:CALL:10000:2027-02-01:100',
  underlyingSymbol: 'TECH',
  optionType: 'CALL',
  strikeCents: 10_000,
  expirationDate: '2027-02-01',
  multiplier: 100,
  currency: 'EUR',
};

afterEach(async () => {
  await Promise.all(databases.splice(0).map((database) => database.delete()));
});

describe('Dexie portfolio persistence', () => {
  it('persists a complete vertical slice and isolates portfolios', async () => {
    const { service } = createService('persistence-isolation');
    await service.initialize();
    const first = await service.createPortfolio({
      name: 'First experiment',
      timeMode: 'sandbox',
    });
    const second = await service.createPortfolio({
      name: 'Second experiment',
      timeMode: 'sandbox',
    });

    await service.buyOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    await service.advanceSandbox(first.portfolio.id, 1);
    await service.saveJournalEntry({
      portfolioId: first.portfolio.id,
      rationale: 'Testing an isolated bullish experiment.',
      outlook: 'TECH rises.',
      timeframe: 'One month.',
      exitPlan: 'Sell before expiry.',
      outcome: '',
      lessons: '',
    });

    const reloadedFirst = await service.getPortfolioView(first.portfolio.id);
    const reloadedSecond = await service.getPortfolioView(second.portfolio.id);

    expect(reloadedFirst.projection.cashCents).toBeLessThan(1_000_000);
    expect(reloadedFirst.projection.positions).toHaveLength(1);
    expect(reloadedFirst.quotes).toHaveLength(6);
    expect(reloadedFirst.journal).toHaveLength(1);
    expect(reloadedFirst.snapshots).toHaveLength(1);

    expect(reloadedSecond.projection.cashCents).toBe(1_000_000);
    expect(reloadedSecond.projection.positions).toHaveLength(0);
    expect(reloadedSecond.transactions).toHaveLength(1);
    expect(reloadedSecond.quotes).toHaveLength(3);
    expect(reloadedSecond.journal).toHaveLength(0);
    expect(reloadedSecond.snapshots).toHaveLength(0);
    expect(reloadedSecond.simulationState.rngState).toBe(
      second.simulationState.rngState,
    );
  });

  it('rebuilds projections from the ledger without sharing state', async () => {
    const { database, service } = createService('projection-rebuild');
    const first = await service.createPortfolio({
      name: 'Projection',
      timeMode: 'sandbox',
    });
    await service.buyOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    await database.positions.clear();

    await service.rebuildProjections(first.portfolio.id);
    const reloaded = await service.getPortfolioView(first.portfolio.id);

    expect(reloaded.projection.positions).toHaveLength(1);
    expect(await database.positions.count()).toBe(1);
  });

  it('supports partial close with an atomic projection update', async () => {
    const { service } = createService('partial-close');
    const first = await service.createPortfolio({
      name: 'Partial close',
      timeMode: 'sandbox',
    });
    await service.buyOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 3,
    });
    await service.setUnderlyingPrice({
      portfolioId: first.portfolio.id,
      symbol: 'TECH',
      priceCents: 11_000,
    });
    await service.sellOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 2,
      manualPremiumPerShareCents: 1_200,
    });
    const view = await service.getPortfolioView(first.portfolio.id);

    expect(view.projection.positions[0]?.openQuantity).toBe(1);
    expect(view.projection.realizedPnlCents).toBeGreaterThan(0);
    expect(view.projection.cashCents).toBeGreaterThan(0);
  });

  it('persists an intrinsic-value exercise and retains the remaining FIFO lot', async () => {
    const { service } = createService('exercise');
    const first = await service.createPortfolio({
      name: 'Exercise',
      timeMode: 'sandbox',
    });
    await service.buyOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 2,
    });
    await service.setUnderlyingPrice({
      portfolioId: first.portfolio.id,
      symbol: 'TECH',
      priceCents: 13_000,
    });
    await service.exerciseOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 1,
    });

    const view = await service.getPortfolioView(first.portfolio.id);
    expect(view.projection.positions[0]?.openQuantity).toBe(1);
    expect(view.projection.closedTrades).toEqual([
      expect.objectContaining({
        transactionType: 'EXERCISE',
        proceedsCents: 300_000,
      }),
    ]);
    const backup = await service.generateBackup();
    expect(() => parseAndValidateBackup(backupToJson(backup))).not.toThrow();
  });

  it('edits a journal linked to a position after that position closes', async () => {
    const { service } = createService('closed-position-journal');
    const created = await service.createPortfolio({
      name: 'Closed journal',
      timeMode: 'sandbox',
    });
    await service.buyOption({
      portfolioId: created.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    const open = await service.getPortfolioView(created.portfolio.id);
    const positionId = open.projection.positions[0]?.id;
    if (!positionId) {
      throw new Error('The closed-position journal fixture is incomplete.');
    }
    await service.saveJournalEntry({
      portfolioId: created.portfolio.id,
      rationale: 'Plan before close.',
      outlook: '',
      timeframe: '',
      exitPlan: '',
      outcome: '',
      lessons: '',
      positionId,
    });
    const original = (await service.getPortfolioView(created.portfolio.id)).journal[0];
    if (!original) {
      throw new Error('The journal entry fixture is incomplete.');
    }
    await service.setUnderlyingPrice({
      portfolioId: created.portfolio.id,
      symbol: 'TECH',
      priceCents: 11_000,
    });
    await service.sellOption({
      portfolioId: created.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    await service.saveJournalEntry({
      id: original.id,
      portfolioId: created.portfolio.id,
      rationale: original.rationale,
      outlook: '',
      timeframe: '',
      exitPlan: '',
      outcome: 'Closed and documented.',
      lessons: original.lessons,
      positionId,
    });

    const updated = await service.getPortfolioView(created.portfolio.id);
    expect(updated.projection.positions).toHaveLength(0);
    expect(updated.journal[0]?.outcome).toBe('Closed and documented.');
  });

  it('uses the persisted underlying volatility for trade execution quotes', async () => {
    const { service } = createService('underlying-volatility');
    const low = await service.createPortfolio({
      name: 'Low volatility',
      timeMode: 'sandbox',
    });
    const high = await service.createPortfolio({
      name: 'High volatility',
      timeMode: 'sandbox',
    });
    await service.setUnderlyingVolatility(low.portfolio.id, 'TECH', 0.25);
    await service.setUnderlyingVolatility(high.portfolio.id, 'TECH', 0.45);
    await service.buyOption({
      portfolioId: low.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    await service.buyOption({
      portfolioId: high.portfolio.id,
      contract: callContract,
      quantity: 1,
    });

    const lowView = await service.getPortfolioView(low.portfolio.id);
    const highView = await service.getPortfolioView(high.portfolio.id);
    const lowBuy = lowView.transactions.find(
      (transaction) => transaction.type === 'BUY_TO_OPEN',
    );
    const highBuy = highView.transactions.find(
      (transaction) => transaction.type === 'BUY_TO_OPEN',
    );
    if (!lowBuy || !highBuy) {
      throw new Error('The volatility trade fixture is incomplete.');
    }
    expect(
      highView.quotes.filter((quote) => quote.symbol === 'TECH').at(-1)
        ?.annualVolatility,
    ).toBe(0.45);
    expect(highBuy.premiumPerShareCents).toBeGreaterThan(lowBuy.premiumPerShareCents);
  });

  it('appends isolated manual stock observations and trades on the portfolio currency', async () => {
    const { service } = createService('manual-observation-history');
    const first = await service.createPortfolio({
      name: 'USD observations',
      timeMode: 'sandbox',
      currency: 'USD',
    });
    const second = await service.createPortfolio({
      name: 'Independent USD observations',
      timeMode: 'sandbox',
      currency: 'USD',
    });
    await service.addManualUnderlying({
      portfolioId: first.portfolio.id,
      symbol: 'AAPL',
      name: 'Apple Inc.',
      currency: 'USD',
      priceCents: 18_000,
      annualVolatility: 0.28,
      asOfDate: '2027-01-01',
    });
    await service.advanceSandbox(first.portfolio.id, 1);
    await service.recordManualObservation({
      portfolioId: first.portfolio.id,
      symbol: 'AAPL',
      name: 'Apple Inc.',
      currency: 'USD',
      priceCents: 18_500,
      annualVolatility: 0.3,
      asOfDate: '2027-01-02',
    });
    await service.addManualUnderlying({
      portfolioId: second.portfolio.id,
      symbol: 'AAPL',
      name: 'Apple Inc.',
      currency: 'USD',
      priceCents: 17_000,
      annualVolatility: 0.35,
      asOfDate: '2027-01-01',
    });

    await service.buyOption({
      portfolioId: first.portfolio.id,
      contract: {
        id: 'AAPL:CALL:18000:2027-02-01:100',
        underlyingSymbol: 'AAPL',
        optionType: 'CALL',
        strikeCents: 18_000,
        expirationDate: '2027-02-01',
        multiplier: 100,
        currency: 'USD',
      },
      quantity: 1,
    });

    const firstView = await service.getPortfolioView(first.portfolio.id);
    const secondView = await service.getPortfolioView(second.portfolio.id);
    const firstHistory = firstView.quotes.filter((quote) => quote.symbol === 'AAPL');
    const secondHistory = secondView.quotes.filter((quote) => quote.symbol === 'AAPL');
    expect(first.portfolio.currency).toBe('USD');
    expect(firstHistory.map((quote) => quote.priceCents)).toEqual([18_000, 18_500]);
    expect(firstHistory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          observedAt: '2027-01-01T00:00:00.000Z',
          currency: 'USD',
          provenance: 'user-observation',
        }),
      ]),
    );
    expect(firstView.projection.positions).toHaveLength(1);
    expect(
      firstView.transactions.find((transaction) => transaction.type === 'BUY_TO_OPEN')
        ?.executionPremiumSource,
    ).toBe('theoretical');
    expect(secondHistory).toHaveLength(1);
    expect(secondHistory[0]?.priceCents).toBe(17_000);
    expect(secondView.projection.positions).toHaveLength(0);
  });

  it('rejects manual stock currency mismatches without applying FX', async () => {
    const { service } = createService('manual-currency-mismatch');
    const created = await service.createPortfolio({
      name: 'EUR only',
      timeMode: 'sandbox',
      currency: 'EUR',
    });

    await expect(
      service.addManualUnderlying({
        portfolioId: created.portfolio.id,
        symbol: 'AAPL',
        name: 'Apple Inc.',
        currency: 'USD',
        priceCents: 18_000,
        annualVolatility: 0.3,
        asOfDate: '2027-01-01',
      }),
    ).rejects.toThrow(/does not match portfolio currency.*no FX conversion/i);
    const view = await service.getPortfolioView(created.portfolio.id);
    expect(view.underlyings.some((underlying) => underlying.symbol === 'AAPL')).toBe(
      false,
    );
  });

  it('keeps same-day manual appends current and rejects an earlier as-of date', async () => {
    const database = createOptionsLabDatabase('manual-same-day-observation');
    databases.push(database);
    const ids = ['same-day-portfolio', 'same-day-deposit', 'quote-z', 'quote-a'];
    let idIndex = 0;
    const service = new OptionsLabService(database, {
      clock: new FixedClock('2027-01-01'),
      now: () => '2027-01-01T12:00:00.000Z',
      idFactory: () => {
        const id = ids[idIndex];
        idIndex += 1;
        if (!id) {
          throw new Error('The same-day observation fixture ran out of IDs.');
        }
        return id;
      },
    });
    const created = await service.createPortfolio({
      name: 'Same-day observations',
      timeMode: 'sandbox',
      currency: 'USD',
    });
    const input = {
      portfolioId: created.portfolio.id,
      symbol: 'AAPL',
      name: 'Apple Inc.',
      currency: 'USD' as const,
      priceCents: 18_000,
      annualVolatility: 0.28,
      asOfDate: '2026-12-31',
    };
    await service.addManualUnderlying(input);
    await service.recordManualObservation({
      ...input,
      priceCents: 18_250,
      annualVolatility: 0.3,
    });

    const view = await service.getPortfolioView(created.portfolio.id);
    const history = view.quotes.filter((quote) => quote.symbol === 'AAPL');
    expect(history).toHaveLength(2);
    expect(history.at(-1)).toMatchObject({
      id: 'quote-a',
      priceCents: 18_250,
      date: '2026-12-31',
      timestamp: '2027-01-01T12:00:00.001Z',
    });

    await expect(
      service.recordManualObservation({
        ...input,
        asOfDate: '2026-12-30',
      }),
    ).rejects.toThrow(/cannot precede/i);
    expect(
      (await service.getPortfolioView(created.portfolio.id)).quotes.filter(
        (quote) => quote.symbol === 'AAPL',
      ),
    ).toHaveLength(2);
    const backup = await service.generateBackup();
    expect(() => parseAndValidateBackup(backupToJson(backup))).not.toThrow();
  });
});

describe('portable backups', () => {
  it('exports, previews, validates, and restores all stores', async () => {
    const source = createService('backup-source');
    const target = createService('backup-target');
    const original = await source.service.createPortfolio({
      name: 'Portable',
      timeMode: 'sandbox',
    });
    await source.service.buyOption({
      portfolioId: original.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    const sourceView = await source.service.getPortfolioView(original.portfolio.id);
    const backup = await source.service.generateBackup();
    const json = backupToJson(backup);
    const parsed = parseAndValidateBackup(json);

    expect(backupFilename(backup.exportedAt)).toMatch(/^optionslab-backup-.*\.json$/);
    expect(previewBackup(parsed).transactions).toBe(2);
    expect(parsed.data.positions).toHaveLength(1);

    await target.service.importBackup(parsed);
    const restored = await target.service.getPortfolioView(original.portfolio.id);
    expect(restored.projection.cashCents).toBe(sourceView.projection.cashCents);
    expect(restored.projection.positions).toHaveLength(1);
  });

  it('rejects invalid, future, and inconsistent imports without mutation', async () => {
    const { service, database } = createService('backup-rollback');
    await service.createPortfolio({
      name: 'Keep me',
      timeMode: 'sandbox',
    });
    const backup = await service.generateBackup();
    const future = {
      ...backup,
      schemaVersion: 99,
    };
    expect(() => parseAndValidateBackup(JSON.stringify(future))).toThrow(
      /not supported/,
    );

    const duplicate = structuredClone(backup);
    const firstTransaction = duplicate.data.transactions[0];
    if (!firstTransaction) {
      throw new Error('The duplicate-transaction fixture is incomplete.');
    }
    duplicate.data.transactions.push({ ...firstTransaction });
    await expect(service.importBackup(duplicate)).rejects.toThrow(/duplicate/i);
    expect(await database.portfolios.count()).toBe(1);

    const invalidCash = structuredClone(backup);
    const cashTransaction = invalidCash.data.transactions[0];
    if (!cashTransaction) {
      throw new Error('The invalid-cash fixture is incomplete.');
    }
    cashTransaction.cashMovementCents = -1;
    expect(() => parseAndValidateBackup(JSON.stringify(invalidCash))).toThrow(
      /malformed|financial|validation/i,
    );
    expect(await database.portfolios.count()).toBe(1);

    const invalidSetting = structuredClone(backup);
    invalidSetting.data.settings.push({
      key: 'pricingDefaults',
      value: {
        annualVolatility: -1,
        riskFreeRate: 0,
        dividendYield: 0,
        dayCountDays: 365,
      },
    });
    expect(() => parseAndValidateBackup(backupToJson(invalidSetting))).toThrow(
      /invalid value/i,
    );
  });

  it('rejects cross-portfolio references, future rows, and stale projections', async () => {
    const { service } = createService('backup-reference-validation');
    const first = await service.createPortfolio({
      name: 'Reference source',
      timeMode: 'sandbox',
    });
    const second = await service.createPortfolio({
      name: 'Reference target',
      timeMode: 'sandbox',
    });
    await service.buyOption({
      portfolioId: first.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    await service.advanceSandbox(first.portfolio.id, 1);
    await service.saveJournalEntry({
      portfolioId: second.portfolio.id,
      rationale: 'A local note.',
      outlook: '',
      timeframe: '',
      exitPlan: '',
      outcome: '',
      lessons: '',
    });
    const backup = await service.generateBackup();

    const crossPortfolio = structuredClone(backup);
    const buy = crossPortfolio.data.transactions.find(
      (transaction) => transaction.type === 'BUY_TO_OPEN',
    );
    const targetJournal = crossPortfolio.data.journal.find(
      (entry) => entry.portfolioId === second.portfolio.id,
    );
    if (!buy || !targetJournal) {
      throw new Error('The cross-portfolio backup fixture is incomplete.');
    }
    targetJournal.transactionId = buy.id;
    expect(() => parseAndValidateBackup(backupToJson(crossPortfolio))).toThrow(
      /another portfolio/i,
    );

    const futureQuote = structuredClone(backup);
    const quote = futureQuote.data.marketQuotes[0];
    if (!quote) {
      throw new Error('The future-quote backup fixture is incomplete.');
    }
    quote.date = '2027-01-03';
    expect(() => parseAndValidateBackup(backupToJson(futureQuote))).toThrow(
      /simulation range/i,
    );

    const stalePosition = structuredClone(backup);
    const position = stalePosition.data.positions[0];
    if (!position) {
      throw new Error('The stale-position backup fixture is incomplete.');
    }
    position.openQuantity = 2;
    expect(() => parseAndValidateBackup(backupToJson(stalePosition))).toThrow(
      /does not match the ledger/i,
    );

    const mismatchedMultiplier = structuredClone(backup);
    const mismatchedBuy = mismatchedMultiplier.data.transactions.find(
      (transaction) => transaction.type === 'BUY_TO_OPEN',
    );
    if (!mismatchedBuy) {
      throw new Error('The multiplier backup fixture is incomplete.');
    }
    mismatchedBuy.contract.multiplier = 50;
    mismatchedBuy.multiplier = 50;
    mismatchedBuy.cashMovementCents =
      -mismatchedBuy.premiumPerShareCents * 50 * mismatchedBuy.quantity;
    expect(() => parseAndValidateBackup(backupToJson(mismatchedMultiplier))).toThrow(
      /multiplier/i,
    );

    const mismatchedVolatility = structuredClone(backup);
    const volatileUnderlying = mismatchedVolatility.data.underlyings.find(
      (underlying) =>
        underlying.portfolioId === first.portfolio.id && underlying.symbol === 'TECH',
    );
    if (!volatileUnderlying) {
      throw new Error('The volatility backup fixture is incomplete.');
    }
    volatileUnderlying.annualVolatility = 0.45;
    expect(() => parseAndValidateBackup(backupToJson(mismatchedVolatility))).toThrow(
      /volatility does not match/i,
    );

    const invalidSnapshot = structuredClone(backup);
    const snapshot = invalidSnapshot.data.dailySnapshots[0];
    if (!snapshot) {
      throw new Error('The invalid-snapshot backup fixture is incomplete.');
    }
    snapshot.accountValueCents += 1;
    expect(() => parseAndValidateBackup(backupToJson(invalidSnapshot))).toThrow(
      /financial totals/i,
    );
  });

  it('migrates a supported schema-zero backup and rebuilds positions', async () => {
    const { service } = createService('backup-migration');
    const created = await service.createPortfolio({
      name: 'Legacy',
      timeMode: 'sandbox',
    });
    await service.buyOption({
      portfolioId: created.portfolio.id,
      contract: callContract,
      quantity: 1,
    });
    const backup = await service.generateBackup();
    const legacy = structuredClone(backup) as unknown as Record<string, unknown>;
    legacy.schemaVersion = 0;
    legacy.data = {
      ...(backup.data as unknown as Record<string, unknown>),
      positions: undefined,
      settings: {},
    };

    const migrated = parseAndValidateBackup(JSON.stringify(legacy));
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.data.positions).toHaveLength(0);
    await service.importBackup(migrated);
    expect(
      (await service.getPortfolioView(created.portfolio.id)).projection.positions,
    ).toHaveLength(1);
  });

  it('migrates a schema-one backup with EUR fictional data defaults', async () => {
    const { service } = createService('backup-v1-manual-defaults');
    await service.createPortfolio({
      name: 'Schema one',
      timeMode: 'sandbox',
    });
    const backup = await service.generateBackup();
    const legacy = structuredClone(backup) as unknown as Record<string, unknown>;
    legacy.schemaVersion = 1;
    const data = legacy.data;
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      throw new Error('The schema-one fixture is incomplete.');
    }
    const record = data as Record<string, unknown>;
    const stripRows = (key: string, fields: string[]) => {
      const rows = record[key];
      if (Array.isArray(rows)) {
        record[key] = rows.map((row: unknown) => {
          if (typeof row !== 'object' || row === null || Array.isArray(row)) {
            return row;
          }
          const mutable = { ...(row as Record<string, unknown>) };
          for (const field of fields) {
            delete mutable[field];
          }
          return mutable;
        });
      }
    };
    stripRows('underlyings', ['source', 'currency']);
    stripRows('marketQuotes', ['provenance', 'currency', 'observedAt']);

    const migrated = parseAndValidateBackup(JSON.stringify(legacy));
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.data.underlyings[0]).toMatchObject({
      source: 'simulated',
      currency: 'EUR',
    });
    expect(migrated.data.marketQuotes[0]).toMatchObject({
      provenance: 'local-simulation',
      currency: 'EUR',
    });
  });

  it('restores manual observation history and provenance atomically', async () => {
    const source = createService('manual-backup-source');
    const target = createService('manual-backup-target');
    const created = await source.service.createPortfolio({
      name: 'Manual backup',
      timeMode: 'sandbox',
      currency: 'USD',
    });
    await source.service.addManualUnderlying({
      portfolioId: created.portfolio.id,
      symbol: 'MSFT',
      name: 'Microsoft',
      currency: 'USD',
      priceCents: 42_000,
      annualVolatility: 0.27,
      asOfDate: '2027-01-01',
    });
    await source.service.advanceSandbox(created.portfolio.id, 1);
    await source.service.recordManualObservation({
      portfolioId: created.portfolio.id,
      symbol: 'MSFT',
      name: 'Microsoft Corporation',
      currency: 'USD',
      priceCents: 42_500,
      annualVolatility: 0.29,
      asOfDate: '2027-01-02',
    });

    const parsed = parseAndValidateBackup(
      backupToJson(await source.service.generateBackup()),
    );
    await target.service.importBackup(parsed);
    const restored = await target.service.getPortfolioView(created.portfolio.id);
    const observations = restored.quotes.filter(
      (quote) => quote.provenance === 'user-observation',
    );
    expect(restored.portfolio.currency).toBe('USD');
    expect(observations).toHaveLength(2);
    expect(observations.at(-1)).toMatchObject({
      symbol: 'MSFT',
      priceCents: 42_500,
      date: '2027-01-02',
      currency: 'USD',
    });
    expect(
      restored.underlyings.find((underlying) => underlying.symbol === 'MSFT'),
    ).toMatchObject({
      source: 'manual',
      name: 'Microsoft Corporation',
      currency: 'USD',
    });
  });
});

describe('database migration', () => {
  it('creates portfolio-local RNG state when upgrading schema version 1', async () => {
    const name = 'optionslab-v1-migration';
    const legacy = new Dexie(name);
    legacy.version(1).stores({
      portfolios: 'id,status,timeMode,updatedAt',
      transactions: 'id,portfolioId,timestamp,&[portfolioId+sequence]',
      positions: 'id,portfolioId',
      underlyings: 'id,portfolioId,symbol',
      marketQuotes: 'id,portfolioId,symbol,date,[portfolioId+symbol+date]',
      dailySnapshots: 'id,portfolioId,date,[portfolioId+date]',
      journal: 'id,portfolioId,date,transactionId,positionId',
      settings: 'key',
      metadata: 'key',
    });
    await legacy.open();
    const created = createExperiment({
      id: 'legacy-portfolio',
      depositTransactionId: 'legacy-deposit',
      name: 'Legacy portfolio',
      startDate: '2027-01-01',
      timestamp: '2027-01-01T00:00:00.000Z',
    });
    await legacy.table('portfolios').put(created.portfolio);
    await legacy.table('transactions').put(created.deposit);
    legacy.close();

    const upgraded = createOptionsLabDatabase(name);
    databases.push(upgraded);
    await upgraded.open();
    const state = await upgraded.simulationState.get(created.portfolio.id);

    expect(upgraded.verno).toBe(DATABASE_VERSION);
    expect(state?.portfolioId).toBe(created.portfolio.id);
    expect(state?.lastProcessedDate).toBe(created.portfolio.simulationDate);
  });

  it('adds source, currency, and provenance when upgrading schema version 2', async () => {
    const name = 'optionslab-v2-manual-migration';
    const legacy = new Dexie(name);
    legacy.version(2).stores({
      portfolios: 'id,status,timeMode,updatedAt',
      transactions: 'id,portfolioId,timestamp,&[portfolioId+sequence],contract.id',
      positions: 'id,portfolioId,contract.underlyingSymbol,contract.expirationDate',
      underlyings: 'id,portfolioId,symbol,&[portfolioId+symbol]',
      marketQuotes: 'id,portfolioId,symbol,date,&[portfolioId+symbol+date]',
      dailySnapshots: 'id,portfolioId,date,&[portfolioId+date]',
      journal: 'id,portfolioId,date,transactionId,positionId',
      settings: 'key',
      metadata: 'key',
      simulationState: 'portfolioId',
    });
    await legacy.open();
    const created = createExperiment({
      id: 'legacy-v2-portfolio',
      depositTransactionId: 'legacy-v2-deposit',
      name: 'Legacy v2 portfolio',
      startDate: '2027-01-01',
      timestamp: '2027-01-01T00:00:00.000Z',
    });
    await legacy.table('portfolios').put(created.portfolio);
    await legacy.table('transactions').put(created.deposit);
    await legacy.table('simulationState').put(created.simulationState);
    const legacyUnderlying = {
      ...created.underlyings[0],
    } as unknown as Record<string, unknown>;
    delete legacyUnderlying.source;
    delete legacyUnderlying.currency;
    await legacy.table('underlyings').put(legacyUnderlying);
    const legacyQuote = {
      ...created.initialQuotes[0],
    } as unknown as Record<string, unknown>;
    delete legacyQuote.currency;
    delete legacyQuote.provenance;
    await legacy.table('marketQuotes').put(legacyQuote);
    legacy.close();

    const upgraded = createOptionsLabDatabase(name);
    databases.push(upgraded);
    await upgraded.open();
    const migratedUnderlying = await upgraded.underlyings
      .where('portfolioId')
      .equals(created.portfolio.id)
      .first();
    const migratedQuote = await upgraded.marketQuotes
      .where('portfolioId')
      .equals(created.portfolio.id)
      .first();

    expect(upgraded.verno).toBe(DATABASE_VERSION);
    expect(migratedUnderlying).toMatchObject({
      source: 'simulated',
      currency: 'EUR',
    });
    expect(migratedQuote).toMatchObject({
      provenance: 'local-simulation',
      currency: 'EUR',
    });
  });
});
