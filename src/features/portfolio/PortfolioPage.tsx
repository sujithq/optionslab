import {
  ArrowDownRight,
  ArrowUpRight,
  CircleDollarSign,
  Clock3,
  Eye,
  Scale,
} from 'lucide-react';
import { useState } from 'react';

import type { PortfolioView } from '../../application/services/types';
import { useAppStore } from '../../app/store';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardHeading } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/Feedback';
import { Field, Input } from '../../components/ui/Field';
import { MAX_OPTION_QUANTITY } from '../../domain/constants';
import {
  calculatePortfolioMetrics,
  type PositionValuation,
} from '../../domain/analytics/portfolio';
import { daysBetween } from '../../domain/dates';
import {
  formatMoney,
  formatSignedMoney,
  minorUnitsToDecimal,
  parseMinorUnits,
} from '../../domain/money';
import type { Currency } from '../../domain/models';
import { latestPriceMap, latestVolatilityMap } from '../../lib/portfolio-view';

function PositionActionDialog({
  action,
  view,
  valuation,
  onClose,
}: {
  action: 'sell' | 'exercise';
  view: PortfolioView;
  valuation: PositionValuation;
  onClose: () => void;
}) {
  const { sell, exercise, busy } = useAppStore();
  const [quantity, setQuantity] = useState(String(valuation.position.openQuantity));
  const [premium, setPremium] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const contract = valuation.position.contract;
  const contractCount = Number(quantity);
  const validQuantity =
    Number.isSafeInteger(contractCount) &&
    contractCount >= 1 &&
    contractCount <= MAX_OPTION_QUANTITY &&
    contractCount <= valuation.position.openQuantity;
  const sacrificedTimeValue =
    Math.max(
      0,
      valuation.premiumPerShareCents - valuation.intrinsicValuePerShareCents,
    ) *
    contract.multiplier *
    (validQuantity ? contractCount : 0);

  return (
    <Dialog
      open
      onClose={onClose}
      title={action === 'sell' ? 'Sell to close' : 'Exercise option'}
      description={`${contract.underlyingSymbol} ${contract.optionType} ${formatMoney(
        contract.strikeCents,
        view.portfolio.currency,
      )} · ${valuation.position.openQuantity} open`}
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setValidationError(null);
          if (!validQuantity) {
            setValidationError(
              'Quantity must be a whole number within the open position.',
            );
            return;
          }
          let manualPremium: number | undefined;
          try {
            manualPremium =
              action === 'sell' && premium.trim()
                ? parseMinorUnits(premium, 'execution premium')
                : undefined;
          } catch (error) {
            setValidationError(
              error instanceof Error ? error.message : 'Premium is invalid.',
            );
            return;
          }
          const input = {
            portfolioId: view.portfolio.id,
            contract,
            quantity: contractCount,
            ...(manualPremium !== undefined
              ? { manualPremiumPerShareCents: manualPremium }
              : {}),
          };
          const operation = action === 'sell' ? sell(input) : exercise(input);
          void operation.then(() => onClose()).catch(() => undefined);
        }}
      >
        <Field
          label="Contracts to close"
          hint={`Maximum ${valuation.position.openQuantity}`}
        >
          <Input
            autoFocus
            type="number"
            min="1"
            max={Math.min(MAX_OPTION_QUANTITY, valuation.position.openQuantity)}
            step="1"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </Field>
        {action === 'sell' ? (
          <Field
            label="Manual premium per share (optional)"
            hint={`Blank uses the current theoretical model premium of ${minorUnitsToDecimal(
              valuation.premiumPerShareCents,
            ).toFixed(2)} ${view.portfolio.currency}.`}
          >
            <Input
              value={premium}
              onChange={(event) => setPremium(event.target.value)}
              inputMode="decimal"
              placeholder={minorUnitsToDecimal(valuation.premiumPerShareCents).toFixed(
                2,
              )}
            />
          </Field>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">Educational cash settlement</p>
            <p className="mt-1 leading-6">
              Exercise credits intrinsic value only. You would sacrifice approximately{' '}
              {formatMoney(sacrificedTimeValue, view.portfolio.currency)} of remaining
              model time value for this quantity. Physical delivery is not simulated.
            </p>
          </div>
        )}
        {validationError ? (
          <p className="text-sm font-medium text-rose-600" role="alert">
            {validationError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || view.portfolio.status !== 'active'}>
            {action === 'sell' ? 'Sell contracts' : 'Exercise for cash'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PositionDetailDialog({
  valuation,
  currency,
  onClose,
}: {
  valuation: PositionValuation;
  currency: Currency;
  onClose: () => void;
}) {
  const position = valuation.position;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${position.contract.underlyingSymbol} ${position.contract.optionType}`}
      description={`${position.contract.expirationDate} · strike ${formatMoney(
        position.contract.strikeCents,
        currency,
      )}`}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ['Quantity', String(position.openQuantity)],
          ['Cost basis', formatMoney(position.costBasisCents, currency)],
          ['Current value', formatMoney(valuation.marketValueCents, currency)],
          ['Unrealized P&L', formatSignedMoney(valuation.unrealizedPnlCents, currency)],
          [
            'Intrinsic / share',
            formatMoney(valuation.intrinsicValuePerShareCents, currency),
          ],
          [
            'Time value / share',
            formatMoney(valuation.timeValuePerShareCents, currency),
          ],
          ['Delta', valuation.delta.toFixed(4)],
          ['Gamma', valuation.gamma.toFixed(4)],
          ['Theta', valuation.theta.toFixed(4)],
          ['Vega', valuation.vega.toFixed(4)],
          ['Rho', valuation.rho.toFixed(4)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-[var(--surface-2)] p-3">
            <p className="text-xs text-[var(--muted)]">{label}</p>
            <p className="mt-1 font-bold">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 flex justify-end">
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}

export function PortfolioPage() {
  const { view } = useAppStore();
  const [selected, setSelected] = useState<{
    valuation: PositionValuation;
    action: 'sell' | 'exercise' | 'inspect';
  } | null>(null);

  if (!view) {
    return (
      <>
        <PageHeader
          eyebrow="Portfolio"
          title="Positions and realized trades"
          description="Create an experiment before opening, valuing, selling, or exercising options."
        />
        <EmptyState
          title="No portfolio selected"
          description="Create a portfolio from Dashboard or select an existing experiment."
        />
      </>
    );
  }

  const metrics = calculatePortfolioMetrics(
    view.portfolio,
    view.projection,
    latestPriceMap(view),
    latestVolatilityMap(view),
  );

  return (
    <>
      <PageHeader
        eyebrow="Ledger projection"
        title="Portfolio"
        description="Open quantity is reconstructed from FIFO lots. All cash totals reconcile to the append-only transaction ledger."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Cash',
            value: formatMoney(metrics.cashCents, view.portfolio.currency),
            icon: CircleDollarSign,
          },
          {
            label: 'Open market value',
            value: formatMoney(
              metrics.optionsMarketValueCents,
              view.portfolio.currency,
            ),
            icon: Scale,
          },
          {
            label: 'Unrealized P&L',
            value: formatSignedMoney(
              metrics.unrealizedPnlCents,
              view.portfolio.currency,
            ),
            icon: ArrowUpRight,
          },
          {
            label: 'Realized P&L',
            value: formatSignedMoney(metrics.realizedPnlCents, view.portfolio.currency),
            icon: ArrowDownRight,
          },
        ].map((item) => (
          <Card key={item.label}>
            <item.icon className="h-5 w-5 text-teal-600" aria-hidden="true" />
            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              {item.label}
            </p>
            <p className="mt-2 text-xl font-black">{item.value}</p>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeading
          title="Open positions"
          description={`${metrics.openPositions} distinct contracts · ${metrics.openContracts} contracts`}
        />
        {metrics.valuations.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">
            No open positions. Use Trade or Option chain to buy a long call or put.
          </p>
        ) : (
          <div className="space-y-3">
            {metrics.valuations.map((valuation) => {
              const position = valuation.position;
              const returnPercent =
                position.costBasisCents === 0
                  ? null
                  : (valuation.unrealizedPnlCents / position.costBasisCents) * 100;
              const daysRemaining = Math.max(
                0,
                daysBetween(
                  view.portfolio.simulationDate,
                  position.contract.expirationDate,
                ),
              );
              return (
                <article
                  key={position.id}
                  className="rounded-2xl border border-[var(--border)] p-4"
                >
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                    <div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`rounded-lg px-2 py-1 text-xs font-black ${
                            position.contract.optionType === 'CALL'
                              ? 'bg-teal-100 text-teal-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {position.contract.optionType}
                        </span>
                        <h2 className="text-lg font-black">
                          {position.contract.underlyingSymbol}{' '}
                          {formatMoney(
                            position.contract.strikeCents,
                            view.portfolio.currency,
                          )}
                        </h2>
                      </div>
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        Expires {position.contract.expirationDate} · {daysRemaining}{' '}
                        days · {position.openQuantity} contract
                        {position.openQuantity === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
                      <div>
                        <p className="text-xs text-[var(--muted)]">Entry premium</p>
                        <p className="font-bold">
                          {minorUnitsToDecimal(
                            position.costBasisCents /
                              position.contract.multiplier /
                              position.openQuantity,
                          ).toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--muted)]">Current premium</p>
                        <p className="font-bold">
                          {minorUnitsToDecimal(valuation.premiumPerShareCents).toFixed(
                            2,
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--muted)]">Market value</p>
                        <p className="font-bold">
                          {formatMoney(
                            valuation.marketValueCents,
                            view.portfolio.currency,
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--muted)]">P&amp;L</p>
                        <p
                          className={`font-bold ${
                            valuation.unrealizedPnlCents >= 0
                              ? 'text-emerald-600'
                              : 'text-rose-600'
                          }`}
                        >
                          {formatSignedMoney(
                            valuation.unrealizedPnlCents,
                            view.portfolio.currency,
                          )}{' '}
                          (
                          {returnPercent === null
                            ? 'return unavailable'
                            : `${returnPercent.toFixed(1)}%`}
                          )
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setSelected({ valuation, action: 'inspect' })}
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        Inspect
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={view.portfolio.status !== 'active'}
                        onClick={() => setSelected({ valuation, action: 'sell' })}
                      >
                        Sell
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={view.portfolio.status !== 'active'}
                        onClick={() => setSelected({ valuation, action: 'exercise' })}
                      >
                        Exercise
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeading
            title="Closed trades"
            description="FIFO proceeds, cost basis, and realized P&L."
          />
          {view.projection.closedTrades.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--muted)]">
              No completed trades yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {view.projection.closedTrades
                .slice()
                .sort((left, right) => right.closedAt.localeCompare(left.closedAt))
                .map((trade) => (
                  <div
                    key={trade.transactionId}
                    className="flex items-center justify-between gap-4 py-3"
                  >
                    <div>
                      <p className="font-semibold">
                        {trade.contract.underlyingSymbol} {trade.contract.optionType}
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        {trade.transactionType.toLowerCase().replaceAll('_', ' ')} ·{' '}
                        {trade.closedAt}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`font-bold ${
                          trade.realizedPnlCents >= 0
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                        }`}
                      >
                        {formatSignedMoney(
                          trade.realizedPnlCents,
                          view.portfolio.currency,
                        )}
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        {formatMoney(trade.proceedsCents, view.portfolio.currency)}{' '}
                        proceeds
                      </p>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </Card>
        <Card>
          <CardHeading
            title="Position totals"
            description="Values always reconcile with integer ledger cash."
          />
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-[var(--muted)]">Paid premiums</dt>
              <dd className="font-bold">
                {formatMoney(view.projection.paidPremiumCents, view.portfolio.currency)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--muted)]">Recovered premiums</dt>
              <dd className="font-bold">
                {formatMoney(
                  view.projection.recoveredPremiumCents,
                  view.portfolio.currency,
                )}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--muted)]">Open cost basis</dt>
              <dd className="font-bold">
                {formatMoney(metrics.investedPremiumCents, view.portfolio.currency)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-[var(--border)] pt-3">
              <dt className="font-semibold">Ledger sequence</dt>
              <dd className="font-bold">{view.projection.lastSequence}</dd>
            </div>
            <div className="flex gap-2 rounded-xl bg-[var(--surface-2)] p-3 text-xs text-[var(--muted)]">
              <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Prices and Greeks are theoretical at simulation date{' '}
              {view.portfolio.simulationDate}. Manual stock observations are
              user-entered, not live or verified.
            </div>
          </dl>
        </Card>
      </div>

      {selected?.action === 'inspect' ? (
        <PositionDetailDialog
          valuation={selected.valuation}
          currency={view.portfolio.currency}
          onClose={() => setSelected(null)}
        />
      ) : null}
      {selected && selected.action !== 'inspect' ? (
        <PositionActionDialog
          action={selected.action}
          view={view}
          valuation={selected.valuation}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </>
  );
}
