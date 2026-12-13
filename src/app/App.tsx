import { registerSW } from 'virtual:pwa-register';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Route, Routes } from 'react-router-dom';

import { Button } from '../components/ui/Button';
import { ErrorBanner, LoadingState } from '../components/ui/Feedback';
import { Layout } from './Layout';
import { useAppStore } from './store';

const DashboardPage = lazy(() =>
  import('../features/dashboard/DashboardPage').then((module) => ({
    default: module.DashboardPage,
  })),
);
const TradePage = lazy(() =>
  import('../features/trade/TradePage').then((module) => ({
    default: module.TradePage,
  })),
);
const OptionChainPage = lazy(() =>
  import('../features/chain/OptionChainPage').then((module) => ({
    default: module.OptionChainPage,
  })),
);
const PortfolioPage = lazy(() =>
  import('../features/portfolio/PortfolioPage').then((module) => ({
    default: module.PortfolioPage,
  })),
);
const MarketPage = lazy(() =>
  import('../features/market/MarketPage').then((module) => ({
    default: module.MarketPage,
  })),
);
const JournalPage = lazy(() =>
  import('../features/journal/JournalPage').then((module) => ({
    default: module.JournalPage,
  })),
);
const AnalyticsPage = lazy(() =>
  import('../features/analytics/AnalyticsPage').then((module) => ({
    default: module.AnalyticsPage,
  })),
);
const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((module) => ({
    default: module.SettingsPage,
  })),
);

export function App() {
  const { initialized, loading, initialize, error, clearError } = useAppStore();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const update = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    const updateServiceWorker = registerSW({
      immediate: true,
      onNeedRefresh() {
        setUpdateAvailable(true);
      },
      onOfflineReady() {
        setUpdateAvailable(false);
      },
      onRegisterError(error) {
        console.error('OptionsLab service worker registration failed.', error);
      },
    });
    update.current = () => updateServiceWorker(true);
  }, []);

  if (!initialized || loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--background)] p-6">
        <div className="w-full max-w-xl">
          {error ? (
            <>
              <ErrorBanner message={error} onDismiss={clearError} />
              <div className="mt-4 flex justify-center">
                <Button onClick={() => window.location.reload()}>
                  Reload local application
                </Button>
              </div>
            </>
          ) : (
            <LoadingState />
          )}
        </div>
      </main>
    );
  }

  return (
    <Suspense fallback={<LoadingState />}>
      <Routes>
        <Route
          element={
            <Layout
              updateAvailable={updateAvailable}
              onUpdate={() => {
                if (update.current) {
                  void update.current();
                }
              }}
            />
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="trade" element={<TradePage />} />
          <Route path="chain" element={<OptionChainPage />} />
          <Route path="portfolio" element={<PortfolioPage />} />
          <Route path="market" element={<MarketPage />} />
          <Route path="journal" element={<JournalPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<DashboardPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
