import { useState } from 'react';

import { useAppStore } from '../app/store';
import { isSupportedCurrency, SUPPORTED_CURRENCIES } from '../domain/constants';
import { parseMinorUnits } from '../domain/money';
import type { Currency } from '../domain/models';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { Field, Input, Select } from './ui/Field';

export function CreatePortfolioDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { createPortfolio, busy } = useAppStore();
  const [name, setName] = useState('');
  const [capital, setCapital] = useState('10000.00');
  const [duration, setDuration] = useState('3');
  const [currency, setCurrency] = useState<Currency>('EUR');
  const [timeMode, setTimeMode] = useState<'calendar' | 'sandbox'>('calendar');
  const [fieldError, setFieldError] = useState<string | null>(null);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create a paper-trading experiment"
      description="Every experiment gets its own cash, ledger, market history, clock, and journal."
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setFieldError(null);
          try {
            if (!name.trim()) {
              throw new Error('Enter an experiment name.');
            }
            void createPortfolio({
              name,
              timeMode,
              startingCapitalCents: parseMinorUnits(capital),
              durationMonths: Number(duration),
              currency,
            }).then(() => onClose());
          } catch (error) {
            setFieldError(
              error instanceof Error ? error.message : 'The form is invalid.',
            );
          }
        }}
      >
        <Field label="Experiment name">
          <Input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Three-month learning lab"
            maxLength={120}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Starting capital (${currency})`}>
            <Input
              value={capital}
              onChange={(event) => setCapital(event.target.value)}
              inputMode="decimal"
            />
          </Field>
          <Field label="Portfolio currency">
            <Select
              value={currency}
              onChange={(event) => {
                if (isSupportedCurrency(event.target.value)) {
                  setCurrency(event.target.value);
                }
              }}
            >
              {SUPPORTED_CURRENCIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Duration (months)">
            <Input
              type="number"
              min="1"
              max="24"
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
            />
          </Field>
        </div>
        <Field
          label="Time mode"
          hint="Calendar follows real dates. Sandbox advances only when you choose."
        >
          <Select
            value={timeMode}
            onChange={(event) =>
              setTimeMode(event.target.value as 'calendar' | 'sandbox')
            }
          >
            <option value="calendar">Calendar experiment</option>
            <option value="sandbox">Sandbox experiment</option>
          </Select>
        </Field>
        {fieldError ? (
          <p className="text-sm font-medium text-rose-600" role="alert">
            {fieldError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Creating...' : 'Create experiment'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
