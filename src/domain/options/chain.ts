import { addCalendarMonths, parseIsoDate } from '../dates';
import { ValidationError } from '../errors';
import type { OptionContract, OptionType, Portfolio, Underlying } from '../models';
import { priceContract } from './pricing';
import type { ContractPricingResult } from './pricing';

export interface OptionChainQuote {
  contract: OptionContract;
  pricing: ContractPricingResult;
  inTheMoney: boolean;
}

export interface OptionChainRow {
  strikeCents: number;
  call: OptionChainQuote;
  put: OptionChainQuote;
}

export interface OptionChain {
  expirationDate: string;
  rows: OptionChainRow[];
}

function strikeIncrement(priceCents: number): number {
  return Math.max(100, Math.round(priceCents / 20 / 100) * 100);
}

export function createContractId(
  symbol: string,
  optionType: OptionType,
  strikeCents: number,
  expirationDate: string,
  multiplier: number,
): string {
  return [symbol, optionType, strikeCents, expirationDate, multiplier].join(':');
}

export function availableExpirationDates(
  valuationDate: string,
  portfolioEndDate: string,
): string[] {
  parseIsoDate(portfolioEndDate);
  const dates = [1, 2, 3]
    .map((months) => addCalendarMonths(valuationDate, months))
    .filter((date) => date <= portfolioEndDate);
  return dates.length > 0 ? dates : [portfolioEndDate];
}

export function buildOptionChain(
  portfolio: Portfolio,
  underlying: Underlying,
  underlyingPriceCents: number,
  valuationDate: string,
  expirationDate: string,
): OptionChain {
  if (expirationDate < valuationDate || underlying.portfolioId !== portfolio.id) {
    throw new ValidationError('Option chain identifiers or dates are inconsistent.');
  }
  if (underlying.currency !== portfolio.currency) {
    throw new ValidationError('Underlying currency must match the portfolio.');
  }

  const step = strikeIncrement(underlyingPriceCents);
  const rows = Array.from({ length: 7 }, (_, index) => index - 3).map(
    (offset): OptionChainRow => {
      const strikeCents = Math.max(100, underlyingPriceCents + offset * step);
      const callContract: OptionContract = {
        id: createContractId(
          underlying.symbol,
          'CALL',
          strikeCents,
          expirationDate,
          portfolio.contractMultiplier,
        ),
        underlyingSymbol: underlying.symbol,
        optionType: 'CALL',
        strikeCents,
        expirationDate,
        multiplier: portfolio.contractMultiplier,
        currency: portfolio.currency,
      };
      const putContract: OptionContract = {
        ...callContract,
        id: createContractId(
          underlying.symbol,
          'PUT',
          strikeCents,
          expirationDate,
          portfolio.contractMultiplier,
        ),
        optionType: 'PUT',
      };

      return {
        strikeCents,
        call: {
          contract: callContract,
          pricing: priceContract(callContract, underlyingPriceCents, valuationDate, {
            ...portfolio.pricingAssumptions,
            annualVolatility: underlying.annualVolatility,
          }),
          inTheMoney: underlyingPriceCents > strikeCents,
        },
        put: {
          contract: putContract,
          pricing: priceContract(putContract, underlyingPriceCents, valuationDate, {
            ...portfolio.pricingAssumptions,
            annualVolatility: underlying.annualVolatility,
          }),
          inTheMoney: underlyingPriceCents < strikeCents,
        },
      };
    },
  );

  return { expirationDate, rows };
}
