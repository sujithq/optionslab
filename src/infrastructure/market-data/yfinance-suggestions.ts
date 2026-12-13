import { z } from 'zod';

import { SUPPORTED_CURRENCIES } from '../../domain/constants';
import { normalizeManualTicker } from '../../domain/market/observations';
import { parseMinorUnits } from '../../domain/money';

const suggestionSchema = z.strictObject({
  symbol: z.string().transform(normalizeManualTicker),
  name: z.string().trim().min(1).max(120),
  currency: z.enum(SUPPORTED_CURRENCIES),
  price: z
    .string()
    .trim()
    .refine((value) => parseMinorUnits(value, 'Closing price') > 0, {
      message: 'Closing price must be positive.',
    }),
  asOfDate: z.iso.date(),
});

export type YfinanceSuggestion = z.infer<typeof suggestionSchema>;

export const bundledYfinanceSuggestions: readonly YfinanceSuggestion[] = [
  {
    symbol: 'CALM',
    name: 'Cal-Maine Foods',
    currency: 'USD',
    price: '71.89',
    asOfDate: '2024-08-21',
  },
  {
    symbol: 'IBE.MC',
    name: 'Iberdrola',
    currency: 'EUR',
    price: '12.62',
    asOfDate: '2024-08-22',
  },
  {
    symbol: 'NFE',
    name: 'New Fortress Energy',
    currency: 'USD',
    price: '11.72',
    asOfDate: '2026-09-21',
  },
  {
    symbol: 'TISG.MI',
    name: 'The Italian Sea Group',
    currency: 'EUR',
    price: '8.75',
    asOfDate: '2024-08-22',
  },
];

export async function readYfinanceSnapshot(file: File): Promise<YfinanceSuggestion[]> {
  if (file.size > 256 * 1024) {
    throw new Error('Choose a yfinance snapshot no larger than 256 KiB.');
  }
  const text = await file.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The yfinance snapshot must be a JSON file.');
  }
  const result = z.array(suggestionSchema).min(1).safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(
      `Invalid yfinance snapshot at ${issue?.path.join('.') || 'root'}: ${issue?.message}`,
    );
  }
  if (new Set(result.data.map(({ symbol }) => symbol)).size !== result.data.length) {
    throw new Error('Include only one observation per ticker in a yfinance snapshot.');
  }
  return result.data;
}
