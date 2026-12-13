import {
  BarChart3,
  BookOpen,
  FlaskConical,
  LayoutDashboard,
  LineChart,
  ListTree,
  Menu,
  Settings,
  ShieldAlert,
  ShoppingCart,
  WalletCards,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';

import { Button } from '../components/ui/Button';
import { ErrorBanner } from '../components/ui/Feedback';
import { useAppStore } from './store';

const navigation = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/trade', label: 'Trade', icon: ShoppingCart },
  { to: '/chain', label: 'Option chain', icon: ListTree },
  { to: '/portfolio', label: 'Portfolio', icon: WalletCards },
  { to: '/market', label: 'Market', icon: LineChart },
  { to: '/journal', label: 'Journal', icon: BookOpen },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({
  updateAvailable,
  onUpdate,
}: {
  updateAvailable: boolean;
  onUpdate: () => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessionStartedAt] = useState(() => Date.now());
  const {
    portfolios,
    selectedPortfolioId,
    view,
    selectPortfolio,
    storageStatus,
    backupReminder,
    error,
    clearError,
  } = useAppStore();

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--text)]">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-50 -translate-y-24 rounded-lg bg-teal-600 px-4 py-2 text-white transition focus:translate-y-0"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-[var(--border)] bg-[var(--surface)] lg:flex lg:flex-col">
        <Link
          to="/"
          className="flex h-20 items-center gap-3 border-b border-[var(--border)] px-6"
        >
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-600 text-white">
            <FlaskConical className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>
            <span className="block text-lg font-black tracking-tight">OptionsLab</span>
            <span className="text-xs text-[var(--muted)]">Paper trading lab</span>
          </span>
        </Link>
        <nav className="flex-1 space-y-1 p-4" aria-label="Primary navigation">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                }`
              }
            >
              <item.icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-[var(--border)] p-4 text-xs leading-5 text-[var(--muted)]">
          Private by design. Fictional prices. No investment recommendations.
        </div>
      </aside>

      <header className="fixed inset-x-0 top-0 z-30 h-16 border-b border-[var(--border)] bg-[color:var(--surface-translucent)] px-4 backdrop-blur-xl lg:left-64">
        <div className="mx-auto flex h-full max-w-7xl items-center gap-3">
          <button
            type="button"
            className="rounded-xl p-2 text-[var(--muted)] hover:bg-[var(--surface-2)] lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link to="/" className="font-black lg:hidden">
            OptionsLab
          </Link>
          <div className="ml-auto">
            {portfolios.length > 0 ? (
              <label>
                <span className="sr-only">Active portfolio</span>
                <select
                  value={selectedPortfolioId ?? ''}
                  onChange={(event) => {
                    void selectPortfolio(event.target.value);
                  }}
                  className="max-w-52 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)] outline-none focus:ring-2 focus:ring-teal-500 sm:max-w-72"
                >
                  {portfolios.map((portfolio) => (
                    <option key={portfolio.id} value={portfolio.id}>
                      {portfolio.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        </div>
      </header>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-950/50 lg:hidden">
          <div className="h-full w-[min(86vw,20rem)] bg-[var(--surface)] p-4">
            <div className="mb-5 flex items-center justify-between">
              <span className="font-black">OptionsLab</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-[var(--muted)]"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="space-y-1" aria-label="Mobile navigation">
              {navigation.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex min-h-12 items-center gap-3 rounded-xl px-3 font-semibold ${
                      isActive ? 'bg-teal-50 text-teal-800' : 'text-[var(--muted)]'
                    }`
                  }
                >
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>
        </div>
      ) : null}

      <main
        id="main-content"
        className="min-h-screen px-4 pb-24 pt-24 sm:px-6 lg:ml-64 lg:px-8 lg:pb-10"
      >
        <div className="mx-auto max-w-7xl space-y-5">
          {updateAvailable ? (
            <div
              className="flex flex-col justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-950 sm:flex-row sm:items-center"
              role="status"
            >
              <span>A new OptionsLab version is ready.</span>
              <Button size="sm" onClick={onUpdate}>
                Update now
              </Button>
            </div>
          ) : null}
          {storageStatus && storageStatus.persistence !== 'persistent' ? (
            <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Local storage is best-effort and may be removed by the browser. Export
                backups regularly from Settings.
              </span>
            </div>
          ) : null}
          {storageStatus &&
          backupReminder &&
          storageStatus.changedSinceBackup &&
          (storageStatus.lastBackupGeneratedAt === null ||
            sessionStartedAt - Date.parse(storageStatus.lastBackupGeneratedAt) >
              7 * 24 * 60 * 60 * 1000) ? (
            <div
              className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-950"
              role="status"
            >
              Weekly backup reminder: local data changed since the last generated
              backup. Download a JSON recovery file from Settings.
            </div>
          ) : null}
          {error ? <ErrorBanner message={error} onDismiss={clearError} /> : null}
          <Outlet context={{ portfolio: view?.portfolio ?? null }} />
        </div>
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-5 border-t border-[var(--border)] bg-[var(--surface)] lg:hidden"
        aria-label="Quick navigation"
      >
        {navigation
          .filter((item) =>
            ['/', '/trade', '/portfolio', '/market', '/settings'].includes(item.to),
          )
          .map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                  isActive ? 'text-teal-600' : 'text-[var(--muted)]'
                }`
              }
            >
              <item.icon className="h-5 w-5" aria-hidden="true" />
              {item.label === 'Dashboard' ? 'Home' : item.label}
            </NavLink>
          ))}
      </nav>
    </div>
  );
}
