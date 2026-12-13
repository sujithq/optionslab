import { useState } from 'react';

import type { PortfolioView } from '../../application/services/types';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Field';
import {
  bundledYfinanceSuggestions,
  readYfinanceSnapshot,
  type YfinanceSuggestion,
} from '../../infrastructure/market-data/yfinance-suggestions';

export function YfinanceTickerPicker({
  view,
  onChoose,
  onBack,
}: {
  view: PortfolioView;
  onChoose: (suggestion: YfinanceSuggestion) => void;
  onBack: () => void;
}) {
  const [catalog, setCatalog] = useState(bundledYfinanceSuggestions);
  const [symbol, setSymbol] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { currency, simulationDate } = view.portfolio;
  const suggestions = catalog.filter(
    (item) =>
      item.currency === currency &&
      item.asOfDate <= simulationDate &&
      !view.underlyings.some((asset) => asset.symbol === item.symbol),
  );
  const selected = suggestions.find((item) => item.symbol === symbol);

  async function loadSnapshot(file: File) {
    setLoading(true);
    setError(null);
    setSymbol('');
    try {
      setCatalog(await readYfinanceSnapshot(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the snapshot.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <Field
        label="Suggested ticker"
        hint={`Only new ${currency} tickers dated on or before ${simulationDate} are shown.`}
      >
        <Select
          value={symbol}
          onChange={(event) => setSymbol(event.target.value)}
          disabled={loading}
        >
          <option value="">Choose a ticker</option>
          {suggestions.map((item) => (
            <option key={item.symbol} value={item.symbol}>
              {item.symbol} - {item.name} ({item.currency} {item.price}, {item.asOfDate}
              )
            </option>
          ))}
        </Select>
      </Field>
      {suggestions.length === 0 && (
        <p role="status">
          No matching suggestions. Load another snapshot or enter a stock manually.
        </p>
      )}
      <Field
        label="Load your yfinance snapshot (optional)"
        hint="Use a local JSON file instead of the bundled historical examples. Loading a file does not add any assets."
      >
        <Input
          type="file"
          accept=".json,application/json"
          disabled={loading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void loadSnapshot(file);
          }}
        />
      </Field>
      {error && (
        <p className="text-sm text-rose-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={onBack}>
          Manual entry
        </Button>
        <Button
          disabled={!selected || loading}
          onClick={() => selected && onChoose(selected)}
        >
          Use suggestion
        </Button>
      </div>
    </div>
  );
}
