import { z } from 'zod';

import {
  APPLICATION_VERSION,
  BACKUP_APPLICATION_ID,
  BACKUP_SCHEMA_VERSION,
  MAX_CONTRACT_MULTIPLIER,
  MAX_OPTION_QUANTITY,
  MAX_SAFE_MINOR_UNITS,
  SUPPORTED_CURRENCIES,
} from '../../domain/constants';
import { parseIsoDate } from '../../domain/dates';

const identifier = z.string().trim().min(1).max(200);
const safeMinorUnits = z.number().int().min(0).max(MAX_SAFE_MINOR_UNITS);
const signedMinorUnits = z
  .number()
  .int()
  .min(-MAX_SAFE_MINOR_UNITS)
  .max(MAX_SAFE_MINOR_UNITS);
const isoDate = z.string().refine(
  (value) => {
    try {
      parseIsoDate(value);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Expected a valid ISO YYYY-MM-DD date.' },
);
const utcTimestamp = z.string().refine(
  (value) => {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
  },
  { message: 'Expected an ISO-8601 UTC timestamp.' },
);
const currencySchema = z.enum(SUPPORTED_CURRENCIES);

export const pricingAssumptionsSchema = z
  .object({
    annualVolatility: z.number().finite().min(0).max(5),
    riskFreeRate: z.number().finite().min(-1).max(1),
    dividendYield: z.number().finite().min(-1).max(1),
    dayCountDays: z.literal(365),
  })
  .strict();

export const portfolioSchema = z
  .object({
    id: identifier,
    name: z.string().trim().min(1).max(120),
    status: z.enum(['active', 'paused', 'completed', 'archived']),
    timeMode: z.enum(['calendar', 'sandbox']),
    currency: currencySchema,
    startingCapitalCents: safeMinorUnits,
    contractMultiplier: z.number().int().min(1).max(MAX_CONTRACT_MULTIPLIER),
    startDate: isoDate,
    endDate: isoDate,
    simulationDate: isoDate,
    benchmarkSymbol: identifier,
    pricingAssumptions: pricingAssumptionsSchema,
    createdAt: utcTimestamp,
    updatedAt: utcTimestamp,
    completedAt: utcTimestamp.optional(),
    archivedAt: utcTimestamp.optional(),
  })
  .strict();

export const optionContractSchema = z
  .object({
    id: identifier,
    underlyingSymbol: identifier,
    optionType: z.enum(['CALL', 'PUT']),
    strikeCents: safeMinorUnits,
    expirationDate: isoDate,
    multiplier: z.number().int().min(1).max(MAX_CONTRACT_MULTIPLIER),
    currency: currencySchema,
  })
  .strict();

const transactionBase = {
  id: identifier,
  portfolioId: identifier,
  sequence: z.number().int().min(1),
  timestamp: utcTimestamp,
  effectiveDate: isoDate,
  cashMovementCents: signedMinorUnits,
  currency: currencySchema,
  notes: z.string().max(2_000).optional(),
};

const optionTransactionBase = {
  ...transactionBase,
  contract: optionContractSchema,
  quantity: z.number().int().min(1).max(MAX_OPTION_QUANTITY),
  premiumPerShareCents: safeMinorUnits,
  multiplier: z.number().int().min(1).max(MAX_CONTRACT_MULTIPLIER),
  executionPremiumSource: z.enum(['simulated', 'manual', 'theoretical', 'settlement']),
  theoreticalPremiumPerShareCents: safeMinorUnits.optional(),
};

export const ledgerTransactionSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...transactionBase,
      type: z.literal('INITIAL_DEPOSIT'),
      quantity: z.literal(0),
      multiplier: z.literal(1),
    })
    .strict(),
  z
    .object({
      ...optionTransactionBase,
      type: z.literal('BUY_TO_OPEN'),
    })
    .strict(),
  z
    .object({
      ...optionTransactionBase,
      type: z.literal('SELL_TO_CLOSE'),
      settlementKey: identifier,
    })
    .strict(),
  z
    .object({
      ...optionTransactionBase,
      type: z.literal('EXERCISE'),
      settlementKey: identifier,
    })
    .strict(),
  z
    .object({
      ...optionTransactionBase,
      type: z.literal('EXPIRATION_SETTLEMENT'),
      settlementKey: identifier,
    })
    .strict(),
]);

export const openLotSchema = z
  .object({
    transactionId: identifier,
    openedAt: isoDate,
    quantity: z.number().int().min(1),
    premiumPerShareCents: safeMinorUnits,
    costBasisPerShareCents: safeMinorUnits,
    purchaseSequence: z.number().int().min(1),
  })
  .strict();

export const positionProjectionSchema = z
  .object({
    id: identifier,
    portfolioId: identifier,
    contract: optionContractSchema,
    openQuantity: z.number().int().min(1),
    costBasisCents: safeMinorUnits,
    lots: z.array(openLotSchema),
    createdAt: utcTimestamp,
    updatedAt: utcTimestamp,
  })
  .strict();

export const underlyingSchema = z
  .object({
    id: identifier,
    portfolioId: identifier,
    symbol: identifier,
    name: z.string().trim().min(1).max(120),
    source: z.enum(['simulated', 'manual']),
    currency: currencySchema,
    startingPriceCents: safeMinorUnits.min(1),
    annualVolatility: z.number().finite().min(0).max(5),
    isBenchmark: z.boolean(),
    createdAt: utcTimestamp,
  })
  .strict();

export const marketQuoteSchema = z
  .object({
    id: identifier,
    portfolioId: identifier,
    symbol: identifier,
    date: isoDate,
    timestamp: utcTimestamp,
    observedAt: utcTimestamp.optional(),
    priceCents: safeMinorUnits.min(1),
    annualVolatility: z.number().finite().min(0).max(5),
    currency: currencySchema,
    source: z.enum(['simulated', 'manual', 'theoretical']),
    provenance: z.enum(['local-simulation', 'manual-scenario', 'user-observation']),
  })
  .strict()
  .superRefine((quote, context) => {
    if (quote.provenance === 'user-observation') {
      if (quote.source !== 'manual' || quote.observedAt === undefined) {
        context.addIssue({
          code: 'custom',
          message:
            'User-entered observations require manual source and an observed timestamp.',
          path: ['provenance'],
        });
      } else if (quote.observedAt.slice(0, 10) !== quote.date) {
        context.addIssue({
          code: 'custom',
          message: 'Observed timestamp date must match the quote date.',
          path: ['observedAt'],
        });
      }
    }
    if (quote.provenance === 'manual-scenario' && quote.source !== 'manual') {
      context.addIssue({
        code: 'custom',
        message: 'Manual scenario provenance requires a manual quote source.',
        path: ['source'],
      });
    }
    if (quote.provenance === 'local-simulation' && quote.source === 'manual') {
      context.addIssue({
        code: 'custom',
        message: 'A local simulation quote cannot have a manual source.',
        path: ['source'],
      });
    }
  });

export const dailySnapshotSchema = z
  .object({
    id: identifier,
    portfolioId: identifier,
    date: isoDate,
    cashCents: signedMinorUnits,
    optionsMarketValueCents: safeMinorUnits,
    accountValueCents: safeMinorUnits,
    realizedPnlCents: signedMinorUnits,
    unrealizedPnlCents: signedMinorUnits,
    benchmarkValueCents: safeMinorUnits,
    createdAt: utcTimestamp,
  })
  .strict();

export const journalEntrySchema = z
  .object({
    id: identifier,
    portfolioId: identifier,
    date: isoDate,
    createdAt: utcTimestamp,
    updatedAt: utcTimestamp,
    rationale: z.string().max(10_000),
    outlook: z.string().max(10_000),
    timeframe: z.string().max(2_000),
    exitPlan: z.string().max(10_000),
    outcome: z.string().max(10_000),
    lessons: z.string().max(10_000),
    transactionId: identifier.optional(),
    positionId: identifier.optional(),
  })
  .strict();

export const settingSchema = z
  .object({
    key: identifier,
    value: z.unknown(),
  })
  .strict()
  .superRefine((setting, context) => {
    const invalidSetting = () => {
      context.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Invalid value for the ${setting.key} setting.`,
      });
    };
    switch (setting.key) {
      case 'selectedPortfolioId':
        if (setting.value !== null && typeof setting.value !== 'string') {
          invalidSetting();
        }
        break;
      case 'theme':
        if (
          setting.value !== 'system' &&
          setting.value !== 'light' &&
          setting.value !== 'dark'
        ) {
          invalidSetting();
        }
        break;
      case 'displayMode':
        if (setting.value !== 'beginner' && setting.value !== 'advanced') {
          invalidSetting();
        }
        break;
      case 'pricingDefaults':
        if (!pricingAssumptionsSchema.safeParse(setting.value).success) {
          invalidSetting();
        }
        break;
      case 'weeklyBackupReminder':
        if (typeof setting.value !== 'boolean') {
          invalidSetting();
        }
        break;
    }
  });

export const metadataSchema = z
  .object({
    key: identifier,
    value: z.string().max(10_000),
  })
  .strict();

export const simulationStateSchema = z
  .object({
    portfolioId: identifier,
    rngState: z.number().int().min(0).max(0xffffffff),
    lastProcessedDate: isoDate,
    updatedAt: utcTimestamp,
  })
  .strict();

export const backupDataSchema = z
  .object({
    portfolios: z.array(portfolioSchema),
    transactions: z.array(ledgerTransactionSchema),
    positions: z.array(positionProjectionSchema),
    underlyings: z.array(underlyingSchema),
    marketQuotes: z.array(marketQuoteSchema),
    dailySnapshots: z.array(dailySnapshotSchema),
    journal: z.array(journalEntrySchema),
    settings: z.array(settingSchema),
    metadata: z.array(metadataSchema),
    simulationState: z.array(simulationStateSchema),
  })
  .strict();

export const backupSchema = z
  .object({
    application: z.literal(BACKUP_APPLICATION_ID),
    schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
    applicationVersion: z.string().min(1).max(50),
    exportedAt: utcTimestamp,
    data: backupDataSchema,
  })
  .strict();

export type ValidatedBackup = z.infer<typeof backupSchema>;
export const CURRENT_BACKUP_VERSION = BACKUP_SCHEMA_VERSION;
export const CURRENT_APPLICATION_VERSION = APPLICATION_VERSION;
