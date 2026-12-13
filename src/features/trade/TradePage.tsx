import { ShieldAlert, ShoppingCart } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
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
import { MAX_OPTION_QUANTITY } from '../../domain/constants';
import { daysBetween } from '../../domain/dates';
import {
  formatMoney,
  minorUnitsToDecimal,
  parseMinorUnits,
  safeAdd,
  safeMultiply,
} from '../../domain/money';
import type { OptionContract, OptionType } from '../../domain/models';
import { availableExpirationDates, createContractId } from '../../domain/options/chain';
import { payoffAtExpiration, priceContract } from '../../domain/options/pricing';
import { latestQuoteMap } from '../../lib/portfolio-view';

function readContractState(state: unknown): OptionContract | undefined {
  if (typeof state !== 'object' || state === null || !('contract' in state)) {
    return undefined;
  }
  const contract = state.contract;
  if (typeof contract !== 'object' || contract === null) {
    return undefined;
  }
  if (
    !('id' in contract) ||
    typeof contract.id !== 'string' ||
    !('underlyingSymbol' in contract) ||
    typeof contract.underlyingSymbol !== 'string' ||
    !('optionType' in contract) ||
    (contract.optionType !== 'CALL' && contract.optionType !== 'PUT') ||
    !('strikeCents' in contract) ||
    typeof contract.strikeCents !== 'number' ||
    !('expirationDate' in contract) ||
    typeof contract.expirationDate !== 'string' ||
    !('multiplier' in contract) ||
    typeof contract.multiplier !== 'number' ||
    !('currency' in contract) ||
    (contract.currency !== 'EUR' && contract.currency !== 'USD')
  ) {
    return undefined;
  }
  return {
    id: contract.id,
    underlyingSymbol: contract.underlyingSymbol,
    optionType: contract.optionType,
    strikeCents: contract.strikeCents,
    expirationDate: contract.expirationDate,
    multiplier: contract.multiplier,
    currency: contract.currency,
  };
}

function TradeForm({
  view,
  draft,
}: {
  view: PortfolioView;
  draft?: OptionContract | undefined;
}) {
  const { buy, displayMode, busy } = useAppStore();
  const navigate = useNavigate();
  const latest = latestQuoteMap(view);
  const draftForPortfolio =
    draft?.currency === view.portfolio.currency &&
    view.underlyings.some((underlying) => underlying.symbol === draft.underlyingSymbol)
      ? draft
      : undefined;
  const firstUnderlying = view.underlyings[0];
  const initialUnderlying =
    draftForPortfolio?.underlyingSymbol ?? firstUnderlying?.symbol ?? '';
  const initialPrice =
    latest.get(initialUnderlying)?.priceCents ??
    firstUnderlying?.startingPriceCents ??
    10_000;
  const expirations = availableExpirationDates(
    view.portfolio.simulationDate,
    view.portfolio.endDate,
  );
  const [symbol, setSymbol] = useState(initialUnderlying);
  const [optionType, setOptionType] = useState<OptionType>(
    draftForPortfolio?.optionType ?? 'CALL',
  );
  const [expirationDate, setExpirationDate] = useState(
    draftForPortfolio?.expirationDate ?? expirations[0] ?? view.portfolio.endDate,
  );
  const [strike, setStrike] = useState(
    minorUnitsToDecimal(draftForPortfolio?.strikeCents ?? initialPrice).toFixed(2),
  );
  const [quantity, setQuantity] = useState('1');
  const [manualPremium, setManualPremium] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const quote = latest.get(symbol);
  const manualObservation = quote?.provenance === 'user-observation';
  const staleDays = manualObservation
    ? Math.max(0, daysBetween(quote.date, view.portfolio.simulationDate))
    : 0;
  const {
    contractMultiplier,
    currency,
    simulationDate,
    pricingAssumptions: { riskFreeRate, dividendYield, dayCountDays },
  } = view.portfolio;
  const quotePriceCents = quote?.priceCents;
  const quoteAnnualVolatility = quote?.annualVolatility;
  const calculation = useMemo(() => {
    try {
      const strikeCents = parseMinorUnits(strike, 'strike');
      const contract: OptionContract = {
        id: createContractId(
          symbol,
          optionType,
          strikeCents,
          expirationDate,
          contractMultiplier,
        ),
        underlyingSymbol: symbol,
        optionType,
        strikeCents,
        expirationDate,
        multiplier: contractMultiplier,
        currency,
      };
      const contractCount = Number(quantity);
      if (
        quotePriceCents === undefined ||
        quoteAnnualVolatility === undefined ||
        !Number.isSafeInteger(contractCount) ||
        contractCount < 1
      ) {
        return null;
      }
      return {
        contract,
        quantity: contractCount,
        pricing: priceContract(
          contract,
          quotePriceCents,
          simulationDate,
          {
            annualVolatility: quoteAnnualVolatility,
            riskFreeRate,
            dividendYield,
            dayCountDays,
          },
          contractCount,
        ),
      };
    } catch {
      return null;
    }
  }, [
    contractMultiplier,
    currency,
    dayCountDays,
    dividendYield,
    expirationDate,
    optionType,
    quantity,
    quoteAnnualVolatility,
    quotePriceCents,
    riskFreeRate,
    simulationDate,
    strike,
    symbol,
  ]);

  const manualPremiumCents = useMemo(() => {
    if (!manualPremium.trim()) {
      return undefined;
    }
    try {
      return parseMinorUnits(manualPremium, 'execution premium');
    } catch {
      return null;
    }
  }, [manualPremium]);
  const executionPremiumCents =
    manualPremiumCents ?? calculation?.pricing.premiumPerShareCents ?? null;
  const totalCostCents = useMemo(() => {
    if (!calculation || executionPremiumCents === null) {
      return null;
    }
    try {
      return safeMultiply(
        safeMultiply(executionPremiumCents, calculation.contract.multiplier),
        calculation.quantity,
      );
    } catch {
      return null;
    }
  }, [calculation, executionPremiumCents]);
  const executionRisk = useMemo(() => {
    if (!calculation || executionPremiumCents === null) {
      return null;
    }
    try {
      const breakEvenCents =
        calculation.contract.optionType === 'CALL'
          ? safeAdd(
              calculation.contract.strikeCents,
              executionPremiumCents,
              'call break-even',
            )
          : Math.max(0, calculation.contract.strikeCents - executionPremiumCents);
      const maximumProfitCents =
        calculation.contract.optionType === 'CALL'
          ? null
          : safeMultiply(
              safeMultiply(
                Math.max(0, calculation.contract.strikeCents - executionPremiumCents),
                calculation.contract.multiplier,
                'put maximum profit per contract',
              ),
              calculation.quantity,
              'put maximum profit',
            );
      return { breakEvenCents, maximumProfitCents };
    } catch {
      return null;
    }
  }, [calculation, executionPremiumCents]);
  const payoffCalculation = useMemo(() => {
    if (
      !calculation ||
      executionPremiumCents === null ||
      quotePriceCents === undefined
    ) {
      return { data: [], error: null };
    }
    try {
      return {
        data: Array.from({ length: 31 }, (_, index) => {
          const priceCents = Math.round(quotePriceCents * (0.5 + index * 0.035));
          return {
            price: Number((priceCents / 100).toFixed(2)),
            profitLoss: Number(
              (
                payoffAtExpiration(
                  calculation.contract,
                  priceCents,
                  executionPremiumCents,
                  calculation.quantity,
                ) / 100
              ).toFixed(2),
            ),
          };
        }),
        error: null,
      };
    } catch {
      return {
        data: [],
        error: 'The selected order exceeds the supported payoff range.',
      };
    }
  }, [calculation, executionPremiumCents, quotePriceCents]);
  const payoffData = payoffCalculation.data;

  if (view.underlyings.length === 0 || !quote) {
    return (
      <EmptyState
        title="No priced underlying is available"
        description="Add an underlying in Market before creating a trade."
      />
    );
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.72fr)]">
      <div className="space-y-5">
        <Card>
          <CardHeading
            title="Option order"
            description="Long calls and long puts only. Option premiums are theoretical model values."
          />
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (
                !calculation ||
                manualPremiumCents === null ||
                totalCostCents === null
              ) {
                setValidationError(
                  'Enter a positive strike, whole quantity, and valid premium.',
                );
                return;
              }
              setValidationError(null);
              setConfirmOpen(true);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Underlying">
                <Select
                  value={symbol}
                  onChange={(event) => {
                    const next = event.target.value;
                    const nextPrice =
                      latest.get(next)?.priceCents ??
                      view.underlyings.find((underlying) => underlying.symbol === next)
                        ?.startingPriceCents ??
                      10_000;
                    setSymbol(next);
                    setStrike(minorUnitsToDecimal(nextPrice).toFixed(2));
                  }}
                >
                  {view.underlyings.map((underlying) => (
                    <option key={underlying.id} value={underlying.symbol}>
                      {underlying.symbol} — {underlying.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Option type">
                <Select
                  value={optionType}
                  onChange={(event) => setOptionType(event.target.value as OptionType)}
                >
                  <option value="CALL">Long call</option>
                  <option value="PUT">Long put</option>
                </Select>
              </Field>
              <Field label={`Strike (${view.portfolio.currency})`}>
                <Input
                  value={strike}
                  onChange={(event) => setStrike(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
              <Field label="Expiration">
                <Select
                  value={expirationDate}
                  onChange={(event) => setExpirationDate(event.target.value)}
                >
                  {expirations.map((date) => (
                    <option key={date} value={date}>
                      {date}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Contracts">
                <Input
                  type="number"
                  min="1"
                  max={MAX_OPTION_QUANTITY}
                  step="1"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </Field>
              <Field
                label="Manual execution premium per share (optional)"
                hint="Leave blank to use the theoretical Black-Scholes execution value, not a live quote."
              >
                <Input
                  value={manualPremium}
                  onChange={(event) => setManualPremium(event.target.value)}
                  inputMode="decimal"
                  placeholder={
                    calculation
                      ? minorUnitsToDecimal(
                          calculation.pricing.premiumPerShareCents,
                        ).toFixed(2)
                      : '0.00'
                  }
                />
              </Field>
            </div>
            <Field label="Trade note (optional)">
              <Input
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2_000}
                placeholder="Why this risk is reasonable for this experiment"
              />
            </Field>
            {validationError ? (
              <p className="text-sm font-medium text-rose-600" role="alert">
                {validationError}
              </p>
            ) : null}
            {view.portfolio.status !== 'active' ? (
              <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                Resume the experiment in Settings before trading.
              </div>
            ) : null}
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={
                  busy ||
                  !calculation ||
                  manualPremiumCents === null ||
                  totalCostCents === null ||
                  view.portfolio.status !== 'active'
                }
              >
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                Review order
              </Button>
            </div>
          </form>
        </Card>

        <Card>
          <CardHeading
            title="Expiration payoff"
            description="Profit or loss for this complete order, including all contracts."
          />
          <div className="h-72" aria-label="Option payoff chart">
            {payoffCalculation.error ? (
              <p className="py-24 text-center text-sm text-rose-600" role="alert">
                {payoffCalculation.error}
              </p>
            ) : (
              <ResponsiveContainer>
                <LineChart data={payoffData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis
                    dataKey="price"
                    tick={{ fill: 'var(--muted)', fontSize: 11 }}
                  />
                  <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                  <ReferenceLine y={0} stroke="var(--muted)" />
                  <Tooltip
                    formatter={(value) =>
                      `${view.portfolio.currency} ${Number(value ?? 0).toFixed(2)}`
                    }
                    labelFormatter={(label) =>
                      `Underlying ${view.portfolio.currency} ${Number(label ?? 0)}`
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="profitLoss"
                    stroke="#0f766e"
                    strokeWidth={3}
                    dot={false}
                    name="P&L"
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="space-y-5">
        <Card>
          <CardHeading
            title="Quote and risk"
            description={
              manualObservation
                ? `User-entered stock observation ${quote.date}; option value is theoretical`
                : `Fictional ${quote.source} underlying; option value is theoretical`
            }
          />
          {calculation ? (
            <dl className="space-y-3">
              <div className="flex justify-between gap-4">
                <dt className="text-sm text-[var(--muted)]">Theoretical per share</dt>
                <dd className="font-bold">
                  {formatMoney(
                    calculation.pricing.premiumPerShareCents,
                    view.portfolio.currency,
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-sm text-[var(--muted)]">Execution per share</dt>
                <dd className="font-bold">
                  {executionPremiumCents === null
                    ? 'Invalid'
                    : formatMoney(executionPremiumCents, view.portfolio.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-[var(--border)] pt-3">
                <dt className="font-semibold">Total contract cost</dt>
                <dd className="text-lg font-black text-teal-700">
                  {totalCostCents === null
                    ? 'Invalid'
                    : formatMoney(totalCostCents, view.portfolio.currency)}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="rounded-xl bg-[var(--surface-2)] p-3">
                  <p className="text-xs text-[var(--muted)]">Maximum loss</p>
                  <p className="mt-1 font-bold">
                    {totalCostCents === null
                      ? '—'
                      : formatMoney(totalCostCents, view.portfolio.currency)}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)] p-3">
                  <p className="text-xs text-[var(--muted)]">Break-even</p>
                  <p className="mt-1 font-bold">
                    {executionRisk
                      ? formatMoney(
                          executionRisk.breakEvenCents,
                          view.portfolio.currency,
                        )
                      : 'Invalid'}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                Maximum profit is{' '}
                {executionRisk?.maximumProfitCents === null
                  ? 'uncapped for a call in this educational model'
                  : executionRisk
                    ? `${formatMoney(
                        executionRisk.maximumProfitCents,
                        view.portfolio.currency,
                      )} for this put`
                    : 'invalid for this order'}
                .
              </div>
            </dl>
          ) : (
            <p className="text-sm text-rose-600">Complete the valid option terms.</p>
          )}
          {manualObservation ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              {symbol} uses a user-entered {view.portfolio.currency} observation as of{' '}
              {quote.date}, not live or independently verified.
              {staleDays > 0
                ? ` It is ${staleDays} day${staleDays === 1 ? '' : 's'} older than simulation date ${view.portfolio.simulationDate}.`
                : ''}
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeading
            title="Greeks"
            description="Model sensitivities, not predictions."
          />
          {calculation ? (
            <div className="grid grid-cols-2 gap-3">
              {[
                ['Delta', calculation.pricing.delta],
                ['Gamma', calculation.pricing.gamma],
                ['Theta / year', calculation.pricing.theta],
                ['Vega / 1 vol', calculation.pricing.vega],
                ['Rho / 1 rate', calculation.pricing.rho],
                [
                  'Days to expiry',
                  Math.max(
                    0,
                    daysBetween(view.portfolio.simulationDate, expirationDate),
                  ),
                ],
              ].map(([label, value]) => (
                <div
                  key={String(label)}
                  className="rounded-xl bg-[var(--surface-2)] p-3"
                >
                  <p className="text-xs text-[var(--muted)]">{label}</p>
                  <p className="mt-1 font-bold">
                    {typeof value === 'number' ? value.toFixed(4) : value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </Card>

        <EducationNote
          title={optionType === 'CALL' ? 'What is a long call?' : 'What is a long put?'}
          beginner={
            optionType === 'CALL'
              ? 'A call is a bet that the underlying may rise above the strike before expiration. Your full premium is at risk, but losses cannot exceed that cost.'
              : 'A put is a bet that the underlying may fall below the strike before expiration. Your full premium is at risk, but losses cannot exceed that cost.'
          }
          advanced="This MVP uses Black-Scholes for a European-style educational model. Exercise is simplified cash settlement using intrinsic value; real equity options can have different assignment, dividends, and delivery mechanics."
          mode={displayMode}
        />
      </div>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm paper trade"
        description="This writes one immutable transaction and immediately deducts the virtual premium."
      >
        {calculation && totalCostCents !== null ? (
          <div className="space-y-5">
            <div className="rounded-xl bg-[var(--surface-2)] p-4">
              <p className="font-bold">
                Buy {calculation.quantity} {calculation.contract.underlyingSymbol}{' '}
                {calculation.contract.optionType}
              </p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Strike{' '}
                {formatMoney(calculation.contract.strikeCents, view.portfolio.currency)}{' '}
                · expires {calculation.contract.expirationDate}
              </p>
              <p className="mt-4 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Total contract cost
              </p>
              <p className="mt-1 text-2xl font-black text-teal-700">
                {formatMoney(totalCostCents, view.portfolio.currency)}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {manualPremium.trim()
                  ? 'Manual execution premium'
                  : 'Theoretical model execution premium'}
              </p>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  void buy({
                    portfolioId: view.portfolio.id,
                    contract: calculation.contract,
                    quantity: calculation.quantity,
                    manualPremiumPerShareCents: manualPremiumCents ?? undefined,
                    ...(notes.trim() ? { notes } : {}),
                  })
                    .then(() => {
                      setConfirmOpen(false);
                      void navigate('/portfolio');
                    })
                    .catch(() => undefined);
                }}
              >
                Confirm purchase
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

export function TradePage() {
  const { view } = useAppStore();
  const location = useLocation();
  const draft = readContractState(location.state);

  if (!view) {
    return (
      <>
        <PageHeader
          eyebrow="Trade"
          title="Review an option order"
          description="Create an experiment before opening simulated long-option positions."
        />
        <EmptyState
          title="A portfolio is required"
          description="Create a portfolio from the dashboard, then return to price calls and puts."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Trade simulator"
        title="Buy a long option"
        description="Compare theoretical model and manual execution premiums. Live market quotes and external data feeds are not used."
      />
      <TradeForm
        key={`${view.portfolio.id}:${draft?.id ?? 'new'}`}
        view={view}
        draft={draft}
      />
    </>
  );
}
