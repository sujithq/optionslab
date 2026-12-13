import {
  Activity,
  ArrowDownToLine,
  CalendarCheck,
  ChartNoAxesCombined,
  Scale,
  Target,
  Trophy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useAppStore } from '../../app/store';
import { PageHeader } from '../../components/PageHeader';
import { Card, CardHeading } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/Feedback';
import {
  buyAndHoldBenchmarkValue,
  calculatePortfolioMetrics,
  groupPerformance,
  maximumDrawdownPercent,
  summarizeTrades,
} from '../../domain/analytics/portfolio';
import { daysBetween } from '../../domain/dates';
import {
  formatMoney,
  formatSignedMoney,
  minorUnitsToDecimal,
} from '../../domain/money';
import { buildCompletedReport } from '../../domain/portfolio/completion';
import {
  latestPriceMap,
  latestQuoteMap,
  latestVolatilityMap,
} from '../../lib/portfolio-view';

export function AnalyticsPage() {
  const { view } = useAppStore();

  if (!view) {
    return (
      <>
        <PageHeader
          eyebrow="Analytics"
          title="Performance and learning"
          description="Create an experiment before measuring P&L, drawdown, benchmark comparison, and completed trades."
        />
        <EmptyState
          title="No performance data"
          description="Create or select a portfolio to start accumulating snapshots."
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
  const summary = summarizeTrades(view.projection.closedTrades);
  const accountValues = view.snapshots.map((snapshot) => snapshot.accountValueCents);
  if (
    accountValues.length === 0 ||
    view.snapshots.at(-1)?.date !== view.portfolio.simulationDate
  ) {
    accountValues.push(metrics.accountValueCents);
  }
  const drawdown = maximumDrawdownPercent([
    view.portfolio.startingCapitalCents,
    ...accountValues,
  ]);
  const chartData = view.snapshots.map((snapshot) => ({
    date: snapshot.date.slice(5),
    portfolio: minorUnitsToDecimal(snapshot.accountValueCents),
    benchmark: minorUnitsToDecimal(snapshot.benchmarkValueCents),
  }));
  if (
    chartData.length === 0 ||
    chartData.at(-1)?.date !== view.portfolio.simulationDate.slice(5)
  ) {
    const benchmarkQuote = latestQuoteMap(view).get(view.portfolio.benchmarkSymbol);
    const benchmarkStart = view.quotes.find(
      (quote) =>
        quote.symbol === view.portfolio.benchmarkSymbol &&
        quote.date === view.portfolio.startDate,
    );
    chartData.push({
      date: view.portfolio.simulationDate.slice(5),
      portfolio: minorUnitsToDecimal(metrics.accountValueCents),
      benchmark: minorUnitsToDecimal(
        benchmarkQuote && benchmarkStart
          ? buyAndHoldBenchmarkValue(
              view.portfolio.startingCapitalCents,
              benchmarkStart.priceCents,
              benchmarkQuote.priceCents,
            )
          : view.portfolio.startingCapitalCents,
      ),
    });
  }
  const returnData = chartData.map((point, index) => {
    const previous = index > 0 ? chartData[index - 1]?.portfolio : point.portfolio;
    return {
      date: point.date,
      daily:
        previous && previous !== 0
          ? ((point.portfolio - previous) / previous) * 100
          : 0,
      cumulative:
        ((point.portfolio - view.portfolio.startingCapitalCents / 100) /
          (view.portfolio.startingCapitalCents / 100)) *
        100,
    };
  });
  const underlyingGroups = groupPerformance(
    view.projection.closedTrades,
    'underlying',
  ).map((group) => ({
    key: group.key,
    trades: group.trades,
    pnl: minorUnitsToDecimal(group.realizedPnlCents),
  }));
  const typeGroups = groupPerformance(view.projection.closedTrades, 'optionType').map(
    (group) => ({
      key: group.key,
      trades: group.trades,
      pnl: minorUnitsToDecimal(group.realizedPnlCents),
    }),
  );
  const holdingDurations = view.projection.closedTrades.map((trade) =>
    Math.max(0, daysBetween(trade.openedAt, trade.closedAt)),
  );
  const averageHoldingDays =
    holdingDurations.length === 0
      ? 0
      : holdingDurations.reduce((total, days) => total + days, 0) /
        holdingDurations.length;
  const latestSnapshot = view.snapshots.at(-1);
  const weeklyStart =
    view.snapshots.length > 7
      ? view.snapshots.at(-8)
      : (view.snapshots[0] ?? latestSnapshot);
  const weeklyChange =
    weeklyStart && latestSnapshot
      ? latestSnapshot.accountValueCents - weeklyStart.accountValueCents
      : metrics.totalPnlCents;
  const benchmarkCurrent = latestQuoteMap(view).get(
    view.portfolio.benchmarkSymbol,
  )?.priceCents;
  const benchmarkStarting = view.quotes.find(
    (quote) =>
      quote.symbol === view.portfolio.benchmarkSymbol &&
      quote.date === view.portfolio.startDate,
  )?.priceCents;
  const completedReport =
    view.portfolio.status === 'completed' &&
    benchmarkStarting !== undefined &&
    benchmarkCurrent !== undefined
      ? buildCompletedReport({
          portfolio: view.portfolio,
          projection: view.projection,
          snapshots: view.snapshots,
          currentAccountValueCents: metrics.accountValueCents,
          benchmarkStartingPriceCents: benchmarkStarting,
          benchmarkCurrentPriceCents: benchmarkCurrent,
        })
      : null;

  const stats = [
    {
      label: 'Total P&L',
      value: formatSignedMoney(metrics.totalPnlCents, view.portfolio.currency),
      detail: `${metrics.returnPercent.toFixed(2)}% cumulative return`,
      icon: Activity,
    },
    {
      label: 'Realized / unrealized',
      value: `${formatSignedMoney(
        metrics.realizedPnlCents,
        view.portfolio.currency,
      )} / ${formatSignedMoney(metrics.unrealizedPnlCents, view.portfolio.currency)}`,
      detail: 'Closed gains and current mark-to-model',
      icon: Scale,
    },
    {
      label: 'Maximum drawdown',
      value: `-${drawdown.toFixed(2)}%`,
      detail: 'Largest peak-to-trough account decline',
      icon: ArrowDownToLine,
    },
    {
      label: 'Win rate',
      value: `${summary.winRatePercent.toFixed(1)}%`,
      detail: `${summary.profitable} winning · ${summary.losing} losing trades`,
      icon: Target,
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Local analytics"
        title="Performance and process"
        description="Financial and behavioral measures are computed from this portfolio's ledger and snapshots only."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <stat.icon className="h-5 w-5 text-teal-600" aria-hidden="true" />
            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              {stat.label}
            </p>
            <p className="mt-2 text-xl font-black">{stat.value}</p>
            <p className="mt-2 text-xs text-[var(--muted)]">{stat.detail}</p>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeading
          title="Account and benchmark value"
          description="Benchmark: full-cash fractional buy-and-hold in the selected benchmark underlying, TECH by default."
        />
        <div className="h-80" aria-label="Account versus benchmark chart">
          <ResponsiveContainer>
            <LineChart data={chartData}>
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
                dataKey="portfolio"
                stroke="#0f766e"
                strokeWidth={3}
                dot={false}
                name="Portfolio"
              />
              <Line
                type="monotone"
                dataKey="benchmark"
                stroke="#94a3b8"
                strokeWidth={2}
                dot={false}
                name="Buy-and-hold benchmark"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeading
            title="Daily and cumulative returns"
            description="Daily values compare consecutive snapshots; cumulative values compare to starting capital."
          />
          <div className="h-72" aria-label="Daily and cumulative return chart">
            <ResponsiveContainer>
              <LineChart data={returnData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} unit="%" />
                <ReferenceLine y={0} stroke="var(--muted)" />
                <Tooltip formatter={(value) => `${Number(value ?? 0).toFixed(2)}%`} />
                <Line
                  type="monotone"
                  dataKey="daily"
                  stroke="#d97706"
                  dot={false}
                  name="Daily return"
                />
                <Line
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#0f766e"
                  strokeWidth={2}
                  dot={false}
                  name="Cumulative return"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeading
            title="Cash and trade outcomes"
            description="Premium flows and completed FIFO trades."
          />
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              [
                'Premiums paid',
                formatMoney(view.projection.paidPremiumCents, view.portfolio.currency),
              ],
              [
                'Premiums recovered',
                formatMoney(
                  view.projection.recoveredPremiumCents,
                  view.portfolio.currency,
                ),
              ],
              ['Profitable trades', String(summary.profitable)],
              ['Losing trades', String(summary.losing)],
              ['Expired worthless', String(summary.expiredWorthless)],
              [
                'Average gain',
                formatSignedMoney(summary.averageGainCents, view.portfolio.currency),
              ],
              [
                'Average loss',
                formatSignedMoney(summary.averageLossCents, view.portfolio.currency),
              ],
              ['Average holding', `${averageHoldingDays.toFixed(1)} days`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-[var(--surface-2)] p-3">
                <dt className="text-xs text-[var(--muted)]">{label}</dt>
                <dd className="mt-1 font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeading
            title="Performance by underlying"
            description="Realized P&L from completed transactions."
          />
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={underlyingGroups}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="key" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <ReferenceLine y={0} stroke="var(--muted)" />
                <Tooltip
                  formatter={(value) =>
                    `${view.portfolio.currency} ${Number(value ?? 0).toFixed(2)}`
                  }
                />
                <Bar dataKey="pnl" fill="#0f766e" name="Realized P&L" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeading
            title="Performance by option type"
            description="Calls and puts measured independently."
          />
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={typeGroups}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="key" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <ReferenceLine y={0} stroke="var(--muted)" />
                <Tooltip
                  formatter={(value) =>
                    `${view.portfolio.currency} ${Number(value ?? 0).toFixed(2)}`
                  }
                />
                <Bar dataKey="pnl" fill="#d97706" name="Realized P&L" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex gap-4">
          <CalendarCheck
            className="h-8 w-8 shrink-0 text-teal-600"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-bold">Weekly learning summary</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
              The latest week changed account value by{' '}
              <strong>
                {formatSignedMoney(weeklyChange, view.portfolio.currency)}
              </strong>
              . Review expiring positions and compare the result with your journal
              assumptions rather than a single green or red outcome.
            </p>
          </div>
        </Card>
        <Card className="flex gap-4">
          <ChartNoAxesCombined
            className="h-8 w-8 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-bold">Benchmark definition</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
              The benchmark invests all starting cash in fractional{' '}
              {view.portfolio.benchmarkSymbol} shares at the first portfolio quote. It
              has no fees and is comparison-only paper trading.
            </p>
          </div>
        </Card>
      </div>

      {completedReport ? (
        <Card className="border-teal-200 bg-teal-50/40">
          <div className="flex items-start gap-4">
            <Trophy className="h-10 w-10 shrink-0 text-amber-500" aria-hidden="true" />
            <div className="flex-1">
              <h2 className="text-xl font-black">Completed experiment report</h2>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Final learning summary for {completedReport.portfolio.name}.
              </p>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  [
                    'Ending value',
                    formatMoney(
                      completedReport.endingValueCents,
                      view.portfolio.currency,
                    ),
                  ],
                  ['Portfolio return', `${completedReport.returnPercent.toFixed(2)}%`],
                  [
                    'Benchmark return',
                    `${completedReport.benchmarkReturnPercent.toFixed(2)}%`,
                  ],
                  [
                    'Maximum drawdown',
                    `${completedReport.maximumDrawdownPercent.toFixed(2)}%`,
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-white/70 p-3">
                    <p className="text-xs text-slate-600">{label}</p>
                    <p className="mt-1 font-black text-slate-900">{value}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
                Review {completedReport.profitableTrades} profitable and{' '}
                {completedReport.losingTrades} losing trades, then record the
                experiment's durable lessons in Journal before archiving it.
              </p>
            </div>
          </div>
        </Card>
      ) : null}
    </>
  );
}
