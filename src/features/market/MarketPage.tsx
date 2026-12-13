import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Dices,
  Info,
  Plus,
  UserRound,
  Waves,
} from 'lucide-react';
import { useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type { PortfolioView } from '../../application/services/types';
import { useAppStore } from '../../app/store';
import { EducationNote } from '../../components/EducationNote';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardHeading } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/Feedback';
import { Field, Input, Select } from '../../components/ui/Field';
import { isSupportedCurrency, SUPPORTED_CURRENCIES } from '../../domain/constants';
import { daysBetween } from '../../domain/dates';
import { compareMarketQuotes } from '../../domain/market/quotes';
import { formatMoney, minorUnitsToDecimal, parseMinorUnits } from '../../domain/money';
import type { Currency, Underlying, UnderlyingSource } from '../../domain/models';
import { latestQuoteMap } from '../../lib/portfolio-view';
import { YfinanceTickerPicker } from './YfinanceTickerPicker';

function AddUnderlyingDialog({
  view,
  open,
  onClose,
}: {
  view: PortfolioView;
  open: boolean;
  onClose: () => void;
}) {
  const { addUnderlying, addManualUnderlying, busy } = useAppStore();
  const [source, setSource] = useState<UnderlyingSource | 'yfinance'>('manual');
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('100.00');
  const [volatility, setVolatility] = useState('25');
  const [currency, setCurrency] = useState<Currency>(view.portfolio.currency);
  const [asOfDate, setAsOfDate] = useState(view.portfolio.simulationDate);
  const [error, setError] = useState<string | null>(null);
  const currencyMismatch = source === 'manual' && currency !== view.portfolio.currency;

  if (source === 'yfinance') {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        title="Choose a yfinance ticker"
        description="Use a dated, offline price suggestion. You can edit every field before adding the stock."
      >
        <YfinanceTickerPicker
          view={view}
          onBack={() => setSource('manual')}
          onChoose={(suggestion) => {
            setSymbol(suggestion.symbol);
            setName(suggestion.name);
            setCurrency(suggestion.currency);
            setPrice(suggestion.price);
            setAsOfDate(suggestion.asOfDate);
            setError(null);
            setSource('manual');
          }}
        />
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        source === 'manual' ? 'Add an observed stock' : 'Add a fictional underlying'
      }
      description={
        source === 'manual'
          ? 'Record a user-provided stock observation. OptionsLab does not fetch or verify this value.'
          : 'Create a fictional asset that continues through the deterministic local simulation.'
      }
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          try {
            const priceCents =
              source === 'manual'
                ? parseMinorUnits(price, 'observed price')
                : parseMinorUnits(price, 'starting price');
            const annualVolatility = Number(volatility) / 100;
            if (!symbol.trim() || !name.trim()) {
              throw new Error('Ticker and company or display name are required.');
            }
            if (
              !Number.isFinite(annualVolatility) ||
              annualVolatility < 0 ||
              annualVolatility > 5
            ) {
              throw new Error('Volatility must be between 0% and 500%.');
            }
            const operation =
              source === 'manual'
                ? addManualUnderlying({
                    portfolioId: view.portfolio.id,
                    symbol,
                    name,
                    currency,
                    priceCents,
                    annualVolatility,
                    asOfDate,
                  })
                : addUnderlying({
                    portfolioId: view.portfolio.id,
                    symbol,
                    name,
                    startingPriceCents: priceCents,
                    annualVolatility,
                  });
            void operation.then(onClose).catch((cause: unknown) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : 'The asset could not be saved.',
              );
            });
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Invalid asset.');
          }
        }}
      >
        <Field
          label="Data source"
          hint="Manual observations do not join the deterministic price simulation."
        >
          <Select
            value={source}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'simulated' || value === 'manual' || value === 'yfinance') {
                setSource(value);
              }
            }}
          >
            <option value="manual">User-entered stock observation</option>
            <option value="yfinance">yfinance ticker suggestion (offline)</option>
            <option value="simulated">Fictional simulated asset</option>
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={source === 'manual' ? 'Ticker' : 'Symbol'}>
            <Input
              autoFocus
              value={symbol}
              onChange={(event) => setSymbol(event.target.value)}
              maxLength={24}
              placeholder={source === 'manual' ? 'AAPL' : 'ENERGY'}
            />
          </Field>
          <Field
            label={`Price (${source === 'manual' ? currency : view.portfolio.currency})`}
          >
            <Input
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              inputMode="decimal"
            />
          </Field>
        </div>
        <Field label={source === 'manual' ? 'Company name' : 'Display name'}>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            placeholder={source === 'manual' ? 'Apple Inc.' : 'Fictional Energy Lab'}
          />
        </Field>
        {source === 'manual' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Quote currency">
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
            <Field label="Observation date">
              <Input
                type="date"
                value={asOfDate}
                max={view.portfolio.simulationDate}
                onChange={(event) => setAsOfDate(event.target.value)}
              />
            </Field>
          </div>
        ) : null}
        <Field label="Model annual volatility (%)">
          <Input
            value={volatility}
            onChange={(event) => setVolatility(event.target.value)}
            inputMode="decimal"
          />
        </Field>
        {currencyMismatch ? (
          <p className="text-sm font-medium text-amber-700" role="alert">
            This portfolio uses {view.portfolio.currency}. Select that currency or
            create a {currency} portfolio; OptionsLab does not convert exchange rates.
          </p>
        ) : null}
        <div className="flex gap-3 rounded-xl bg-[var(--surface-2)] p-3 text-xs leading-5 text-[var(--muted)]">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          {source === 'manual'
            ? 'The stock observation is user-entered, not live, independently verified, or an exchange quote. Option premiums remain model-generated.'
            : 'Fictional prices and model volatility remain local to this portfolio.'}
        </div>
        {error ? (
          <p className="text-sm font-medium text-rose-600" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || currencyMismatch}>
            {source === 'manual' ? 'Add observed stock' : 'Add fictional asset'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MarketWorkspace({ view }: { view: PortfolioView }) {
  const {
    advanceSandbox,
    advanceSandboxMonth,
    setUnderlyingPrice,
    setUnderlyingVolatility,
    recordManualObservation,
    busy,
    displayMode,
  } = useAppStore();
  const latest = latestQuoteMap(view);
  const initialUnderlying =
    view.underlyings.find((underlying) => underlying.isBenchmark) ??
    view.underlyings[0];
  const [symbol, setSymbol] = useState(initialUnderlying?.symbol ?? '');
  const initialQuote = initialUnderlying
    ? latest.get(initialUnderlying.symbol)
    : undefined;
  const [manualPrice, setManualPrice] = useState(
    minorUnitsToDecimal(
      initialQuote?.priceCents ?? initialUnderlying?.startingPriceCents ?? 0,
    ).toFixed(2),
  );
  const [volatility, setVolatility] = useState(
    String((initialUnderlying?.annualVolatility ?? 0.25) * 100),
  );
  const [companyName, setCompanyName] = useState(initialUnderlying?.name ?? '');
  const [observationDate, setObservationDate] = useState(
    initialQuote?.date ?? view.portfolio.simulationDate,
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const underlying = view.underlyings.find((candidate) => candidate.symbol === symbol);
  const quote = latest.get(symbol);
  const history = view.quotes
    .filter((candidate) => candidate.symbol === symbol)
    .slice()
    .sort(compareMarketQuotes)
    .map((candidate) => ({
      date: candidate.date.slice(5),
      price: minorUnitsToDecimal(candidate.priceCents),
    }));
  const sandbox = view.portfolio.timeMode === 'sandbox';
  const active = view.portfolio.status === 'active';
  const manualSource = underlying?.source === 'manual';
  const staleDays =
    manualSource && quote
      ? Math.max(0, daysBetween(quote.date, view.portfolio.simulationDate))
      : 0;

  const selectUnderlying = (next: Underlying) => {
    const current = latest.get(next.symbol);
    setSymbol(next.symbol);
    setManualPrice(
      minorUnitsToDecimal(current?.priceCents ?? next.startingPriceCents).toFixed(2),
    );
    setVolatility(String(next.annualVolatility * 100));
    setCompanyName(next.name);
    setObservationDate(current?.date ?? view.portfolio.simulationDate);
    setValidationError(null);
  };

  const updateScenarioPrice = (priceCents: number) => {
    if (!underlying) {
      return;
    }
    setManualPrice(minorUnitsToDecimal(priceCents).toFixed(2));
    void setUnderlyingPrice({
      portfolioId: view.portfolio.id,
      symbol: underlying.symbol,
      priceCents,
    }).catch(() => undefined);
  };

  if (!underlying || !quote) {
    return (
      <>
        <EmptyState
          title="No market quote is available"
          description="Add a user-observed stock or fictional underlying to begin."
          action={<Button onClick={() => setAddOpen(true)}>Add asset</Button>}
        />
        <AddUnderlyingDialog
          view={view}
          open={addOpen}
          onClose={() => setAddOpen(false)}
        />
      </>
    );
  }

  return (
    <>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(19rem,0.65fr)]">
        <div className="space-y-5">
          <Card>
            <CardHeading
              title="Underlying history"
              description={
                manualSource
                  ? `${underlying.symbol} · user-entered observation history · not live`
                  : `${underlying.symbol} · fictional local simulation history`
              }
              action={
                <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add asset
                </Button>
              }
            />
            <div className="mb-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Underlying">
                <Select
                  value={symbol}
                  onChange={(event) => {
                    const next = view.underlyings.find(
                      (candidate) => candidate.symbol === event.target.value,
                    );
                    if (next) {
                      selectUnderlying(next);
                    }
                  }}
                >
                  {view.underlyings.map((candidate) => (
                    <option key={candidate.id} value={candidate.symbol}>
                      {candidate.symbol} - {candidate.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="rounded-xl bg-[var(--surface-2)] px-4 py-3 sm:text-right">
                <p className="text-xs text-[var(--muted)]">
                  {manualSource ? 'Latest observation' : 'Current model price'}
                </p>
                <p className="mt-1 text-xl font-black">
                  {formatMoney(quote.priceCents, view.portfolio.currency)}
                </p>
                <p className="mt-1 text-xs text-[var(--muted)]">As of {quote.date}</p>
              </div>
            </div>
            {manualSource ? (
              <div
                className={`mb-4 flex gap-3 rounded-xl border p-3 text-sm ${
                  staleDays > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-950'
                    : 'border-teal-200 bg-teal-50/60 text-teal-950'
                }`}
              >
                {staleDays > 0 ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <p>
                  User-entered {underlying.currency} observation as of {quote.date}; it
                  is not live or independently verified.
                  {staleDays > 0
                    ? ` It is ${staleDays} day${staleDays === 1 ? '' : 's'} older than simulation date ${view.portfolio.simulationDate}.`
                    : ` Simulation date is ${view.portfolio.simulationDate}.`}
                </p>
              </div>
            ) : null}
            <div className="h-80" aria-label={`${symbol} market history chart`}>
              <ResponsiveContainer>
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <Tooltip
                    formatter={(value) =>
                      `${view.portfolio.currency} ${Number(value ?? 0).toFixed(2)}`
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="price"
                    stroke="#0f766e"
                    strokeWidth={3}
                    dot={{ r: 2 }}
                    name={symbol}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card>
            <CardHeading
              title="Simulation clock"
              description={
                sandbox
                  ? 'Advance fictional assets deterministically. Manual observations remain at their latest as-of date.'
                  : 'Calendar portfolios catch up automatically through local simulation dates.'
              }
            />
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={!sandbox || !active || busy}
                onClick={() => {
                  void advanceSandbox(view.portfolio.id, 1);
                }}
              >
                +1 day
              </Button>
              <Button
                variant="secondary"
                disabled={!sandbox || !active || busy}
                onClick={() => {
                  void advanceSandbox(view.portfolio.id, 7);
                }}
              >
                +1 week
              </Button>
              <Button
                variant="secondary"
                disabled={!sandbox || !active || busy}
                onClick={() => {
                  void advanceSandboxMonth(view.portfolio.id);
                }}
              >
                +1 month
              </Button>
              <div className="ml-auto flex items-center gap-2 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm">
                <CalendarClock className="h-4 w-4 text-teal-600" aria-hidden="true" />
                <span className="font-semibold">{view.portfolio.simulationDate}</span>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          {manualSource ? (
            <Card>
              <CardHeading
                title="Record stock observation"
                description="Append a new user-entered price and model-volatility assumption."
              />
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  try {
                    const priceCents = parseMinorUnits(
                      manualPrice,
                      'observed stock price',
                    );
                    const annualVolatility = Number(volatility) / 100;
                    if (
                      !companyName.trim() ||
                      !Number.isFinite(annualVolatility) ||
                      annualVolatility < 0 ||
                      annualVolatility > 5
                    ) {
                      throw new Error(
                        'Company name and volatility from 0% to 500% are required.',
                      );
                    }
                    setValidationError(null);
                    void recordManualObservation({
                      portfolioId: view.portfolio.id,
                      symbol: underlying.symbol,
                      name: companyName,
                      currency: underlying.currency,
                      priceCents,
                      annualVolatility,
                      asOfDate: observationDate,
                    })
                      .then(() => {
                        setValidationError(
                          'Observation appended locally. It is not live or verified.',
                        );
                      })
                      .catch((cause: unknown) => {
                        setValidationError(
                          cause instanceof Error
                            ? cause.message
                            : 'The observation could not be saved.',
                        );
                      });
                  } catch (cause) {
                    setValidationError(
                      cause instanceof Error ? cause.message : 'Invalid observation.',
                    );
                  }
                }}
              >
                <Field label="Company name">
                  <Input
                    value={companyName}
                    onChange={(event) => setCompanyName(event.target.value)}
                    maxLength={120}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                  <Field label="Observation date">
                    <Input
                      type="date"
                      value={observationDate}
                      max={view.portfolio.simulationDate}
                      onChange={(event) => setObservationDate(event.target.value)}
                    />
                  </Field>
                  <Field label={`Observed price (${underlying.currency})`}>
                    <Input
                      value={manualPrice}
                      onChange={(event) => setManualPrice(event.target.value)}
                      inputMode="decimal"
                    />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                  <Field label="Quote currency">
                    <Input value={underlying.currency} disabled />
                  </Field>
                  <Field label="Model volatility (%)">
                    <Input
                      value={volatility}
                      onChange={(event) => setVolatility(event.target.value)}
                      inputMode="decimal"
                    />
                  </Field>
                </div>
                <Button type="submit" className="w-full" disabled={!active || busy}>
                  Append observation
                </Button>
                {validationError ? (
                  <p
                    className={
                      validationError.startsWith('Observation appended')
                        ? 'text-sm text-teal-700'
                        : 'text-sm text-rose-600'
                    }
                    role="status"
                  >
                    {validationError}
                  </p>
                ) : null}
              </form>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeading
                  title="Manual scenario price"
                  description={
                    sandbox
                      ? 'Append a fictional price for this simulation date without overwriting prior history.'
                      : 'Create a sandbox experiment to override fictional prices.'
                  }
                />
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    try {
                      const priceCents = parseMinorUnits(
                        manualPrice,
                        'fictional underlying price',
                      );
                      if (priceCents <= 0) {
                        throw new Error('Price must be positive.');
                      }
                      setValidationError(null);
                      updateScenarioPrice(priceCents);
                    } catch (cause) {
                      setValidationError(
                        cause instanceof Error ? cause.message : 'Invalid price.',
                      );
                    }
                  }}
                >
                  <Field label={`Price (${view.portfolio.currency})`}>
                    <Input
                      value={manualPrice}
                      onChange={(event) => setManualPrice(event.target.value)}
                      disabled={!sandbox || !active}
                      inputMode="decimal"
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Button
                      variant="secondary"
                      disabled={!sandbox || !active || busy}
                      onClick={() =>
                        updateScenarioPrice(
                          Math.max(1, Math.round(quote.priceCents * 0.95)),
                        )
                      }
                    >
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      -5%
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!sandbox || !active || busy}
                      onClick={() =>
                        updateScenarioPrice(Math.round(quote.priceCents * 1.05))
                      }
                    >
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      +5%
                    </Button>
                  </div>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={!sandbox || !active || busy}
                  >
                    Append scenario price
                  </Button>
                </form>
              </Card>

              <Card>
                <CardHeading
                  title="Model volatility"
                  description="Assumed annual volatility for future simulation and option pricing."
                />
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void setUnderlyingVolatility(
                      view.portfolio.id,
                      underlying.symbol,
                      Number(volatility) / 100,
                    ).catch(() => undefined);
                  }}
                >
                  <Field label="Annual volatility (%)">
                    <Input
                      value={volatility}
                      onChange={(event) => setVolatility(event.target.value)}
                      inputMode="decimal"
                    />
                  </Field>
                  <Button
                    type="submit"
                    variant="secondary"
                    className="w-full"
                    disabled={!active || busy}
                  >
                    <Waves className="h-4 w-4" aria-hidden="true" />
                    Append volatility change
                  </Button>
                </form>
              </Card>
            </>
          )}

          <EducationNote
            title={manualSource ? 'Observed stock data' : 'Geometric Brownian motion'}
            beginner={
              manualSource
                ? 'Enter stock prices you obtained yourself. OptionsLab stores the date and currency, but does not fetch, verify, or update them.'
                : "Each fictional advance creates a daily move from the current price and the asset's volatility. The same saved seed recreates the same path."
            }
            advanced={
              manualSource
                ? 'Manual observations drive valuation at the latest as-of date on or before simulation time. They are not live market quotes, and option premiums remain Black-Scholes model outputs.'
                : 'The fictional model uses log returns with zero drift, ACT/365, and a persisted xorshift32 random state. Existing quote dates are retained and never regenerated.'
            }
            mode={displayMode}
          />
        </div>
      </div>

      <Card>
        <CardHeading
          title="Portfolio-local underlyings"
          description="Fictional simulation and user-entered observations stay isolated by experiment."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {view.underlyings.map((candidate) => {
            const candidateQuote = latest.get(candidate.symbol);
            const candidateStaleDays = candidateQuote
              ? Math.max(
                  0,
                  daysBetween(candidateQuote.date, view.portfolio.simulationDate),
                )
              : 0;
            return (
              <button
                type="button"
                key={candidate.id}
                onClick={() => selectUnderlying(candidate)}
                className={`rounded-xl border p-4 text-left transition ${
                  candidate.symbol === symbol
                    ? 'border-teal-500 bg-teal-50/60'
                    : 'border-[var(--border)] hover:bg-[var(--surface-2)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-black">{candidate.symbol}</span>
                  {candidate.source === 'manual' ? (
                    <UserRound
                      className="h-4 w-4 text-[var(--muted)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Dices className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                  )}
                </div>
                <p className="mt-1 text-sm text-[var(--muted)]">{candidate.name}</p>
                <p className="mt-3 text-lg font-bold">
                  {candidateQuote
                    ? formatMoney(candidateQuote.priceCents, candidate.currency)
                    : 'No quote'}
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {candidate.source === 'manual'
                    ? `User-entered · ${candidateQuote?.date ?? 'no date'}${
                        candidateStaleDays > 0 ? ` · ${candidateStaleDays}d stale` : ''
                      }`
                    : 'Fictional simulated source'}
                </p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {(candidate.annualVolatility * 100).toFixed(0)}% model volatility
                </p>
              </button>
            );
          })}
        </div>
      </Card>

      <AddUnderlyingDialog
        view={view}
        open={addOpen}
        onClose={() => setAddOpen(false)}
      />
    </>
  );
}

export function MarketPage() {
  const { view } = useAppStore();

  if (!view) {
    return (
      <>
        <PageHeader
          eyebrow="Market data lab"
          title="Fictional or user-entered stock data"
          description="Create an experiment to use deterministic fictional underlyings or append manually entered real-world observations."
        />
        <EmptyState
          title="No market is selected"
          description="Create or select a portfolio from Dashboard. No external market-data calls are used."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={`${view.portfolio.timeMode} ${view.portfolio.currency} market`}
        title="Market lab"
        description="Use local simulation or your own dated stock observations. Manual data is unverified, not live, and never FX-converted."
      />
      <MarketWorkspace key={view.portfolio.id} view={view} />
    </>
  );
}
