import {
  Archive,
  Check,
  Download,
  FileJson,
  HardDrive,
  Laptop,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useAppStore } from '../../app/store';
import { CreatePortfolioDialog } from '../../components/CreatePortfolioDialog';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardHeading } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { Field, Input } from '../../components/ui/Field';
import { compareIsoDates } from '../../domain/dates';
import { formatMoney } from '../../domain/money';
import type { PricingAssumptions, ThemePreference } from '../../domain/models';
import type { ValidatedBackup } from '../../infrastructure/backup/schemas';
import {
  backupFilename,
  backupToJson,
  previewBackup,
} from '../../infrastructure/backup/service';
import {
  MAX_BACKUP_BYTES,
  parseAndValidateBackup,
} from '../../infrastructure/backup/validation';

function downloadBackup(backup: ValidatedBackup): void {
  const blob = new Blob([backupToJson(backup)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = backupFilename(backup.exportedAt);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function bytesLabel(value: number | null): string {
  if (value === null) {
    return 'Unavailable';
  }
  if (value < 1024) {
    return `${value} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function PricingDefaultsForm() {
  const { pricingDefaults, setPricingDefaults, busy } = useAppStore();
  const [volatility, setVolatility] = useState(
    String(pricingDefaults.annualVolatility * 100),
  );
  const [riskFreeRate, setRiskFreeRate] = useState(
    String(pricingDefaults.riskFreeRate * 100),
  );
  const [dividendYield, setDividendYield] = useState(
    String(pricingDefaults.dividendYield * 100),
  );
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const next: PricingAssumptions = {
          annualVolatility: Number(volatility) / 100,
          riskFreeRate: Number(riskFreeRate) / 100,
          dividendYield: Number(dividendYield) / 100,
          dayCountDays: 365,
        };
        if (
          !Number.isFinite(next.annualVolatility) ||
          next.annualVolatility < 0 ||
          next.annualVolatility > 5 ||
          !Number.isFinite(next.riskFreeRate) ||
          next.riskFreeRate < -1 ||
          next.riskFreeRate > 1 ||
          !Number.isFinite(next.dividendYield) ||
          next.dividendYield < -1 ||
          next.dividendYield > 1
        ) {
          setMessage('Use finite values within the supported pricing ranges.');
          return;
        }
        setMessage(null);
        void setPricingDefaults(next).then(() => {
          setMessage('Defaults saved locally for new experiments.');
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Annual volatility (%)">
          <Input
            value={volatility}
            onChange={(event) => setVolatility(event.target.value)}
            inputMode="decimal"
          />
        </Field>
        <Field label="Risk-free rate (%)">
          <Input
            value={riskFreeRate}
            onChange={(event) => setRiskFreeRate(event.target.value)}
            inputMode="decimal"
          />
        </Field>
        <Field label="Dividend yield (%)">
          <Input
            value={dividendYield}
            onChange={(event) => setDividendYield(event.target.value)}
            inputMode="decimal"
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--muted)]">
          ACT/365 is fixed. Portfolio currency is selected per experiment.
        </p>
        <Button type="submit" size="sm" disabled={busy}>
          Save pricing defaults
        </Button>
      </div>
      {message ? (
        <p className="text-sm text-teal-700" role="status">
          {message}
        </p>
      ) : null}
    </form>
  );
}

function ImportDialog({
  backup,
  onClose,
}: {
  backup: ValidatedBackup;
  onClose: () => void;
}) {
  const { importBackup, generateBackup, busy } = useAppStore();
  const [confirmed, setConfirmed] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const preview = previewBackup(backup);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Replace all local OptionsLab data?"
      description="Import is a full database replacement, not a merge. A failed transaction leaves the existing database unchanged."
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {[
            ['Schema', `v${preview.schemaVersion}`],
            ['Portfolios', String(preview.portfolios)],
            ['Transactions', String(preview.transactions)],
            ['Quotes', String(preview.marketQuotes)],
            ['Journal entries', String(preview.journalEntries)],
            ['Range', `${preview.firstDate ?? '—'} → ${preview.lastDate ?? '—'}`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-[var(--surface-2)] p-3">
              <p className="text-xs text-[var(--muted)]">{label}</p>
              <p className="mt-1 font-bold">{value}</p>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          The current portfolios, ledger, quotes, snapshots, journal, settings, and
          simulation state will be replaced. Export the current database if it needs to
          be retained.
          <div className="mt-3">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void generateBackup()
                  .then((generated) => {
                    downloadBackup(generated);
                    setStatus(
                      'A replacement backup file was generated. Verify the browser saved it.',
                    );
                  })
                  .catch(() => undefined);
              }}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export current data first
            </Button>
          </div>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1 h-4 w-4 accent-teal-600"
          />
          <span>I understand this destructive replacement cannot be merged.</span>
        </label>
        <Field label="Type REPLACE to confirm">
          <Input
            value={confirmationText}
            onChange={(event) => setConfirmationText(event.target.value)}
            autoComplete="off"
          />
        </Field>
        {status ? (
          <p className="text-sm text-teal-700" role="status">
            {status}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={!confirmed || confirmationText !== 'REPLACE' || busy}
            onClick={() => {
              void importBackup(backup)
                .then(() => onClose())
                .catch(() => undefined);
            }}
          >
            Replace local data
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function ResetDialog({ onClose }: { onClose: () => void }) {
  const { resetApplication, busy } = useAppStore();
  const [confirmation, setConfirmation] = useState('');

  return (
    <Dialog
      open
      onClose={onClose}
      title="Reset OptionsLab?"
      description="This clears every experiment, transaction, quote, journal, snapshot, setting, and seed."
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950">
          This action cannot be undone. Export a backup first if any local data must be
          retained.
        </div>
        <Field label="Type RESET OPTIONSLAB">
          <Input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
          />
        </Field>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={confirmation !== 'RESET OPTIONSLAB' || busy}
            onClick={() => {
              void resetApplication()
                .then(() => onClose())
                .catch(() => undefined);
            }}
          >
            Reset application
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function SettingsPage() {
  const {
    view,
    portfolios,
    archivedPortfolios,
    storageStatus,
    theme,
    displayMode,
    backupReminder,
    setTheme,
    setDisplayMode,
    setBackupReminder,
    transitionPortfolio,
    generateBackup,
    busy,
  } = useAppStore();
  const [createOpen, setCreateOpen] = useState(false);
  const [candidate, setCandidate] = useState<ValidatedBackup | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const exportCurrent = () => {
    void generateBackup()
      .then((backup) => {
        downloadBackup(backup);
        setBackupStatus(
          'Backup generated and handed to the browser. Verify where the download was saved.',
        );
      })
      .catch(() => undefined);
  };

  return (
    <>
      <PageHeader
        eyebrow="Local controls"
        title="Settings"
        description="Manage independent experiments, appearance, educational detail, data durability, and full JSON recovery."
        action={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New experiment
          </Button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeading
            title="Experiments"
            description="Pause, resume, complete, and archive each independent portfolio."
          />
          <div className="space-y-3">
            {portfolios.length === 0 ? (
              <p className="py-5 text-center text-sm text-[var(--muted)]">
                No active or paused experiments.
              </p>
            ) : (
              portfolios.map((portfolio) => {
                const canComplete =
                  compareIsoDates(portfolio.simulationDate, portfolio.endDate) >= 0;
                return (
                  <div
                    key={portfolio.id}
                    className="rounded-xl border border-[var(--border)] p-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-bold">{portfolio.name}</p>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {portfolio.timeMode} · {portfolio.simulationDate} ·{' '}
                          {formatMoney(
                            portfolio.startingCapitalCents,
                            portfolio.currency,
                          )}
                        </p>
                      </div>
                      <span className="rounded-full bg-[var(--surface-2)] px-2 py-1 text-xs font-bold uppercase">
                        {portfolio.status}
                      </span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {portfolio.status === 'active' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            void transitionPortfolio(portfolio.id, 'pause');
                          }}
                        >
                          Pause
                        </Button>
                      ) : portfolio.status === 'paused' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            void transitionPortfolio(portfolio.id, 'resume');
                          }}
                        >
                          Resume
                        </Button>
                      ) : null}
                      {portfolio.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!canComplete || busy}
                          onClick={() => {
                            void transitionPortfolio(portfolio.id, 'complete');
                          }}
                          title={
                            canComplete
                              ? 'Complete this experiment'
                              : 'Advance to the experiment end date first'
                          }
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          Complete
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          void transitionPortfolio(portfolio.id, 'archive');
                        }}
                      >
                        <Archive className="h-4 w-4" aria-hidden="true" />
                        Archive
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {archivedPortfolios.length > 0 ? (
            <details className="mt-4 rounded-xl bg-[var(--surface-2)] p-4">
              <summary className="cursor-pointer text-sm font-bold">
                Archived experiments ({archivedPortfolios.length})
              </summary>
              <div className="mt-3 space-y-2 text-sm text-[var(--muted)]">
                {archivedPortfolios.map((portfolio) => (
                  <p key={portfolio.id}>
                    {portfolio.name} · {portfolio.simulationDate}
                  </p>
                ))}
              </div>
            </details>
          ) : null}
        </Card>

        <Card>
          <CardHeading
            title="Appearance and guidance"
            description="Theme affects this browser only; beginner mode prioritizes plain-language education."
          />
          <div className="space-y-5">
            <div>
              <p className="mb-2 text-sm font-semibold">Theme</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'light' as ThemePreference, label: 'Light', icon: Sun },
                  { value: 'system' as ThemePreference, label: 'System', icon: Laptop },
                  { value: 'dark' as ThemePreference, label: 'Dark', icon: Moon },
                ].map((item) => (
                  <button
                    type="button"
                    key={item.value}
                    onClick={() => {
                      void setTheme(item.value);
                    }}
                    aria-pressed={theme === item.value}
                    className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-bold ${
                      theme === item.value
                        ? 'border-teal-500 bg-teal-50 text-teal-800'
                        : 'border-[var(--border)] text-[var(--muted)]'
                    }`}
                  >
                    <item.icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">Learning detail</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['beginner', 'Beginner'],
                  ['advanced', 'Advanced'],
                ].map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    onClick={() => {
                      void setDisplayMode(
                        value === 'advanced' ? 'advanced' : 'beginner',
                      );
                    }}
                    aria-pressed={displayMode === value}
                    className={`min-h-11 rounded-xl border text-sm font-bold ${
                      displayMode === value
                        ? 'border-teal-500 bg-teal-50 text-teal-800'
                        : 'border-[var(--border)] text-[var(--muted)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-3 rounded-xl bg-[var(--surface-2)] p-4 text-sm">
              <input
                type="checkbox"
                checked={backupReminder}
                onChange={(event) => {
                  void setBackupReminder(event.target.checked);
                }}
                className="mt-0.5 h-4 w-4 accent-teal-600"
              />
              <span>
                <strong>Weekly in-app backup reminder</strong>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  A local reminder appears when data changed and no recent generated
                  backup is recorded.
                </span>
              </span>
            </label>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeading
            title="Default pricing assumptions"
            description="These values are copied to new experiments; existing portfolios and observations remain isolated."
            action={
              <Link to="/market">
                <Button size="sm" variant="secondary">
                  Manage market data
                </Button>
              </Link>
            }
          />
          <PricingDefaultsForm />
          <div className="mt-4 rounded-xl bg-[var(--surface-2)] p-3 text-sm">
            <span className="text-[var(--muted)]">Currency model</span>{' '}
            <strong>EUR by default; USD supported</strong> — each portfolio has one
            currency, and manual quotes must match it. No FX conversion is applied.
          </div>
        </Card>

        <Card>
          <CardHeading
            title="Storage and durability"
            description="IndexedDB stays on this device and can be removed by the browser or user."
          />
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ['Persistence request', storageStatus?.persistence ?? 'Unknown'],
              [
                'Estimated local usage',
                bytesLabel(storageStatus?.estimatedBytes ?? null),
              ],
              ['Portfolios', String(storageStatus?.portfolios ?? 0)],
              ['Transactions', String(storageStatus?.transactions ?? 0)],
              [
                'Last generated backup',
                storageStatus?.lastBackupGeneratedAt ?? 'Never',
              ],
              [
                'Changes since backup',
                storageStatus?.changedSinceBackup ? 'Yes' : 'No',
              ],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-[var(--surface-2)] p-3">
                <dt className="text-xs text-[var(--muted)]">{label}</dt>
                <dd className="mt-1 break-all text-sm font-bold">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <HardDrive className="h-5 w-5 shrink-0" aria-hidden="true" />
            Persistent storage is never guaranteed. Keep a user-controlled JSON backup
            outside the browser.
          </div>
        </Card>
      </div>

      <Card>
        <CardHeading
          title="Backup and restore"
          description="One complete, versioned JSON file. Imports are validated, previewed, confirmed, and applied atomically."
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-[var(--border)] p-5">
            <Download className="h-7 w-7 text-teal-600" aria-hidden="true" />
            <h2 className="mt-3 font-bold">Export current database</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Creates a consistent snapshot of every portfolio, transaction, quote,
              simulation state, journal, snapshot, setting, and manual-observation
              provenance.
            </p>
            <Button className="mt-4" disabled={busy} onClick={exportCurrent}>
              <FileJson className="h-4 w-4" aria-hidden="true" />
              Download JSON backup
            </Button>
            {backupStatus ? (
              <p className="mt-3 text-xs text-teal-700" role="status">
                {backupStatus}
              </p>
            ) : null}
          </div>
          <div className="rounded-2xl border border-[var(--border)] p-5">
            <Upload className="h-7 w-7 text-teal-600" aria-hidden="true" />
            <h2 className="mt-3 font-bold">Preview and import</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Files are untrusted and limited to {MAX_BACKUP_BYTES / 1024 / 1024} MB.
              Unknown fields, future schemas, invalid references, or inconsistent
              ledgers are rejected.
            </p>
            <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-bold hover:bg-[var(--surface-2)]">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Select JSON backup
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  setImportError(null);
                  if (!file) {
                    return;
                  }
                  if (file.size > MAX_BACKUP_BYTES) {
                    setImportError('The selected backup exceeds 20 MB.');
                    return;
                  }
                  void file
                    .text()
                    .then((json) => {
                      const parsed = parseAndValidateBackup(json);
                      setCandidate(parsed);
                    })
                    .catch((error: unknown) => {
                      setImportError(
                        error instanceof Error
                          ? error.message
                          : 'The selected backup is invalid.',
                      );
                    });
                  event.target.value = '';
                }}
              />
            </label>
            {importError ? (
              <p className="mt-3 text-sm font-medium text-rose-600" role="alert">
                {importError}
              </p>
            ) : null}
          </div>
        </div>

        {candidate ? (
          <div className="mt-5 rounded-2xl border border-teal-200 bg-teal-50/50 p-5">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <p className="font-bold">Backup preview ready</p>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {previewBackup(candidate).portfolios} portfolios,{' '}
                  {previewBackup(candidate).transactions} transactions, exported{' '}
                  {candidate.exportedAt}.
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setCandidate(null)}>
                  Discard preview
                </Button>
                <Button onClick={() => setImportDialogOpen(true)}>
                  Review replacement
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      <Card>
        <CardHeading
          title="Danger zone"
          description="Destructive actions always require explicit confirmation."
        />
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex gap-3">
            <ShieldCheck
              className="h-6 w-6 shrink-0 text-rose-600"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">Reset all local data</p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Clears every experiment and app setting in one atomic operation.
              </p>
            </div>
          </div>
          <Button variant="danger" onClick={() => setResetOpen(true)}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset OptionsLab
          </Button>
        </div>
      </Card>

      <CreatePortfolioDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      {candidate && importDialogOpen ? (
        <ImportDialog
          backup={candidate}
          onClose={() => {
            setImportDialogOpen(false);
            setCandidate(null);
          }}
        />
      ) : null}
      {resetOpen ? <ResetDialog onClose={() => setResetOpen(false)} /> : null}

      {view ? (
        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Changes are saved automatically for {view.portfolio.name}.
        </div>
      ) : null}
    </>
  );
}
