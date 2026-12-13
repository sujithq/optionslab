import { MAX_CONTRACT_MULTIPLIER, MAX_OPTION_QUANTITY } from '../constants';
import { ValidationError } from '../errors';
import {
  assertSafeMinorUnits,
  minorUnitsToDecimal,
  roundMinorUnits,
  safeAdd,
  safeMultiply,
} from '../money';
import type { OptionContract, OptionType, PricingAssumptions } from '../models';
import { timeToExpiryYears } from '../dates';

const MIN_POSITIVE = 1e-12;
const MAX_POSITIVE_PRICE = 1e12;
const SQRT_TWO_PI = Math.sqrt(2 * Math.PI);

export interface BlackScholesInput {
  spot: number;
  strike: number;
  timeToExpiryYears: number;
  annualVolatility: number;
  riskFreeRate: number;
  dividendYield: number;
  optionType: OptionType;
  contractMultiplier?: number;
}

export interface BlackScholesResult {
  theoreticalPremium: number;
  intrinsicValue: number;
  extrinsicValue: number;
  breakEvenAtExpiration: number;
  maximumLoss: number;
  maximumProfit: number | null;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  rho: number;
}

export interface ContractPricingResult extends BlackScholesResult {
  premiumPerShareCents: number;
  totalPremiumCents: number;
  maximumLossCents: number;
}

function assertFiniteInRange(
  value: number,
  label: string,
  minimum: number,
  maximum: number,
): void {
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new ValidationError(
      `${label} must be a finite number between ${minimum} and ${maximum}.`,
    );
  }
}

function validateInput(input: BlackScholesInput): void {
  assertFiniteInRange(input.spot, 'underlying price', MIN_POSITIVE, MAX_POSITIVE_PRICE);
  assertFiniteInRange(input.strike, 'strike price', MIN_POSITIVE, MAX_POSITIVE_PRICE);
  assertFiniteInRange(input.timeToExpiryYears, 'time to expiry', 0, 100);
  assertFiniteInRange(input.annualVolatility, 'annual volatility', 0, 5);
  assertFiniteInRange(input.riskFreeRate, 'risk-free rate', -1, 1);
  assertFiniteInRange(input.dividendYield, 'dividend yield', -1, 1);

  if (
    input.contractMultiplier !== undefined &&
    (!Number.isSafeInteger(input.contractMultiplier) ||
      input.contractMultiplier < 1 ||
      input.contractMultiplier > MAX_CONTRACT_MULTIPLIER)
  ) {
    throw new ValidationError('Contract multiplier must be a positive integer.');
  }
}

export function standardNormalPdf(value: number): number {
  return Math.exp(-0.5 * value * value) / SQRT_TWO_PI;
}

export function standardNormalCdf(value: number): number {
  const absolute = Math.abs(value);
  const t = 1 / (1 + 0.2316419 * absolute);
  const polynomial =
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = standardNormalPdf(absolute) * polynomial;
  const positiveCdf = 1 - tail;

  return value >= 0 ? positiveCdf : 1 - positiveCdf;
}

function intrinsicValue(spot: number, strike: number, optionType: OptionType): number {
  return optionType === 'CALL'
    ? Math.max(0, spot - strike)
    : Math.max(0, strike - spot);
}

function maximumProfit(
  strike: number,
  premium: number,
  optionType: OptionType,
  multiplier: number,
): number | null {
  return optionType === 'CALL' ? null : Math.max(0, strike - premium) * multiplier;
}

function deterministicPremium(input: BlackScholesInput): BlackScholesResult {
  const multiplier = input.contractMultiplier ?? 1;
  const intrinsic = intrinsicValue(input.spot, input.strike, input.optionType);
  const underlyingForward =
    input.spot * Math.exp(-input.dividendYield * input.timeToExpiryYears);
  const strikeForward =
    input.strike * Math.exp(-input.riskFreeRate * input.timeToExpiryYears);
  const isInTheMoney =
    input.optionType === 'CALL'
      ? underlyingForward > strikeForward
      : underlyingForward < strikeForward;
  const premium =
    input.optionType === 'CALL'
      ? Math.max(0, underlyingForward - strikeForward)
      : Math.max(0, strikeForward - underlyingForward);

  const discountYield = Math.exp(-input.dividendYield * input.timeToExpiryYears);
  const directionalDelta = input.optionType === 'CALL' ? discountYield : -discountYield;
  const theta = isInTheMoney
    ? input.optionType === 'CALL'
      ? input.dividendYield * underlyingForward - input.riskFreeRate * strikeForward
      : input.riskFreeRate * strikeForward - input.dividendYield * underlyingForward
    : 0;
  const directionalRho =
    input.optionType === 'CALL'
      ? input.timeToExpiryYears * strikeForward
      : -input.timeToExpiryYears * strikeForward;

  return {
    theoreticalPremium: premium,
    intrinsicValue: intrinsic,
    extrinsicValue: premium - intrinsic,
    breakEvenAtExpiration:
      input.optionType === 'CALL'
        ? input.strike + premium
        : Math.max(0, input.strike - premium),
    maximumLoss: premium * multiplier,
    maximumProfit: maximumProfit(input.strike, premium, input.optionType, multiplier),
    delta: isInTheMoney ? directionalDelta : 0,
    gamma: 0,
    theta,
    vega: 0,
    rho: isInTheMoney ? directionalRho : 0,
  };
}

export function priceBlackScholes(input: BlackScholesInput): BlackScholesResult {
  validateInput(input);

  const multiplier = input.contractMultiplier ?? 1;
  const intrinsic = intrinsicValue(input.spot, input.strike, input.optionType);

  if (input.timeToExpiryYears === 0) {
    return {
      theoreticalPremium: intrinsic,
      intrinsicValue: intrinsic,
      extrinsicValue: 0,
      breakEvenAtExpiration:
        input.optionType === 'CALL'
          ? input.strike + intrinsic
          : Math.max(0, input.strike - intrinsic),
      maximumLoss: intrinsic * multiplier,
      maximumProfit: maximumProfit(
        input.strike,
        intrinsic,
        input.optionType,
        multiplier,
      ),
      delta: 0,
      gamma: 0,
      theta: 0,
      vega: 0,
      rho: 0,
    };
  }

  if (input.annualVolatility === 0) {
    return deterministicPremium(input);
  }

  const squareRootTime = Math.sqrt(input.timeToExpiryYears);
  const volatilityRoot = input.annualVolatility * squareRootTime;
  const spotPresentValue =
    input.spot * Math.exp(-input.dividendYield * input.timeToExpiryYears);
  const strikePresentValue =
    input.strike * Math.exp(-input.riskFreeRate * input.timeToExpiryYears);
  const d1 =
    (Math.log(input.spot / input.strike) +
      (input.riskFreeRate -
        input.dividendYield +
        0.5 * input.annualVolatility * input.annualVolatility) *
        input.timeToExpiryYears) /
    volatilityRoot;
  const d2 = d1 - volatilityRoot;

  const premium =
    input.optionType === 'CALL'
      ? spotPresentValue * standardNormalCdf(d1) -
        strikePresentValue * standardNormalCdf(d2)
      : strikePresentValue * standardNormalCdf(-d2) -
        spotPresentValue * standardNormalCdf(-d1);

  if (!Number.isFinite(premium) || premium < -1e-10) {
    throw new ValidationError('Black-Scholes calculation produced an invalid premium.');
  }

  const cleanPremium = Math.max(0, premium);
  const pdfD1 = standardNormalPdf(d1);
  const yieldDiscount = Math.exp(-input.dividendYield * input.timeToExpiryYears);
  const rateDiscount = Math.exp(-input.riskFreeRate * input.timeToExpiryYears);
  const delta =
    input.optionType === 'CALL'
      ? yieldDiscount * standardNormalCdf(d1)
      : yieldDiscount * (standardNormalCdf(d1) - 1);
  const gamma = (yieldDiscount * pdfD1) / (input.spot * volatilityRoot);
  const baseTheta =
    -(spotPresentValue * pdfD1 * input.annualVolatility) / (2 * squareRootTime);
  const theta =
    input.optionType === 'CALL'
      ? baseTheta -
        input.riskFreeRate * input.strike * rateDiscount * standardNormalCdf(d2) +
        input.dividendYield * input.spot * yieldDiscount * standardNormalCdf(d1)
      : baseTheta +
        input.riskFreeRate * input.strike * rateDiscount * standardNormalCdf(-d2) -
        input.dividendYield * input.spot * yieldDiscount * standardNormalCdf(-d1);
  const vega = spotPresentValue * pdfD1 * squareRootTime;
  const rho =
    input.optionType === 'CALL'
      ? input.strike * input.timeToExpiryYears * rateDiscount * standardNormalCdf(d2)
      : -input.strike * input.timeToExpiryYears * rateDiscount * standardNormalCdf(-d2);

  return {
    theoreticalPremium: cleanPremium,
    intrinsicValue: intrinsic,
    extrinsicValue: cleanPremium - intrinsic,
    breakEvenAtExpiration:
      input.optionType === 'CALL'
        ? input.strike + cleanPremium
        : Math.max(0, input.strike - cleanPremium),
    maximumLoss: cleanPremium * multiplier,
    maximumProfit: maximumProfit(
      input.strike,
      cleanPremium,
      input.optionType,
      multiplier,
    ),
    delta,
    gamma,
    theta,
    vega,
    rho,
  };
}

export function priceContract(
  contract: OptionContract,
  underlyingPriceCents: number,
  valuationDate: string,
  assumptions: PricingAssumptions,
  quantity = 1,
): ContractPricingResult {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_OPTION_QUANTITY
  ) {
    throw new ValidationError('Quantity must be a positive integer.');
  }

  const pricing = priceBlackScholes({
    spot: minorUnitsToDecimal(underlyingPriceCents),
    strike: minorUnitsToDecimal(contract.strikeCents),
    timeToExpiryYears: timeToExpiryYears(valuationDate, contract.expirationDate),
    annualVolatility: assumptions.annualVolatility,
    riskFreeRate: assumptions.riskFreeRate,
    dividendYield: assumptions.dividendYield,
    optionType: contract.optionType,
    contractMultiplier: contract.multiplier,
  });
  const premiumPerShareCents = roundMinorUnits(pricing.theoreticalPremium);
  const totalPremiumCents = safeMultiply(
    safeMultiply(premiumPerShareCents, contract.multiplier, 'contract premium'),
    quantity,
    'total option premium',
  );

  return {
    ...pricing,
    maximumProfit:
      pricing.maximumProfit === null ? null : pricing.maximumProfit * quantity,
    premiumPerShareCents,
    totalPremiumCents,
    maximumLossCents: totalPremiumCents,
  };
}

export function optionIntrinsicValueCents(
  spotCents: number,
  contract: OptionContract,
): number {
  assertSafeMinorUnits(spotCents, 'underlying price');
  assertSafeMinorUnits(contract.strikeCents, 'option strike');
  if (spotCents < 0 || contract.strikeCents <= 0) {
    throw new ValidationError('Underlying and strike prices must be non-negative.');
  }
  return contract.optionType === 'CALL'
    ? Math.max(0, spotCents - contract.strikeCents)
    : Math.max(0, contract.strikeCents - spotCents);
}

export function payoffAtExpiration(
  contract: OptionContract,
  underlyingPriceCents: number,
  entryPremiumPerShareCents: number,
  quantity = 1,
): number {
  const intrinsic = optionIntrinsicValueCents(underlyingPriceCents, contract);
  assertSafeMinorUnits(entryPremiumPerShareCents, 'entry premium');
  if (
    entryPremiumPerShareCents < 0 ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_OPTION_QUANTITY
  ) {
    throw new ValidationError(
      'Entry premium must be non-negative and quantity must be positive.',
    );
  }
  return safeMultiply(
    safeMultiply(
      safeAdd(intrinsic, -entryPremiumPerShareCents, 'per-share payoff'),
      contract.multiplier,
      'contract payoff',
    ),
    quantity,
    'position payoff',
  );
}
