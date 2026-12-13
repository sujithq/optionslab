import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../src/domain/errors';
import {
  payoffAtExpiration,
  priceBlackScholes,
  priceContract,
  standardNormalCdf,
} from '../../src/domain/options/pricing';
import type { OptionContract } from '../../src/domain/models';

const baseInput = {
  spot: 100,
  strike: 100,
  timeToExpiryYears: 1,
  annualVolatility: 0.2,
  riskFreeRate: 0.05,
  dividendYield: 0,
  optionType: 'CALL' as const,
  contractMultiplier: 100,
};

describe('Black-Scholes pricing', () => {
  it('matches a known at-the-money call value and put-call parity', () => {
    const call = priceBlackScholes(baseInput);
    const put = priceBlackScholes({ ...baseInput, optionType: 'PUT' });

    expect(call.theoreticalPremium).toBeCloseTo(10.4506, 4);
    expect(call.theoreticalPremium - put.theoreticalPremium).toBeCloseTo(
      baseInput.spot - baseInput.strike * Math.exp(-baseInput.riskFreeRate),
      8,
    );
  });

  it('decomposes intrinsic and extrinsic value', () => {
    const result = priceBlackScholes({ ...baseInput, spot: 120 });
    expect(result.intrinsicValue).toBe(20);
    expect(result.extrinsicValue).toBeCloseTo(
      result.theoreticalPremium - result.intrinsicValue,
      12,
    );
    expect(result.breakEvenAtExpiration).toBeCloseTo(
      100 + result.theoreticalPremium,
      12,
    );
  });

  it('returns exact payoff at expiration', () => {
    const call = priceBlackScholes({ ...baseInput, timeToExpiryYears: 0, spot: 130 });
    const put = priceBlackScholes({
      ...baseInput,
      optionType: 'PUT',
      timeToExpiryYears: 0,
      spot: 70,
    });

    expect(call.theoreticalPremium).toBe(30);
    expect(call.extrinsicValue).toBe(0);
    expect(call.theta).toBe(0);
    expect(put.theoreticalPremium).toBe(30);
    expect(put.maximumProfit).toBe(7_000);
  });

  it('uses a deterministic discounted payoff at zero volatility', () => {
    const call = priceBlackScholes({
      ...baseInput,
      annualVolatility: 0,
      riskFreeRate: 0,
      spot: 130,
    });
    const put = priceBlackScholes({
      ...baseInput,
      annualVolatility: 0,
      riskFreeRate: 0,
      optionType: 'PUT',
      spot: 70,
    });

    expect(call.theoreticalPremium).toBe(30);
    expect(call.delta).toBe(1);
    expect(call.gamma).toBe(0);
    expect(put.theoreticalPremium).toBe(30);
    expect(put.delta).toBe(-1);
  });

  it('preserves European value below intrinsic with supported dividends', () => {
    const call = priceBlackScholes({
      ...baseInput,
      spot: 100,
      strike: 90,
      dividendYield: 0.5,
      riskFreeRate: 0,
    });
    const put = priceBlackScholes({
      ...baseInput,
      spot: 100,
      strike: 90,
      dividendYield: 0.5,
      riskFreeRate: 0,
      optionType: 'PUT',
    });

    expect(call.theoreticalPremium).toBeLessThan(call.intrinsicValue);
    expect(call.extrinsicValue).toBeLessThan(0);
    expect(call.theoreticalPremium - put.theoreticalPremium).toBeCloseTo(
      100 * Math.exp(-0.5) - 90,
      8,
    );
  });

  it('uses calendar-time theta in the deterministic zero-volatility case', () => {
    const result = priceBlackScholes({
      ...baseInput,
      spot: 130,
      strike: 100,
      annualVolatility: 0,
    });

    expect(result.theta).toBeCloseTo(
      -baseInput.riskFreeRate * 100 * Math.exp(-baseInput.riskFreeRate),
      10,
    );
  });

  it('keeps deep ITM and OTM outputs finite', () => {
    const deepItm = priceBlackScholes({ ...baseInput, spot: 1_000_000 });
    const deepOtm = priceBlackScholes({
      ...baseInput,
      optionType: 'PUT',
      spot: 1_000_000,
    });

    expect(Number.isFinite(deepItm.theoreticalPremium)).toBe(true);
    expect(deepOtm.theoreticalPremium).toBeGreaterThanOrEqual(0);
    expect(deepItm.delta).toBeLessThanOrEqual(1);
  });

  it('matches finite-difference Greeks where time remains', () => {
    const result = priceBlackScholes(baseInput);
    const bump = 0.01;
    const high = priceBlackScholes({ ...baseInput, spot: 100 + bump });
    const low = priceBlackScholes({ ...baseInput, spot: 100 - bump });
    expect(result.delta).toBeCloseTo(
      (high.theoreticalPremium - low.theoreticalPremium) / (2 * bump),
      4,
    );
    expect(result.gamma).toBeCloseTo((high.delta - low.delta) / (2 * bump), 3);
  });

  it('rejects non-finite and invalid numerical input', () => {
    expect(() => priceBlackScholes({ ...baseInput, spot: Number.NaN })).toThrow(
      ValidationError,
    );
    expect(() => priceBlackScholes({ ...baseInput, annualVolatility: -0.1 })).toThrow(
      ValidationError,
    );
    expect(() => priceBlackScholes({ ...baseInput, contractMultiplier: 0 })).toThrow(
      ValidationError,
    );
  });

  it('converts model prices to integer execution minor units', () => {
    const contract: OptionContract = {
      id: 'TECH:C:100:2027-03-01',
      underlyingSymbol: 'TECH',
      optionType: 'CALL',
      strikeCents: 10_000,
      expirationDate: '2027-03-01',
      multiplier: 100,
      currency: 'EUR',
    };
    const result = priceContract(
      contract,
      10_000,
      '2027-01-01',
      {
        annualVolatility: 0.25,
        riskFreeRate: 0,
        dividendYield: 0,
        dayCountDays: 365,
      },
      2,
    );

    expect(Number.isSafeInteger(result.premiumPerShareCents)).toBe(true);
    expect(result.totalPremiumCents).toBe(result.premiumPerShareCents * 200);
    expect(payoffAtExpiration(contract, 13_000, 500, 1)).toBe(250_000);
  });

  it('scales finite put maximum profit to the complete order', () => {
    const contract: OptionContract = {
      id: 'TECH:P:100:2027-03-01',
      underlyingSymbol: 'TECH',
      optionType: 'PUT',
      strikeCents: 10_000,
      expirationDate: '2027-03-01',
      multiplier: 100,
      currency: 'EUR',
    };
    const assumptions = {
      annualVolatility: 0.25,
      riskFreeRate: 0,
      dividendYield: 0,
      dayCountDays: 365 as const,
    };
    const one = priceContract(contract, 10_000, '2027-01-01', assumptions);
    const two = priceContract(contract, 10_000, '2027-01-01', assumptions, 2);

    expect(one.maximumProfit).not.toBeNull();
    expect(two.maximumProfit).toBe((one.maximumProfit ?? 0) * 2);
  });

  it('normal CDF behaves at the tails and center', () => {
    expect(standardNormalCdf(0)).toBeCloseTo(0.5, 7);
    expect(standardNormalCdf(-12)).toBeLessThan(1e-20);
    expect(standardNormalCdf(12)).toBeCloseTo(1, 10);
  });
});
