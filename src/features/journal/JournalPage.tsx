import { BookOpen, Link2, PenLine, Plus } from 'lucide-react';
import { useState } from 'react';

import type { PortfolioView } from '../../application/services/types';
import { useAppStore } from '../../app/store';
import { EducationNote } from '../../components/EducationNote';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardHeading } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/Feedback';
import { Field, Select, Textarea } from '../../components/ui/Field';
import type { JournalEntry } from '../../domain/models';

function JournalForm({
  view,
  entry,
  onSaved,
}: {
  view: PortfolioView;
  entry?: JournalEntry | undefined;
  onSaved: () => void;
}) {
  const { saveJournal, busy } = useAppStore();
  const [rationale, setRationale] = useState(entry?.rationale ?? '');
  const [outlook, setOutlook] = useState(entry?.outlook ?? '');
  const [timeframe, setTimeframe] = useState(entry?.timeframe ?? '');
  const [exitPlan, setExitPlan] = useState(entry?.exitPlan ?? '');
  const [outcome, setOutcome] = useState(entry?.outcome ?? '');
  const [lessons, setLessons] = useState(entry?.lessons ?? '');
  const [transactionId, setTransactionId] = useState(entry?.transactionId ?? '');
  const [positionId, setPositionId] = useState(entry?.positionId ?? '');

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void saveJournal({
          ...(entry ? { id: entry.id } : {}),
          portfolioId: view.portfolio.id,
          rationale: rationale.trim(),
          outlook: outlook.trim(),
          timeframe: timeframe.trim(),
          exitPlan: exitPlan.trim(),
          outcome: outcome.trim(),
          lessons: lessons.trim(),
          ...(transactionId ? { transactionId } : {}),
          ...(positionId ? { positionId } : {}),
        })
          .then(() => {
            if (!entry) {
              setRationale('');
              setOutlook('');
              setTimeframe('');
              setExitPlan('');
              setOutcome('');
              setLessons('');
              setTransactionId('');
              setPositionId('');
            }
            onSaved();
          })
          .catch(() => undefined);
      }}
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <Field
          label="Why am I making this decision?"
          hint="Reasoning before a trade, hold, or exit."
        >
          <Textarea
            value={rationale}
            onChange={(event) => setRationale(event.target.value)}
            maxLength={10_000}
            placeholder="The setup, risk, and evidence I am using..."
          />
        </Field>
        <Field label="What do I expect the stock to do?">
          <Textarea
            value={outlook}
            onChange={(event) => setOutlook(event.target.value)}
            maxLength={10_000}
            placeholder="Expected direction, magnitude, and uncertainty..."
          />
        </Field>
        <Field label="Expected timeframe">
          <Textarea
            value={timeframe}
            onChange={(event) => setTimeframe(event.target.value)}
            maxLength={2_000}
            className="min-h-20"
            placeholder="A date, catalyst, or number of simulation days..."
          />
        </Field>
        <Field label="What is my exit plan?">
          <Textarea
            value={exitPlan}
            onChange={(event) => setExitPlan(event.target.value)}
            maxLength={10_000}
            className="min-h-20"
            placeholder="Profit target, loss boundary, or expiration decision..."
          />
        </Field>
        <Field label="What actually happened?">
          <Textarea
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
            maxLength={10_000}
            placeholder="Fill this in after the decision has played out..."
          />
        </Field>
        <Field label="What did I learn?">
          <Textarea
            value={lessons}
            onChange={(event) => setLessons(event.target.value)}
            maxLength={10_000}
            placeholder="A repeatable lesson for the next experiment..."
          />
        </Field>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Related transaction (optional)">
          <Select
            value={transactionId}
            onChange={(event) => setTransactionId(event.target.value)}
          >
            <option value="">No linked transaction</option>
            {view.transactions
              .filter((transaction) => transaction.type !== 'INITIAL_DEPOSIT')
              .slice()
              .sort((left, right) => right.sequence - left.sequence)
              .map((transaction) => (
                <option key={transaction.id} value={transaction.id}>
                  {transaction.effectiveDate} · {transaction.type}{' '}
                  {transaction.contract.underlyingSymbol}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Related open position (optional)">
          <Select
            value={positionId}
            onChange={(event) => setPositionId(event.target.value)}
          >
            <option value="">No linked position</option>
            {view.projection.positions.map((position) => (
              <option key={position.id} value={position.id}>
                {position.contract.underlyingSymbol} {position.contract.optionType} ·{' '}
                {position.contract.expirationDate}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          <PenLine className="h-4 w-4" aria-hidden="true" />
          {busy ? 'Saving locally...' : entry ? 'Update entry' : 'Save entry'}
        </Button>
      </div>
    </form>
  );
}

export function JournalPage() {
  const { view, displayMode } = useAppStore();
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

  if (!view) {
    return (
      <>
        <PageHeader
          eyebrow="Trading journal"
          title="Record the learning loop"
          description="Create an experiment before documenting expectations, exits, outcomes, and lessons."
        />
        <EmptyState
          title="No journal belongs to this view"
          description="Choose or create a portfolio first."
        />
      </>
    );
  }

  const selected =
    view.journal.find((entry) => entry.id === selectedEntryId) ?? undefined;

  return (
    <>
      <PageHeader
        eyebrow="Decision log"
        title="Trading journal"
        description="Capture the reasoning before a trade and the evidence after it. Journal text is stored as plain data and never rendered as HTML."
        action={
          <Button variant="secondary" onClick={() => setSelectedEntryId(null)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New entry
          </Button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(19rem,0.65fr)]">
        <Card>
          <CardHeading
            title={selected ? 'Edit journal entry' : 'New journal entry'}
            description={`Portfolio-local entry for ${view.portfolio.simulationDate}`}
          />
          <JournalForm
            key={selected?.id ?? 'new-journal'}
            view={view}
            entry={selected}
            onSaved={() => setSelectedEntryId(null)}
          />
        </Card>

        <div className="space-y-5">
          <EducationNote
            title="Why record the decision?"
            beginner="Writing the reason before a trade helps separate a plan from an outcome. A profitable trade can be a poor process, and a losing trade can still be well-reasoned."
            advanced="Use the journal to compare expected direction, horizon, and exit criteria with realized P&L and time decay. Review patterns across completed trades instead of judging only a single result."
            mode={displayMode}
          />
          <Card>
            <CardHeading
              title="Entries"
              description={`${view.journal.length} saved locally for this portfolio.`}
            />
            {view.journal.length === 0 ? (
              <div className="py-8 text-center">
                <BookOpen
                  className="mx-auto h-9 w-9 text-[var(--subtle)]"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm text-[var(--muted)]">
                  No learning notes yet.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {view.journal
                  .slice()
                  .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
                  .map((entry) => (
                    <button
                      type="button"
                      key={entry.id}
                      onClick={() => setSelectedEntryId(entry.id)}
                      className={`w-full rounded-xl border p-4 text-left transition ${
                        selectedEntryId === entry.id
                          ? 'border-teal-500 bg-teal-50/60'
                          : 'border-[var(--border)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-bold">
                          {entry.rationale.slice(0, 70) || 'Untitled reflection'}
                        </span>
                        <PenLine
                          className="h-4 w-4 shrink-0 text-[var(--muted)]"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="mt-2 text-xs text-[var(--muted)]">
                        {entry.date} · updated {entry.updatedAt.slice(0, 10)}
                      </p>
                      {entry.transactionId || entry.positionId ? (
                        <p className="mt-2 flex items-center gap-1 text-xs text-teal-700">
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Linked decision
                        </p>
                      ) : null}
                    </button>
                  ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
