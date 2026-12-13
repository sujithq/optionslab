import type {
  DailySnapshot,
  JournalEntry,
  LedgerTransaction,
  MarketQuote,
  OptionContract,
  Portfolio,
  PortfolioProjection,
  SimulationState,
  Underlying,
  PricingAssumptions,
} from '../../domain/models';

export interface PortfolioView {
  portfolio: Portfolio;
  projection: PortfolioProjection;
  transactions: LedgerTransaction[];
  underlyings: Underlying[];
  quotes: MarketQuote[];
  snapshots: DailySnapshot[];
  journal: JournalEntry[];
  simulationState: SimulationState;
}

export interface TradeInput {
  portfolioId: string;
  contract: OptionContract;
  quantity: number;
  manualPremiumPerShareCents?: number | undefined;
  notes?: string | undefined;
}

export interface MarketQuoteInput {
  portfolioId: string;
  symbol: string;
  priceCents: number;
}

export interface CreateExperimentSettings {
  name: string;
  timeMode?: 'calendar' | 'sandbox' | undefined;
  startingCapitalCents?: number | undefined;
  durationMonths?: number | undefined;
  pricingAssumptions?: Partial<PricingAssumptions> | undefined;
}

export interface JournalDraft {
  id?: string | undefined;
  portfolioId: string;
  rationale: string;
  outlook: string;
  timeframe: string;
  exitPlan: string;
  outcome: string;
  lessons: string;
  transactionId?: string | undefined;
  positionId?: string | undefined;
}
