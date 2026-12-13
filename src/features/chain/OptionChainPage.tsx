import { ArrowRight, Info } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useAppStore } from '../../app/store';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/Feedback';
import { Field, Select } from '../../components/ui/Field';
import { formatMoney, minorUnitsToDecimal } from '../../domain/money';
import { availableExpirationDates, buildOptionChain } from '../../domain/options/chain';
import { latestQuoteMap } from '../../lib/portfolio-view';

export function OptionChainPage() {
  const { view } = useAppStore();
  const navigate = useNavigate();
  const [symbol, setSymbol] = useState(
    view?.underlyings.find((underlying) => underlying.isBenchmark)?.symbol ??
      view?.underlyings[0]?.symbol ??
      '',
  );
  const expirationOptions = view
    ? availableExpirationDates(view.portfolio.simulationDate, view.portfolio.endDate)
    : [];
  const [expirationDate, setExpirationDate] = useState(expirationOptions[0] ?? '');
  const defaultSymbol =
    view?.underlyings.find((underlying) => underlying.isBenchmark)?.symbol ??
    view?.underlyings[0]?.symbol ??
    '';
  const activeSymbol = view?.underlyings.some(
    (candidate) => candidate.symbol === symbol,
  )
    ? symbol
    : defaultSymbol;
  const activeExpirationDate = expirationOptions.includes(expirationDate)
    ? expirationDate
    : (expirationOptions[0] ?? '');

  if (!view || view.underlyings.length === 0) {
    return (
      <>
        <PageHeader
          eyebrow="Option chain"
          title="Model-generated quotes"
          description="Choose an experiment and underlying to inspect simulated call and put prices."
        />
        <EmptyState
          title="No option chain yet"
          description="Create a portfolio from the dashboard and it will receive three fictional underlyings."
        />
      </>
    );
  }

  const underlying = view.underlyings.find(
    (candidate) => candidate.symbol === activeSymbol,
  );
  const quote = latestQuoteMap(view).get(activeSymbol);
  const chain =
    underlying && quote && activeExpirationDate
      ? buildOptionChain(
          view.portfolio,
          underlying,
          quote.priceCents,
          view.portfolio.simulationDate,
          activeExpirationDate,
        )
      : null;

  return (
    <>
      <PageHeader
        eyebrow="Simulated market"
        title="Option chain"
        description="Premiums are generated locally from assumed/model volatility. They are not real exchange quotes."
      />
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Underlying">
            <Select
              value={activeSymbol}
              onChange={(event) => setSymbol(event.target.value)}
            >
              {view.underlyings.map((candidate) => (
                <option key={candidate.id} value={candidate.symbol}>
                  {candidate.symbol} — {candidate.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Expiration">
            <Select
              value={activeExpirationDate}
              onChange={(event) => setExpirationDate(event.target.value)}
            >
              {expirationOptions.map((date) => (
                <option key={date} value={date}>
                  {date}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {quote ? (
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-[var(--surface-2)] px-4 py-3 text-sm">
            <span>
              <strong>{activeSymbol}</strong> {formatMoney(quote.priceCents)}
            </span>
            <span className="text-[var(--muted)]">
              Assumed volatility {(underlying?.annualVolatility ?? 0) * 100}%
            </span>
            <span className="flex items-center gap-1 text-[var(--muted)]">
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              Fictional quote
            </span>
          </div>
        ) : null}
      </Card>

      {chain ? (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
              <thead className="bg-[var(--surface-2)] text-xs uppercase tracking-wider text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3">Call delta</th>
                  <th className="px-4 py-3">Call premium</th>
                  <th className="px-4 py-3 text-center">Strike</th>
                  <th className="px-4 py-3 text-right">Put premium</th>
                  <th className="px-4 py-3 text-right">Put delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {chain.rows.map((row) => (
                  <tr key={row.strikeCents}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            void navigate('/trade', {
                              state: { contract: row.call.contract },
                            });
                          }}
                          aria-label={`Select ${row.strikeCents / 100} call`}
                        >
                          {row.call.pricing.delta.toFixed(2)}
                          {row.call.inTheMoney ? (
                            <span className="text-[10px] text-teal-600">ITM</span>
                          ) : null}
                        </Button>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      {minorUnitsToDecimal(
                        row.call.pricing.premiumPerShareCents,
                      ).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-center font-bold">
                      {formatMoney(row.strikeCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {minorUnitsToDecimal(
                        row.put.pricing.premiumPerShareCents,
                      ).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          void navigate('/trade', {
                            state: { contract: row.put.contract },
                          });
                        }}
                        aria-label={`Select ${row.strikeCents / 100} put`}
                      >
                        {row.put.pricing.delta.toFixed(2)}
                        {row.put.inTheMoney ? (
                          <span className="text-[10px] text-teal-600">ITM</span>
                        ) : null}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-2 border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted)]">
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            Select a call or put quote to populate the trade screen.
          </div>
        </Card>
      ) : null}
    </>
  );
}
