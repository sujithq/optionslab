export type Currency = 'EUR' | 'USD';
export type OptionType = 'CALL' | 'PUT';
export type PortfolioStatus = 'active' | 'paused' | 'completed' | 'archived';
export type TimeMode = 'calendar' | 'sandbox';
export type QuoteSource = 'simulated' | 'manual' | 'theoretical';
export type UnderlyingSource = 'simulated' | 'manual';
export type QuoteProvenance =
  'local-simulation' | 'manual-scenario' | 'user-observation';
export type PremiumSource = QuoteSource | 'settlement';
export type DisplayMode = 'beginner' | 'advanced';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface PricingAssumptions {
  annualVolatility: number;
  riskFreeRate: number;
  dividendYield: number;
  dayCountDays: 365;
}

export interface Portfolio {
  id: string;
  name: string;
  status: PortfolioStatus;
  timeMode: TimeMode;
  currency: Currency;
  startingCapitalCents: number;
  contractMultiplier: number;
  startDate: string;
  endDate: string;
  simulationDate: string;
  benchmarkSymbol: string;
  pricingAssumptions: PricingAssumptions;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | undefined;
  archivedAt?: string | undefined;
}

export interface OptionContract {
  id: string;
  underlyingSymbol: string;
  optionType: OptionType;
  strikeCents: number;
  expirationDate: string;
  multiplier: number;
  currency: Currency;
}

export type TransactionType =
  | 'INITIAL_DEPOSIT'
  | 'BUY_TO_OPEN'
  | 'SELL_TO_CLOSE'
  | 'EXERCISE'
  | 'EXPIRATION_SETTLEMENT';

interface BaseTransaction {
  id: string;
  portfolioId: string;
  type: TransactionType;
  sequence: number;
  timestamp: string;
  effectiveDate: string;
  cashMovementCents: number;
  currency: Currency;
  notes?: string | undefined;
}

export interface InitialDepositTransaction extends BaseTransaction {
  type: 'INITIAL_DEPOSIT';
  quantity: 0;
  multiplier: 1;
}

interface OptionTransaction extends BaseTransaction {
  contract: OptionContract;
  quantity: number;
  premiumPerShareCents: number;
  multiplier: number;
  executionPremiumSource: PremiumSource;
  theoreticalPremiumPerShareCents?: number | undefined;
}

export interface BuyToOpenTransaction extends OptionTransaction {
  type: 'BUY_TO_OPEN';
}

export interface SellToCloseTransaction extends OptionTransaction {
  type: 'SELL_TO_CLOSE';
  settlementKey: string;
}

export interface ExerciseTransaction extends OptionTransaction {
  type: 'EXERCISE';
  settlementKey: string;
}

export interface ExpirationTransaction extends OptionTransaction {
  type: 'EXPIRATION_SETTLEMENT';
  settlementKey: string;
}

export type LedgerTransaction =
  | InitialDepositTransaction
  | BuyToOpenTransaction
  | SellToCloseTransaction
  | ExerciseTransaction
  | ExpirationTransaction;

export interface OpenLot {
  transactionId: string;
  openedAt: string;
  quantity: number;
  premiumPerShareCents: number;
  costBasisPerShareCents: number;
  purchaseSequence: number;
}

export interface PositionProjection {
  id: string;
  portfolioId: string;
  contract: OptionContract;
  openQuantity: number;
  costBasisCents: number;
  lots: OpenLot[];
  createdAt: string;
  updatedAt: string;
}

export interface RealizedTrade {
  transactionId: string;
  portfolioId: string;
  contract: OptionContract;
  transactionType: 'SELL_TO_CLOSE' | 'EXERCISE' | 'EXPIRATION_SETTLEMENT';
  quantity: number;
  openedAt: string;
  closedAt: string;
  costBasisCents: number;
  proceedsCents: number;
  realizedPnlCents: number;
  settlementKey: string;
}

export interface PortfolioProjection {
  portfolioId: string;
  cashCents: number;
  depositsCents: number;
  paidPremiumCents: number;
  recoveredPremiumCents: number;
  realizedPnlCents: number;
  positions: PositionProjection[];
  closedTrades: RealizedTrade[];
  lastSequence: number;
}

export interface Underlying {
  id: string;
  portfolioId: string;
  symbol: string;
  name: string;
  source: UnderlyingSource;
  currency: Currency;
  startingPriceCents: number;
  annualVolatility: number;
  isBenchmark: boolean;
  createdAt: string;
}

export interface MarketQuote {
  id: string;
  portfolioId: string;
  symbol: string;
  date: string;
  timestamp: string;
  observedAt?: string | undefined;
  priceCents: number;
  annualVolatility: number;
  currency: Currency;
  source: QuoteSource;
  provenance: QuoteProvenance;
}

export interface OptionQuote {
  id: string;
  portfolioId: string;
  contract: OptionContract;
  date: string;
  timestamp: string;
  premiumPerShareCents: number;
  source: QuoteSource;
}

export interface SimulationState {
  portfolioId: string;
  rngState: number;
  lastProcessedDate: string;
  updatedAt: string;
}

export interface DailySnapshot {
  id: string;
  portfolioId: string;
  date: string;
  cashCents: number;
  optionsMarketValueCents: number;
  accountValueCents: number;
  realizedPnlCents: number;
  unrealizedPnlCents: number;
  benchmarkValueCents: number;
  createdAt: string;
}

export interface JournalEntry {
  id: string;
  portfolioId: string;
  date: string;
  createdAt: string;
  updatedAt: string;
  rationale: string;
  outlook: string;
  timeframe: string;
  exitPlan: string;
  outcome: string;
  lessons: string;
  transactionId?: string | undefined;
  positionId?: string | undefined;
}

export interface AppSetting {
  key: string;
  value: unknown;
}

export interface Metadata {
  key: string;
  value: string;
}

export interface PortfolioDefaults {
  startingCapitalCents: number;
  durationMonths: number;
  contractMultiplier: number;
  benchmarkSymbol: string;
  currency: Currency;
  timeMode: TimeMode;
}

export interface ClosedPortfolioReport {
  portfolio: Portfolio;
  startingValueCents: number;
  endingValueCents: number;
  returnPercent: number;
  benchmarkReturnPercent: number;
  realizedPnlCents: number;
  unrealizedPnlCents: number;
  maximumDrawdownPercent: number;
  profitableTrades: number;
  losingTrades: number;
  expiredWorthlessTrades: number;
  snapshots: DailySnapshot[];
}
