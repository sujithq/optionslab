import { compareIsoDates, parseIsoDate } from '../dates';
import { MAX_CONTRACT_MULTIPLIER, MAX_OPTION_QUANTITY } from '../constants';
import { ValidationError } from '../errors';
import { assertSafeMinorUnits, safeMultiply } from '../money';
import type {
  BuyToOpenTransaction,
  ExerciseTransaction,
  ExpirationTransaction,
  InitialDepositTransaction,
  LedgerTransaction,
  OptionContract,
  Portfolio,
  PortfolioProjection,
  SellToCloseTransaction,
} from '../models';
import { optionIntrinsicValueCents } from '../options/pricing';
import { hasSettlementKey } from './replay';

interface TransactionContext {
  id: string;
  portfolio: Portfolio;
  projection: PortfolioProjection;
  timestamp: string;
  effectiveDate: string;
  notes?: string;
  executionPremiumSource?: 'simulated' | 'manual' | 'theoretical';
  theoreticalPremiumPerShareCents?: number;
}

interface BuyInput extends TransactionContext {
  contract: OptionContract;
  quantity: number;
  premiumPerShareCents: number;
}

interface CloseInput extends TransactionContext {
  contract: OptionContract;
  quantity: number;
  premiumPerShareCents: number;
  settlementKey: string;
}

function assertActive(portfolio: Portfolio): void {
  if (portfolio.status !== 'active') {
    throw new ValidationError(`Portfolio is ${portfolio.status} and cannot trade.`);
  }
}

function assertContractForPortfolio(
  portfolio: Portfolio,
  contract: OptionContract,
): void {
  if (
    contract.multiplier !== portfolio.contractMultiplier ||
    contract.multiplier > MAX_CONTRACT_MULTIPLIER
  ) {
    throw new ValidationError('Contract multiplier must match the portfolio setting.');
  }
  if (contract.currency !== portfolio.currency) {
    throw new ValidationError('Contract currency must match the portfolio currency.');
  }
}

function assertPositiveQuantity(quantity: number): void {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_OPTION_QUANTITY
  ) {
    throw new ValidationError(
      `Contract quantity must be between 1 and ${MAX_OPTION_QUANTITY}.`,
    );
  }
}

function assertPremium(premiumPerShareCents: number): void {
  assertSafeMinorUnits(premiumPerShareCents, 'premium');
  if (premiumPerShareCents < 0) {
    throw new ValidationError('Premium must be a non-negative integer amount.');
  }
}

function assertUtcTimestamp(timestamp: string): void {
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== timestamp) {
    throw new ValidationError('Transaction timestamp must be an ISO-8601 UTC value.');
  }
}

function baseFields(input: TransactionContext) {
  assertUtcTimestamp(input.timestamp);
  parseIsoDate(input.effectiveDate);
  return {
    id: input.id,
    portfolioId: input.portfolio.id,
    sequence: input.projection.lastSequence + 1,
    timestamp: input.timestamp,
    effectiveDate: input.effectiveDate,
    currency: input.portfolio.currency,
    ...(input.notes ? { notes: input.notes } : {}),
  } as const;
}

function availableQuantity(
  projection: PortfolioProjection,
  contract: OptionContract,
): number {
  return (
    projection.positions.find((position) => position.contract.id === contract.id)
      ?.openQuantity ?? 0
  );
}

export function createInitialDepositTransaction(
  portfolio: Portfolio,
  id: string,
  timestamp: string,
): InitialDepositTransaction {
  assertUtcTimestamp(timestamp);
  parseIsoDate(portfolio.startDate);
  assertSafeMinorUnits(portfolio.startingCapitalCents, 'starting capital');
  if (!portfolio.id.trim()) {
    throw new ValidationError('Portfolio identity and starting capital are required.');
  }
  if (portfolio.startingCapitalCents <= 0) {
    throw new ValidationError('Starting capital must be positive.');
  }

  return {
    id,
    portfolioId: portfolio.id,
    type: 'INITIAL_DEPOSIT',
    sequence: 1,
    timestamp,
    effectiveDate: portfolio.startDate,
    cashMovementCents: portfolio.startingCapitalCents,
    currency: portfolio.currency,
    quantity: 0,
    multiplier: 1,
  };
}

export function createBuyToOpenTransaction(input: BuyInput): BuyToOpenTransaction {
  assertActive(input.portfolio);
  assertContractForPortfolio(input.portfolio, input.contract);
  assertPositiveQuantity(input.quantity);
  assertPremium(input.premiumPerShareCents);

  if (compareIsoDates(input.effectiveDate, input.contract.expirationDate) >= 0) {
    throw new ValidationError('Cannot buy an option on or after its expiration date.');
  }

  const totalPremiumCents = safeMultiply(
    safeMultiply(input.premiumPerShareCents, input.contract.multiplier),
    input.quantity,
  );
  if (totalPremiumCents > input.projection.cashCents) {
    throw new ValidationError('The trade exceeds available virtual cash.');
  }
  if (
    availableQuantity(input.projection, input.contract) + input.quantity >
    MAX_OPTION_QUANTITY
  ) {
    throw new ValidationError(
      `An open position cannot exceed ${MAX_OPTION_QUANTITY} contracts.`,
    );
  }

  return {
    ...baseFields(input),
    type: 'BUY_TO_OPEN',
    contract: input.contract,
    quantity: input.quantity,
    premiumPerShareCents: input.premiumPerShareCents,
    multiplier: input.contract.multiplier,
    executionPremiumSource: input.executionPremiumSource ?? 'simulated',
    ...(input.theoreticalPremiumPerShareCents !== undefined
      ? {
          theoreticalPremiumPerShareCents: input.theoreticalPremiumPerShareCents,
        }
      : {}),
    cashMovementCents: -totalPremiumCents,
  };
}

export function createSellToCloseTransaction(
  input: CloseInput,
): SellToCloseTransaction {
  assertActive(input.portfolio);
  assertContractForPortfolio(input.portfolio, input.contract);
  assertPositiveQuantity(input.quantity);
  assertPremium(input.premiumPerShareCents);

  if (compareIsoDates(input.effectiveDate, input.contract.expirationDate) > 0) {
    throw new ValidationError('Cannot sell an option after its expiration date.');
  }
  if (input.quantity > availableQuantity(input.projection, input.contract)) {
    throw new ValidationError('Sell quantity exceeds the open position quantity.');
  }

  return {
    ...baseFields(input),
    type: 'SELL_TO_CLOSE',
    contract: input.contract,
    quantity: input.quantity,
    premiumPerShareCents: input.premiumPerShareCents,
    multiplier: input.contract.multiplier,
    executionPremiumSource: input.executionPremiumSource ?? 'simulated',
    ...(input.theoreticalPremiumPerShareCents !== undefined
      ? {
          theoreticalPremiumPerShareCents: input.theoreticalPremiumPerShareCents,
        }
      : {}),
    cashMovementCents: safeMultiply(
      safeMultiply(input.premiumPerShareCents, input.contract.multiplier),
      input.quantity,
    ),
    settlementKey: input.settlementKey,
  };
}

export function createExerciseTransaction(
  input: CloseInput & { underlyingPriceCents: number },
): ExerciseTransaction {
  assertActive(input.portfolio);
  assertContractForPortfolio(input.portfolio, input.contract);
  assertPositiveQuantity(input.quantity);
  const intrinsicCents = optionIntrinsicValueCents(
    input.underlyingPriceCents,
    input.contract,
  );
  if (input.premiumPerShareCents !== intrinsicCents) {
    throw new ValidationError(
      'Exercise premium must equal the intrinsic cash-settlement value.',
    );
  }
  if (input.quantity > availableQuantity(input.projection, input.contract)) {
    throw new ValidationError('Exercise quantity exceeds the open position quantity.');
  }
  if (compareIsoDates(input.effectiveDate, input.contract.expirationDate) > 0) {
    throw new ValidationError('Cannot exercise an expired option.');
  }

  return {
    ...baseFields(input),
    type: 'EXERCISE',
    contract: input.contract,
    quantity: input.quantity,
    premiumPerShareCents: intrinsicCents,
    multiplier: input.contract.multiplier,
    executionPremiumSource: 'settlement',
    cashMovementCents: safeMultiply(
      safeMultiply(intrinsicCents, input.contract.multiplier),
      input.quantity,
    ),
    settlementKey: input.settlementKey,
  };
}

export function createExpirationTransactions(input: {
  portfolio: Portfolio;
  projection: PortfolioProjection;
  transactions: readonly LedgerTransaction[];
  timestamp: string;
  effectiveDate: string;
  underlyingPricesCents: ReadonlyMap<string, number>;
  idFor: (settlementKey: string) => string;
}): ExpirationTransaction[] {
  assertActive(input.portfolio);
  let sequence = input.projection.lastSequence + 1;
  const result: ExpirationTransaction[] = [];

  for (const position of input.projection.positions) {
    if (compareIsoDates(input.effectiveDate, position.contract.expirationDate) < 0) {
      continue;
    }

    const settlementKey = `expiration:${input.portfolio.id}:${position.contract.id}:${position.contract.expirationDate}`;
    if (hasSettlementKey(input.transactions, settlementKey)) {
      continue;
    }
    const underlyingPriceCents = input.underlyingPricesCents.get(
      position.contract.underlyingSymbol,
    );
    if (underlyingPriceCents === undefined) {
      throw new ValidationError(
        `No underlying quote is available to settle ${position.contract.underlyingSymbol}.`,
      );
    }
    const premiumPerShareCents = optionIntrinsicValueCents(
      underlyingPriceCents,
      position.contract,
    );
    const transaction: ExpirationTransaction = {
      id: input.idFor(settlementKey),
      portfolioId: input.portfolio.id,
      type: 'EXPIRATION_SETTLEMENT',
      sequence,
      timestamp: input.timestamp,
      effectiveDate: input.effectiveDate,
      cashMovementCents: safeMultiply(
        safeMultiply(premiumPerShareCents, position.contract.multiplier),
        position.openQuantity,
      ),
      currency: input.portfolio.currency,
      contract: position.contract,
      quantity: position.openQuantity,
      premiumPerShareCents,
      multiplier: position.contract.multiplier,
      executionPremiumSource: 'settlement',
      settlementKey,
    };
    result.push(transaction);
    sequence += 1;
  }

  return result;
}
