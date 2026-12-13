import { compareIsoDates, parseIsoDate } from '../dates';
import { MAX_CONTRACT_MULTIPLIER, MAX_OPTION_QUANTITY } from '../constants';
import { FinancialInvariantError, ValidationError } from '../errors';
import { assertSafeMinorUnits, safeAdd, safeMultiply } from '../money';
import type {
  LedgerTransaction,
  OpenLot,
  OptionContract,
  PortfolioProjection,
  PositionProjection,
  RealizedTrade,
} from '../models';

interface MutablePosition {
  id: string;
  portfolioId: string;
  contract: OptionContract;
  lots: OpenLot[];
  createdAt: string;
  updatedAt: string;
}

function positionId(portfolioId: string, contractId: string): string {
  return `${portfolioId}:${contractId}`;
}

function assertTimestamp(value: string, label: string): void {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) {
    throw new ValidationError(`${label} must be an ISO-8601 UTC timestamp.`);
  }
}

function assertOptionContract(contract: OptionContract): void {
  if (!contract.id.trim() || !contract.underlyingSymbol.trim()) {
    throw new ValidationError(
      'Option contract and underlying identifiers are required.',
    );
  }
  parseIsoDate(contract.expirationDate);
  assertSafeMinorUnits(contract.strikeCents, 'option strike');
  if (contract.strikeCents <= 0) {
    throw new ValidationError(
      'Option strike must be a positive integer minor-unit value.',
    );
  }
  if (
    !Number.isSafeInteger(contract.multiplier) ||
    contract.multiplier <= 0 ||
    contract.multiplier > MAX_CONTRACT_MULTIPLIER
  ) {
    throw new ValidationError('Option multiplier must be a positive integer.');
  }
}

function assertMatchingContracts(left: OptionContract, right: OptionContract): void {
  if (
    left.id !== right.id ||
    left.underlyingSymbol !== right.underlyingSymbol ||
    left.optionType !== right.optionType ||
    left.strikeCents !== right.strikeCents ||
    left.expirationDate !== right.expirationDate ||
    left.multiplier !== right.multiplier ||
    left.currency !== right.currency
  ) {
    throw new FinancialInvariantError(
      `Contract ${left.id} changed terms after an earlier ledger entry.`,
    );
  }
}

function optionTotal(
  transaction: Extract<LedgerTransaction, { contract: OptionContract }>,
) {
  return safeMultiply(
    safeMultiply(transaction.premiumPerShareCents, transaction.multiplier),
    transaction.quantity,
    'option cash movement',
  );
}

function validateTransactionShape(transaction: LedgerTransaction): void {
  if (!transaction.id.trim() || !transaction.portfolioId.trim()) {
    throw new ValidationError('Transaction ID and portfolio ID are required.');
  }
  if (!Number.isSafeInteger(transaction.sequence) || transaction.sequence < 1) {
    throw new ValidationError('Transaction sequence must be a positive integer.');
  }
  assertTimestamp(transaction.timestamp, 'Transaction timestamp');
  parseIsoDate(transaction.effectiveDate);
  assertSafeMinorUnits(transaction.cashMovementCents, 'transaction cash movement');

  if (transaction.type === 'INITIAL_DEPOSIT') {
    if (transaction.cashMovementCents <= 0) {
      throw new ValidationError('Initial deposit transaction is malformed.');
    }
    return;
  }

  assertOptionContract(transaction.contract);
  if (transaction.currency !== transaction.contract.currency) {
    throw new ValidationError(
      'Transaction currency must match the option contract currency.',
    );
  }
  assertSafeMinorUnits(
    transaction.premiumPerShareCents,
    'transaction premium per share',
  );
  if (transaction.theoreticalPremiumPerShareCents !== undefined) {
    assertSafeMinorUnits(
      transaction.theoreticalPremiumPerShareCents,
      'theoretical premium per share',
    );
  }
  if (transaction.premiumPerShareCents < 0) {
    throw new ValidationError('Transaction premium cannot be negative.');
  }
  if (
    !Number.isSafeInteger(transaction.quantity) ||
    transaction.quantity < 1 ||
    transaction.quantity > MAX_OPTION_QUANTITY
  ) {
    throw new ValidationError('Option transaction quantity must be positive.');
  }
  if (
    !Number.isSafeInteger(transaction.multiplier) ||
    transaction.multiplier !== transaction.contract.multiplier
  ) {
    throw new ValidationError('Transaction multiplier must match the contract.');
  }

  const expectedMovement =
    transaction.type === 'BUY_TO_OPEN'
      ? -optionTotal(transaction)
      : optionTotal(transaction);
  if (transaction.cashMovementCents !== expectedMovement) {
    throw new FinancialInvariantError(
      `Transaction ${transaction.id} has an inconsistent cash movement.`,
    );
  }

  if (
    transaction.type === 'BUY_TO_OPEN' &&
    compareIsoDates(transaction.effectiveDate, transaction.contract.expirationDate) >= 0
  ) {
    throw new ValidationError('An option cannot be opened on or after expiration.');
  }
  if (
    transaction.type === 'EXERCISE' &&
    compareIsoDates(transaction.effectiveDate, transaction.contract.expirationDate) > 0
  ) {
    throw new ValidationError('An option cannot be exercised after expiration.');
  }
  if (
    transaction.type === 'SELL_TO_CLOSE' &&
    compareIsoDates(transaction.effectiveDate, transaction.contract.expirationDate) > 0
  ) {
    throw new ValidationError('An option cannot be sold after expiration.');
  }
  if (
    transaction.type === 'EXPIRATION_SETTLEMENT' &&
    compareIsoDates(transaction.effectiveDate, transaction.contract.expirationDate) < 0
  ) {
    throw new ValidationError('Expiration settlement cannot occur before expiration.');
  }
}

function consumeLots(
  position: MutablePosition,
  transaction: Extract<
    LedgerTransaction,
    { type: 'SELL_TO_CLOSE' | 'EXERCISE' | 'EXPIRATION_SETTLEMENT' }
  >,
): { costBasisCents: number; openedAt: string } {
  let remaining = transaction.quantity;
  let costBasisCents = 0;
  let firstOpenedAt = '';

  for (const lot of position.lots) {
    if (remaining === 0) {
      break;
    }
    const consumed = Math.min(remaining, lot.quantity);
    if (!firstOpenedAt && consumed > 0) {
      firstOpenedAt = lot.openedAt;
    }
    costBasisCents = safeAdd(
      costBasisCents,
      safeMultiply(
        safeMultiply(lot.costBasisPerShareCents, transaction.multiplier),
        consumed,
      ),
    );
    lot.quantity -= consumed;
    remaining -= consumed;
  }

  if (remaining > 0) {
    throw new FinancialInvariantError(
      `Transaction ${transaction.id} closes more contracts than are available.`,
    );
  }

  position.lots = position.lots.filter((lot) => lot.quantity > 0);
  position.updatedAt = transaction.timestamp;
  return { costBasisCents, openedAt: firstOpenedAt };
}

export function hasSettlementKey(
  transactions: readonly LedgerTransaction[],
  settlementKey: string,
): boolean {
  return transactions.some(
    (transaction) =>
      transaction.type !== 'INITIAL_DEPOSIT' &&
      transaction.type !== 'BUY_TO_OPEN' &&
      transaction.settlementKey === settlementKey,
  );
}

export function replayPortfolioTransactions(
  portfolioId: string,
  transactions: readonly LedgerTransaction[],
): PortfolioProjection {
  const ordered = transactions
    .filter((transaction) => transaction.portfolioId === portfolioId)
    .slice()
    .sort((left, right) => left.sequence - right.sequence);

  if (ordered.length !== transactions.length) {
    throw new FinancialInvariantError(
      `The supplied ledger contains another portfolio's transactions.`,
    );
  }

  const seenIds = new Set<string>();
  const seenSettlementKeys = new Set<string>();
  const contracts = new Map<string, OptionContract>();
  const positions = new Map<string, MutablePosition>();
  const closedTrades: RealizedTrade[] = [];
  let cashCents = 0;
  let depositsCents = 0;
  let paidPremiumCents = 0;
  let recoveredPremiumCents = 0;
  let realizedPnlCents = 0;
  let expectedSequence = 1;
  let previousEffectiveDate: string | undefined;

  for (const transaction of ordered) {
    validateTransactionShape(transaction);
    if (
      previousEffectiveDate &&
      compareIsoDates(transaction.effectiveDate, previousEffectiveDate) < 0
    ) {
      throw new FinancialInvariantError(
        `Transaction ${transaction.id} moves the ledger backward in time.`,
      );
    }
    previousEffectiveDate = transaction.effectiveDate;
    if (seenIds.has(transaction.id)) {
      throw new FinancialInvariantError(`Duplicate transaction ID: ${transaction.id}`);
    }
    if (transaction.sequence !== expectedSequence) {
      throw new FinancialInvariantError(
        `Ledger sequence gap: expected ${expectedSequence}, received ${transaction.sequence}.`,
      );
    }

    seenIds.add(transaction.id);
    expectedSequence += 1;

    if (transaction.type === 'INITIAL_DEPOSIT') {
      if (ordered[0]?.id !== transaction.id || depositsCents > 0) {
        throw new FinancialInvariantError('A portfolio can have one initial deposit.');
      }
      depositsCents = safeAdd(depositsCents, transaction.cashMovementCents);
      cashCents = safeAdd(cashCents, transaction.cashMovementCents);
      continue;
    }

    if (depositsCents === 0) {
      throw new FinancialInvariantError(
        'Option transactions require an initial deposit.',
      );
    }

    const previousContract = contracts.get(transaction.contract.id);
    if (previousContract) {
      assertMatchingContracts(previousContract, transaction.contract);
    } else {
      contracts.set(transaction.contract.id, transaction.contract);
    }

    if (transaction.type === 'BUY_TO_OPEN') {
      const nextCash = safeAdd(cashCents, transaction.cashMovementCents);
      if (nextCash < 0) {
        throw new FinancialInvariantError(
          `Transaction ${transaction.id} would make available cash negative.`,
        );
      }
      cashCents = nextCash;
      paidPremiumCents = safeAdd(paidPremiumCents, -transaction.cashMovementCents);

      const id = positionId(portfolioId, transaction.contract.id);
      const existing = positions.get(id);
      const lot: OpenLot = {
        transactionId: transaction.id,
        openedAt: transaction.effectiveDate,
        quantity: transaction.quantity,
        premiumPerShareCents: transaction.premiumPerShareCents,
        costBasisPerShareCents: transaction.premiumPerShareCents,
        purchaseSequence: transaction.sequence,
      };

      if (existing) {
        assertMatchingContracts(existing.contract, transaction.contract);
        existing.lots.push(lot);
        existing.updatedAt = transaction.timestamp;
      } else {
        positions.set(id, {
          id,
          portfolioId,
          contract: transaction.contract,
          lots: [lot],
          createdAt: transaction.timestamp,
          updatedAt: transaction.timestamp,
        });
      }
      continue;
    }

    if (
      !transaction.settlementKey.trim() ||
      seenSettlementKeys.has(transaction.settlementKey)
    ) {
      throw new FinancialInvariantError(
        `Duplicate or missing settlement key on transaction ${transaction.id}.`,
      );
    }
    seenSettlementKeys.add(transaction.settlementKey);

    const id = positionId(portfolioId, transaction.contract.id);
    const position = positions.get(id);
    if (!position) {
      throw new FinancialInvariantError(
        `Closing transaction ${transaction.id} has no open position.`,
      );
    }
    assertMatchingContracts(position.contract, transaction.contract);

    const { costBasisCents, openedAt } = consumeLots(position, transaction);
    const proceedsCents = transaction.cashMovementCents;
    const tradeRealizedPnlCents = safeAdd(proceedsCents, -costBasisCents);

    cashCents = safeAdd(cashCents, proceedsCents);
    recoveredPremiumCents = safeAdd(recoveredPremiumCents, proceedsCents);
    realizedPnlCents = safeAdd(realizedPnlCents, tradeRealizedPnlCents);
    closedTrades.push({
      transactionId: transaction.id,
      portfolioId,
      contract: transaction.contract,
      transactionType: transaction.type,
      quantity: transaction.quantity,
      openedAt,
      closedAt: transaction.effectiveDate,
      costBasisCents,
      proceedsCents,
      realizedPnlCents: tradeRealizedPnlCents,
      settlementKey: transaction.settlementKey,
    });

    if (position.lots.length === 0) {
      positions.delete(id);
    }
  }

  const expectedCash = safeAdd(
    depositsCents,
    safeAdd(recoveredPremiumCents, -paidPremiumCents),
  );
  if (expectedCash !== cashCents) {
    throw new FinancialInvariantError(
      'Replayed cash does not match deposits, premiums, and proceeds.',
    );
  }

  const openPositions: PositionProjection[] = [...positions.values()].map(
    (position) => {
      let openQuantity = 0;
      let costBasisCents = 0;
      for (const lot of position.lots) {
        openQuantity = safeAdd(openQuantity, lot.quantity, 'open quantity');
        if (openQuantity > MAX_OPTION_QUANTITY) {
          throw new FinancialInvariantError(
            `Position ${position.id} exceeds the supported contract quantity.`,
          );
        }
        costBasisCents = safeAdd(
          costBasisCents,
          safeMultiply(
            safeMultiply(
              lot.costBasisPerShareCents,
              position.contract.multiplier,
              'open-lot basis',
            ),
            lot.quantity,
            'open-position cost basis',
          ),
          'open-position cost basis',
        );
      }
      return {
        ...position,
        openQuantity,
        costBasisCents,
      };
    },
  );

  return {
    portfolioId,
    cashCents,
    depositsCents,
    paidPremiumCents,
    recoveredPremiumCents,
    realizedPnlCents,
    positions: openPositions,
    closedTrades,
    lastSequence: expectedSequence - 1,
  };
}
