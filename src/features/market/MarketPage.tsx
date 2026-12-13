import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Dices,
  Plus,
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
import { formatMoney, minorUnitsToDecimal, parseMinorUnits } from '../../domain/money';
import type { Underlying } from '../../domain/models';
import { latestQuoteMap } from '../../lib/portfolio-view';

function AddUnderlyingDialog({
  view,
  open,
  onClose,
}: {
  view: PortfolioView;
  open: boolean;
  onClose: () => void;
}) {
  const { addUnderlying, busy } = useAppStore();
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('100.00');
  const [volatility, setVolatility] = useState('25');
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a fictional underlying"
      description="The asset, history, volatility, and seed belong only to this portfolio."
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          try {
            const startingPriceCents = parseMinorUnits(price, 'starting price');
            const annualVolatility = Number(volatility) / 100;
            if (!symbol.trim() || !name.trim()) {
              throw new Error('Symbol and descriptive name are required.');
            }
            if (
              !Number.isFinite(annualVolatility) ||
              annualVolatility < 0 ||
              annualVolatility > 5
            ) {
              throw new Error('Volatility must be between 0% and 500%.');
            }
            void addUnderlying({
              portfolioId: view.portfolio.id,
              symbol,
              name,
              startingPriceCents,
              annualVolatility,
            })
              .then(() => onClose())
              .catch(() => undefined);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Invalid asset.');
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Symbol">
            <Input
              autoFocus
              value={symbol}
              onChange={(event) => setSymbol(event.target.value)}
              maxLength={24}
              placeholder="ENERGY"
            />
          </Field>
          <Field label="Starting price (EUR)">
            <Input
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              inputMode="decimal"
            />
          </Field>
        </div>
        <Field label="Name">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            placeholder="Fictional Energy Lab"
          />
        </Field>
        <Field label="Annual volatility (%)">
          <Input
            value={volatility}
            onChange={(event) => setVolatility(event.target.value)}
            inputMode="decimal"
          />
        </Field>
        {error ? (
          <p className="text-sm font-medium text-rose-600" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Add underlying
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
    busy,
    displayMode,
  } = useAppStore();
  const latest = latestQuoteMap(view);
  const initialUnderlying =
    view.underlyings.find((underlying) => underlying.isBenchmark) ??
    view.underlyings[0];
  const [symbol, setSymbol] = useState(initialUnderlying?.symbol ?? '');
  const [manualPrice, setManualPrice] = useState(
    minorUnitsToDecimal(
      initialUnderlying
        ? (latest.get(initialUnderlying.symbol)?.priceCents ??
            initialUnderlying.startingPriceCents)
        : 0,
    ).toFixed(2),
  );
  const [volatility, setVolatility] = useState(
    String((initialUnderlying?.annualVolatility ?? 0.25) * 100),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const underlying = view.underlyings.find((candidate) => candidate.symbol === symbol);
  const quote = latest.get(symbol);
  const history = view.quotes
    .filter((candidate) => candidate.symbol === symbol)
    .map((candidate) => ({
      date: candidate.date.slice(5),
      price: minorUnitsToDecimal(candidate.priceCents),
    }));
  const sandbox = view.portfolio.timeMode === 'sandbox';
  const active = view.portfolio.status === 'active';

  const selectUnderlying = (next: Underlying) => {
    const current = latest.get(next.symbol);
    setSymbol(next.symbol);
    setManualPrice(
      minorUnitsToDecimal(current?.priceCents ?? next.startingPriceCents).toFixed(2),
    );
    setVolatility(String(next.annualVolatility * 100));
  };

  const updatePrice = (priceCents: number) => {
    if (!underlying) {
      return;
    }
    setManualPrice(minorUnitsToDecimal(priceCents).toFixed(2));
    void setUnderlyingPrice({
      portfolioId: view.portfolio.id,
      symbol: underlying.symbol,
      priceCents,
    });
  };

  if (!underlying || !quote) {
    return (
      <EmptyState
        title="No market quote is available"
        description="Add a fictional underlying to begin this portfolio's market."
        action={<Button onClick={() => setAddOpen(true)}>Add underlying</Button>}
      />
    );
  }

  return (
    <>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(19rem,0.65fr)]">
        <div className="space-y-5">
          <Card>
            <CardHeading
              title="Underlying history"
              description={`${underlying.symbol} · ${quote.source} quote · ${view.portfolio.simulationDate}`}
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
                      {candidate.symbol} — {candidate.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="rounded-xl bg-[var(--surface-2)] px-4 py-3 sm:text-right">
                <p className="text-xs text-[var(--muted)]">Current price</p>
                <p className="mt-1 text-xl font-black">
                  {formatMoney(quote.priceCents)}
                </p>
              </div>
            </div>
            <div className="h-80" aria-label={`${symbol} market history chart`}>
              <ResponsiveContainer>
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <Tooltip
                    formatter={(value) => `EUR ${Number(value ?? 0).toFixed(2)}`}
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
                  ? 'Advance this portfolio seed and date deterministically.'
                  : 'Calendar portfolios catch up automatically from local date history when opened.'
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
            {!sandbox ? (
              <p className="mt-4 text-sm text-[var(--muted)]">
                Manual time controls are disabled to keep calendar history reproducible
                and separate from sandbox experiments.
              </p>
            ) : null}
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeading
              title="Manual price"
              description={
                sandbox
                  ? 'Replace this simulation day fictional quote without changing another date.'
                  : 'Create a sandbox experiment to use manual price scenarios.'
              }
            />
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                try {
                  const priceCents = parseMinorUnits(manualPrice, 'underlying price');
                  if (priceCents <= 0) {
                    throw new Error('Price must be positive.');
                  }
                  setValidationError(null);
                  updatePrice(priceCents);
                } catch (cause) {
                  setValidationError(
                    cause instanceof Error ? cause.message : 'Invalid price.',
                  );
                }
              }}
            >
              <Field label="Price (EUR)">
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
                    updatePrice(Math.max(1, Math.round(quote.priceCents * 0.95)))
                  }
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  -5%
                </Button>
                <Button
                  variant="secondary"
                  disabled={!sandbox || !active || busy}
                  onClick={() => updatePrice(Math.round(quote.priceCents * 1.05))}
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
                Apply manual price
              </Button>
              {validationError ? (
                <p className="text-sm text-rose-600" role="alert">
                  {validationError}
                </p>
              ) : null}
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
                );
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
                Update volatility
              </Button>
            </form>
          </Card>

          <EducationNote
            title="Geometric Brownian motion"
            beginner="Each advance creates a fictional daily move from the current price and the asset's volatility. The same saved seed recreates the same path."
            advanced="The model uses log returns with zero drift, ACT/365, and a persisted xorshift32 random state. Existing quote dates are reused rather than silently regenerated."
            mode={displayMode}
          />
        </div>
      </div>

      <Card>
        <CardHeading
          title="Portfolio-local underlyings"
          description="All assets and quote histories are scoped to this experiment."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {view.underlyings.map((candidate) => {
            const candidateQuote = latest.get(candidate.symbol);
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
                  <Dices className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                </div>
                <p className="mt-1 text-sm text-[var(--muted)]">{candidate.name}</p>
                <p className="mt-3 text-lg font-bold">
                  {candidateQuote ? formatMoney(candidateQuote.priceCents) : 'No quote'}
                </p>
                <p className="text-xs text-[var(--muted)]">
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
          eyebrow="Market simulator"
          title="Deterministic fictional prices"
          description="Create an experiment to get portfolio-local underlyings, quote history, RNG state, and clock controls."
        />
        <EmptyState
          title="No market is selected"
          description="Create or select a portfolio from Dashboard."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={`${view.portfolio.timeMode} market`}
        title="Market lab"
        description="Manipulate fictional prices, volatility, and time without market-data APIs. Every change remains inside this experiment."
      />
      <MarketWorkspace key={view.portfolio.id} view={view} />
    </>
  );
}
