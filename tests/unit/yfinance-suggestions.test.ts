import { describe, expect, it } from 'vitest';

import { readYfinanceSnapshot } from '../../src/infrastructure/market-data/yfinance-suggestions';

const row = {
  symbol: 'MSFT',
  name: 'Microsoft',
  currency: 'USD',
  price: '380.19',
  asOfDate: '2024-01-05',
};

function snapshot(rows: unknown[]) {
  return new File([JSON.stringify(rows)], 'tickers.json');
}

describe('yfinance snapshot input', () => {
  it.each([
    [{ ...row, notes: 'unexpected field' }, /unrecognized key/i],
    [{ ...row, price: '0.00' }, /positive/],
    [{ ...row, price: '1.999' }, /decimal places/],
    [{ ...row, currency: 'GBP' }, /currency/],
    [{ ...row, asOfDate: '2024-02-31' }, /asOfDate/],
  ] as const)(
    'rejects the whole snapshot when a row is invalid: %j',
    async (invalid, message) => {
      await expect(readYfinanceSnapshot(snapshot([row, invalid]))).rejects.toThrow(
        message,
      );
    },
  );

  it('rejects conflicting suggestions for the same normalized symbol', async () => {
    await expect(
      readYfinanceSnapshot(snapshot([row, { ...row, symbol: ' msft ', price: '1' }])),
    ).rejects.toThrow(/one observation per ticker/);
  });
});
