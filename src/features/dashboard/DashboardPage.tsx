import { ArrowUpRight, CalendarDays, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useAppStore } from '../../app/store';
import { CreatePortfolioDialog } from '../../components/CreatePortfolioDialog';
import { EducationNote } from '../../components/EducationNote';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardHeading } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/Feedback';
import { calculatePortfolioMetrics } from '../../domain/analytics/portfolio';
import { daysBetween } from '../../domain/dates';
import {
  formatMoney,
  formatSignedMoney,
  minorUnitsToDecimal,
} from '../../domain/money';
import type { LedgerTransaction } from '../../domain/models';
import {
  latestPriceMap,
  latestVolatilityMap,
  manualObservationQuoteMap,
} from '../../lib/portfolio-view';

function transactionLabel(transaction: LedgerTransaction): string {
  switch (transaction.type) {
    case 'INITIAL_DEPOSIT':
      return 'Initial virtual deposit';
    case 'BUY_TO_OPEN':
      return `Bought ${transaction.quantity} ${transaction.contract.underlyingSymbol} ${transaction.contract.optionType.toLowerCase()}`;
    case 'SELL_TO_CLOSE':
      return `Sold ${transaction.quantity} ${transaction.contract.underlyingSymbol}`;
    case 'EXERCISE':
      return `Exercised ${transaction.contract.underlyingSymbol}`;
    case 'EXPIRATION_SETTLEMENT':
      return `Settled expired ${transaction.contract.underlyingSymbol}`;
  }
}

function DashboardStat({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone?: 'positive' | 'negative' | undefined;
}) {
  return (
    <Card className="min-w-0">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted)]">
        {label}
      </p>
      <p
        className={`mt-2 truncate text-2xl font-black tracking-tight ${
          tone === 'positive'
            ? 'text-emerald-600'
            : tone === 'negative'
              ? 'text-rose-600'
              : 'text-[var(--text)]'
        }`}
      >
        {value}
      </p>
      <p className="mt-2 text-xs text-[var(--muted)]">{detail}</p>
    </Card>
  );
}

export function DashboardPage() {
  const { view, displayMode } = useAppStore();
  const [createOpen, setCreateOpen] = useState(false);

  if (!view) {
    return (
      <>
        <PageHeader
          eyebrow="Local-first learning lab"
          title="Start an experiment"
          description="Create an isolated portfolio, make a paper trade, and learn by following the result without accounts or real money."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New experiment
            </Button>
          }
        />
        <EmptyState
          title="Your workspace is ready"
          description="The first experiment defaults to EUR 10,000, with EUR or USD selected per experiment and a three-calendar-month horizon."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              Create the first experiment
            </Button>
          }
        />
        <CreatePortfolioDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      </>
    );
  }

  const metrics = calculatePortfolioMetrics(
    view.portfolio,
    view.projection,
    latestPriceMap(view),
    latestVolatilityMap(view),
  );
  const manualQuotes = manualObservationQuoteMap(view);
  const totalDays = Math.max(
    1,
    daysBetween(view.portfolio.startDate, view.portfolio.endDate),
  );
  const elapsedDays = Math.max(
    0,
    daysBetween(view.portfolio.startDate, view.portfolio.simulationDate),
  );
  const progress = Math.min(100, (elapsedDays / totalDays) * 100);
  const chartData = view.snapshots
    .map((snapshot) => ({
      date: snapshot.date.slice(5),
      portfolio: minorUnitsToDecimal(snapshot.accountValueCents),
      benchmark: minorUnitsToDecimal(snapshot.benchmarkValueCents),
    }))
    .slice(-30);
  if (chartData.length === 0) {
    chartData.push({
      date: view.portfolio.simulationDate.slice(5),
      portfolio: minorUnitsToDecimal(metrics.accountValueCents),
      benchmark: minorUnitsToDecimal(view.portfolio.startingCapitalCents),
    });
  }
  const pnlTone =
    metrics.totalPnlCents > 0
      ? 'positive'
      : metrics.totalPnlCents < 0
        ? 'negative'
        : undefined;
  const previousSnapshot = view.snapshots.at(-2);
  const changeSincePrevious = previousSnapshot
    ? metrics.accountValueCents - previousSnapshot.accountValueCents
    : 0;
  const upcoming = [...metrics.valuations]
    .sort((left, right) =>
      left.position.contract.expirationDate.localeCompare(
        right.position.contract.expirationDate,
      ),
    )
    .slice(0, 4);

  return (
    <>
      <PageHeader
        eyebrow={`${view.portfolio.timeMode} experiment`}
        title={view.portfolio.name}
        description={`Simulation day ${view.portfolio.simulationDate} · ${view.portfolio.currency}. ${
          manualQuotes.size > 0
            ? 'At least one valuation uses user-entered stock observations that are not live or verified.'
            : 'All current underlyings use the fictional local simulation.'
        }`}
        action={
          <Link to="/trade">
            <Button>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New trade
            </Button>
          </Link>
        }
      />
      {manualQuotes.size > 0 ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          Manual stock inputs:{' '}
          {[...manualQuotes].map(([underlyingSymbol, quote]) => (
            <span key={underlyingSymbol} className="font-semibold">
              {underlyingSymbol} as of {quote.date}
              {underlyingSymbol === [...manualQuotes.keys()].at(-1) ? '' : ' · '}
            </span>
          ))}
          . Option premiums remain theoretical model values.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardStat
          label="Portfolio value"
          value={formatMoney(metrics.accountValueCents, view.portfolio.currency)}
          detail={`${formatSignedMoney(
            changeSincePrevious,
            view.portfolio.currency,
          )} since previous snapshot`}
        />
        <DashboardStat
          label="Available cash"
          value={formatMoney(metrics.cashCents, view.portfolio.currency)}
          detail={`${formatMoney(
            metrics.investedPremiumCents,
            view.portfolio.currency,
          )} remaining cost basis`}
        />
        <DashboardStat
          label="Options market value"
          value={formatMoney(metrics.optionsMarketValueCents, view.portfolio.currency)}
          detail={`${metrics.openContracts} open contract${
            metrics.openContracts === 1 ? '' : 's'
          }`}
        />
        <DashboardStat
          label="Total profit and loss"
          value={formatSignedMoney(metrics.totalPnlCents, view.portfolio.currency)}
          detail={`${metrics.returnPercent >= 0 ? '+' : ''}${metrics.returnPercent.toFixed(
            2,
          )}% return`}
          tone={pnlTone}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(18rem,0.8fr)]">
        <Card>
          <CardHeading
            title="Portfolio performance"
            description="Account value and the full-cash TECH benchmark."
          />
          <div className="h-72 w-full" aria-label="Portfolio performance chart">
            <ResponsiveContainer>
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="portfolioFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} width={52} />
                <Tooltip
                  formatter={(value) =>
                    `${view.portfolio.currency} ${Number(value ?? 0).toFixed(2)}`
                  }
                />
                <Area
                  type="monotone"
                  dataKey="portfolio"
                  stroke="#0f766e"
                  fill="url(#portfolioFill)"
                  name="Portfolio"
                />
                <Area
                  type="monotone"
                  dataKey="benchmark"
                  stroke="#94a3b8"
                  fill="transparent"
                  name="TECH benchmark"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeading
            title="Experiment progress"
            description={`${view.portfolio.timeMode === 'calendar' ? 'Calendar' : 'Manual sandbox'} clock`}
          />
          <div className="space-y-5">
            <div>
              <div className="mb-2 flex justify-between text-sm">
                <span className="font-semibold">{elapsedDays} days</span>
                <span className="text-[var(--muted)]">{totalDays} total</span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-label="Experiment progress"
                aria-valuenow={Math.round(progress)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-teal-600"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[var(--surface-2)] p-3">
                <p className="text-xs text-[var(--muted)]">Realized P&amp;L</p>
                <p className="mt-1 font-bold">
                  {formatSignedMoney(metrics.realizedPnlCents, view.portfolio.currency)}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--surface-2)] p-3">
                <p className="text-xs text-[var(--muted)]">Unrealized P&amp;L</p>
                <p className="mt-1 font-bold">
                  {formatSignedMoney(
                    metrics.unrealizedPnlCents,
                    view.portfolio.currency,
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-[var(--surface-2)] p-3 text-sm">
              <CalendarDays className="h-5 w-5 text-teal-600" aria-hidden="true" />
              <div>
                <p className="font-semibold">{view.portfolio.endDate}</p>
                <p className="text-xs text-[var(--muted)]">Experiment end date</p>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeading
            title="Upcoming expirations"
            description="Open contracts ordered by expiration date."
            action={
              <Link
                to="/portfolio"
                className="text-xs font-bold text-teal-600 hover:underline"
              >
                View portfolio
              </Link>
            }
          />
          {upcoming.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--muted)]">
              No open positions. Explore the option chain to make a trade.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {upcoming.map((valuation) => (
                <div
                  key={valuation.position.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-bold">
                      {valuation.position.contract.underlyingSymbol}{' '}
                      {valuation.position.contract.optionType}
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      Strike{' '}
                      {formatMoney(
                        valuation.position.contract.strikeCents,
                        view.portfolio.currency,
                      )}
                      {' · '}
                      {valuation.position.openQuantity} contract
                      {valuation.position.openQuantity === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">
                      {valuation.position.contract.expirationDate}
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      {Math.max(
                        0,
                        daysBetween(
                          view.portfolio.simulationDate,
                          valuation.position.contract.expirationDate,
                        ),
                      )}{' '}
                      days left
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeading
            title="Recent transactions"
            description="The append-only ledger is the source of truth."
          />
          <div className="divide-y divide-[var(--border)]">
            {view.transactions
              .slice()
              .sort((left, right) => right.sequence - left.sequence)
              .slice(0, 5)
              .map((transaction) => (
                <div
                  key={transaction.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {transactionLabel(transaction)}
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      {transaction.effectiveDate}
                    </p>
                  </div>
                  <span
                    className={`text-sm font-bold ${
                      transaction.cashMovementCents >= 0
                        ? 'text-emerald-600'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatSignedMoney(
                      transaction.cashMovementCents,
                      view.portfolio.currency,
                    )}
                  </span>
                </div>
              ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.6fr)]">
        <EducationNote
          title="Premium, time value, and risk"
          beginner="The premium is the price of one share of option rights. A one-contract long option has a maximum loss equal to the full contract cost."
          advanced="Long-option P&L combines discounted intrinsic value, extrinsic value, and ACT/365 time decay. The ledger records integer cash flows while continuous Black-Scholes values are rounded only at execution."
          mode={displayMode}
        />
        <Card className="flex items-center gap-4">
          <Sparkles className="h-8 w-8 text-amber-500" aria-hidden="true" />
          <div>
            <p className="font-bold">Daily focus</p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Review expiring options, record your reasoning, then save a new market
              snapshot by advancing the clock.
            </p>
          </div>
          <ArrowUpRight
            className="ml-auto h-5 w-5 text-[var(--muted)]"
            aria-hidden="true"
          />
        </Card>
      </div>
    </>
  );
}
