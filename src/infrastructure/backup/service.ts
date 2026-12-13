import {
  APPLICATION_VERSION,
  BACKUP_APPLICATION_ID,
  BACKUP_SCHEMA_VERSION,
} from '../../domain/constants';
import type { LedgerTransaction, PositionProjection } from '../../domain/models';
import { replayPortfolioTransactions } from '../../domain/portfolio/replay';
import type { ValidatedBackup } from './schemas';
import { validateBackupConsistency } from './validation';
import type { OptionsLabDatabase } from '../persistence/database';
import { DATABASE_VERSION } from '../persistence/database';

const BACKUP_TABLES = [
  'portfolios',
  'transactions',
  'positions',
  'underlyings',
  'marketQuotes',
  'dailySnapshots',
  'journal',
  'settings',
  'metadata',
  'simulationState',
] as const;

export interface BackupPreview {
  exportedAt: string;
  applicationVersion: string;
  schemaVersion: number;
  portfolios: number;
  transactions: number;
  underlyings: number;
  marketQuotes: number;
  journalEntries: number;
  firstDate: string | null;
  lastDate: string | null;
}

function sorted<T extends { date?: string; timestamp?: string; sequence?: number }>(
  rows: T[],
): T[] {
  return rows.slice().sort((left, right) => {
    const leftKey = left.date ?? left.timestamp ?? String(left.sequence ?? 0);
    const rightKey = right.date ?? right.timestamp ?? String(right.sequence ?? 0);
    return (
      leftKey.localeCompare(rightKey) ||
      (left.timestamp ?? '').localeCompare(right.timestamp ?? '')
    );
  });
}

export async function exportBackup(
  database: OptionsLabDatabase,
  exportedAt: string,
): Promise<ValidatedBackup> {
  const data = await database.transaction(
    'r',
    [
      database.portfolios,
      database.transactions,
      database.positions,
      database.underlyings,
      database.marketQuotes,
      database.dailySnapshots,
      database.journal,
      database.settings,
      database.metadata,
      database.simulationState,
    ],
    async () => ({
      portfolios: await database.portfolios.toArray(),
      transactions: sorted(await database.transactions.toArray()),
      positions: await database.positions.toArray(),
      underlyings: await database.underlyings.toArray(),
      marketQuotes: sorted(await database.marketQuotes.toArray()),
      dailySnapshots: sorted(await database.dailySnapshots.toArray()),
      journal: sorted(await database.journal.toArray()),
      settings: await database.settings.toArray(),
      metadata: await database.metadata.toArray(),
      simulationState: await database.simulationState.toArray(),
    }),
  );

  return {
    application: BACKUP_APPLICATION_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    applicationVersion: APPLICATION_VERSION,
    exportedAt,
    data,
  };
}

export function backupToJson(backup: ValidatedBackup): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

export function backupFilename(timestamp: string): string {
  const normalized = timestamp.replace(/:/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `optionslab-backup-${normalized}.json`;
}

export function previewBackup(backup: ValidatedBackup): BackupPreview {
  const dates = backup.data.portfolios.flatMap((portfolio) => [
    portfolio.startDate,
    portfolio.simulationDate,
    portfolio.endDate,
  ]);
  const sortedDates = dates.sort();
  return {
    exportedAt: backup.exportedAt,
    applicationVersion: backup.applicationVersion,
    schemaVersion: backup.schemaVersion,
    portfolios: backup.data.portfolios.length,
    transactions: backup.data.transactions.length,
    underlyings: backup.data.underlyings.length,
    marketQuotes: backup.data.marketQuotes.length,
    journalEntries: backup.data.journal.length,
    firstDate: sortedDates[0] ?? null,
    lastDate: sortedDates.at(-1) ?? null,
  };
}

function rebuiltPositions(backup: ValidatedBackup): PositionProjection[] {
  const transactions = backup.data.transactions as LedgerTransaction[];
  return backup.data.portfolios.flatMap(
    (portfolio) =>
      replayPortfolioTransactions(
        portfolio.id,
        transactions.filter((transaction) => transaction.portfolioId === portfolio.id),
      ).positions,
  );
}

export async function replaceDatabaseFromBackup(
  database: OptionsLabDatabase,
  backup: ValidatedBackup,
  importedAt: string,
): Promise<void> {
  validateBackupConsistency(backup);
  await database.transaction(
    'rw',
    [
      database.portfolios,
      database.transactions,
      database.positions,
      database.underlyings,
      database.marketQuotes,
      database.dailySnapshots,
      database.journal,
      database.settings,
      database.metadata,
      database.simulationState,
    ],
    async () => {
      for (const table of BACKUP_TABLES) {
        await database[table].clear();
      }

      if (backup.data.portfolios.length) {
        await database.portfolios.bulkAdd(backup.data.portfolios);
      }
      if (backup.data.transactions.length) {
        await database.transactions.bulkAdd(backup.data.transactions);
      }
      const positions = rebuiltPositions(backup);
      if (positions.length) {
        await database.positions.bulkAdd(positions);
      }
      if (backup.data.underlyings.length) {
        await database.underlyings.bulkAdd(backup.data.underlyings);
      }
      if (backup.data.marketQuotes.length) {
        await database.marketQuotes.bulkAdd(backup.data.marketQuotes);
      }
      if (backup.data.dailySnapshots.length) {
        await database.dailySnapshots.bulkAdd(backup.data.dailySnapshots);
      }
      if (backup.data.journal.length) {
        await database.journal.bulkAdd(backup.data.journal);
      }
      if (backup.data.settings.length) {
        await database.settings.bulkAdd(backup.data.settings);
      }
      const metadata = backup.data.metadata.filter(
        (entry) =>
          entry.key !== 'lastImportAt' &&
          entry.key !== 'dataChangedAt' &&
          entry.key !== 'databaseVersion' &&
          entry.key !== 'applicationVersion',
      );
      await database.metadata.bulkAdd([
        ...metadata,
        { key: 'lastImportAt', value: importedAt },
        { key: 'dataChangedAt', value: importedAt },
        { key: 'databaseVersion', value: String(DATABASE_VERSION) },
        { key: 'applicationVersion', value: APPLICATION_VERSION },
      ]);
      if (backup.data.simulationState.length) {
        await database.simulationState.bulkAdd(backup.data.simulationState);
      }
    },
  );
}
