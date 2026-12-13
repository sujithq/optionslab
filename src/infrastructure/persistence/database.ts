import Dexie, { type Table } from 'dexie';

import { APPLICATION_VERSION } from '../../domain/constants';
import { seedFromString } from '../../domain/market/random';
import type {
  AppSetting,
  DailySnapshot,
  JournalEntry,
  LedgerTransaction,
  MarketQuote,
  Metadata,
  Portfolio,
  PositionProjection,
  SimulationState,
  Underlying,
} from '../../domain/models';

export const DATABASE_NAME = 'optionslab';
export const DATABASE_VERSION = 2;

export class OptionsLabDatabase extends Dexie {
  portfolios!: Table<Portfolio, string>;
  transactions!: Table<LedgerTransaction, string>;
  positions!: Table<PositionProjection, string>;
  underlyings!: Table<Underlying, string>;
  marketQuotes!: Table<MarketQuote, string>;
  dailySnapshots!: Table<DailySnapshot, string>;
  journal!: Table<JournalEntry, string>;
  settings!: Table<AppSetting, string>;
  metadata!: Table<Metadata, string>;
  simulationState!: Table<SimulationState, string>;

  constructor(name = DATABASE_NAME) {
    super(name);

    this.version(1).stores({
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

    this.version(2)
      .stores({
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
      })
      .upgrade(async (transaction) => {
        const portfolios = (await transaction
          .table('portfolios')
          .toArray()) as Portfolio[];
        const simulationRows: SimulationState[] = portfolios.map((portfolio) => ({
          portfolioId: portfolio.id,
          rngState: seedFromString(`${portfolio.id}:optionslab`),
          lastProcessedDate: portfolio.simulationDate,
          updatedAt: portfolio.updatedAt,
        }));
        await transaction.table('simulationState').bulkPut(simulationRows);
        await transaction.table('metadata').bulkPut([
          {
            key: 'databaseVersion',
            value: String(DATABASE_VERSION),
          },
          {
            key: 'applicationVersion',
            value: APPLICATION_VERSION,
          },
        ]);
      });
  }
}

export function createOptionsLabDatabase(name = DATABASE_NAME): OptionsLabDatabase {
  return new OptionsLabDatabase(name);
}

export const optionsLabDatabase = createOptionsLabDatabase();

export async function initializeDatabase(
  database: OptionsLabDatabase = optionsLabDatabase,
): Promise<void> {
  await database.open();
  await database.transaction('rw', database.metadata, async () => {
    await database.metadata.bulkPut([
      {
        key: 'databaseVersion',
        value: String(DATABASE_VERSION),
      },
      {
        key: 'applicationVersion',
        value: APPLICATION_VERSION,
      },
    ]);
  });
}
