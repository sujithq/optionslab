import { create } from 'zustand';

import type {
  AddManualUnderlyingInput,
  AddSimulatedUnderlyingInput,
  CreateExperimentSettings,
  JournalDraft,
  MarketQuoteInput,
  PortfolioView,
  RecordManualQuoteInput,
  TradeInput,
} from '../application/services/types';
import {
  optionsLabService,
  type PortfolioLifecycleAction,
} from '../application/services/OptionsLabService';
import { DEFAULT_PRICING_ASSUMPTIONS } from '../domain/constants';
import type {
  DisplayMode,
  Portfolio,
  PricingAssumptions,
  ThemePreference,
} from '../domain/models';
import type { ValidatedBackup } from '../infrastructure/backup/schemas';
import {
  readStorageStatus,
  requestPersistentStorage,
  type StoragePersistence,
  type StorageStatus,
} from '../infrastructure/persistence/storage';

interface AppStoreState {
  initialized: boolean;
  loading: boolean;
  busy: boolean;
  error: string | null;
  portfolios: Portfolio[];
  archivedPortfolios: Portfolio[];
  selectedPortfolioId: string | null;
  view: PortfolioView | null;
  storagePersistence: StoragePersistence;
  storageStatus: StorageStatus | null;
  theme: ThemePreference;
  displayMode: DisplayMode;
  pricingDefaults: PricingAssumptions;
  backupReminder: boolean;
  initialize: () => Promise<void>;
  clearError: () => void;
  refresh: (portfolioId?: string | null) => Promise<void>;
  selectPortfolio: (portfolioId: string) => Promise<void>;
  createPortfolio: (settings: CreateExperimentSettings) => Promise<void>;
  buy: (input: TradeInput) => Promise<void>;
  sell: (input: TradeInput) => Promise<void>;
  exercise: (input: TradeInput) => Promise<void>;
  advanceSandbox: (portfolioId: string, days: number) => Promise<void>;
  advanceSandboxMonth: (portfolioId: string) => Promise<void>;
  setUnderlyingPrice: (input: MarketQuoteInput) => Promise<void>;
  setUnderlyingVolatility: (
    portfolioId: string,
    symbol: string,
    volatility: number,
  ) => Promise<void>;
  addUnderlying: (input: AddSimulatedUnderlyingInput) => Promise<void>;
  addManualUnderlying: (input: AddManualUnderlyingInput) => Promise<void>;
  recordManualObservation: (input: RecordManualQuoteInput) => Promise<void>;
  saveJournal: (draft: JournalDraft) => Promise<void>;
  transitionPortfolio: (
    portfolioId: string,
    action: PortfolioLifecycleAction,
  ) => Promise<void>;
  setTheme: (theme: ThemePreference) => Promise<void>;
  setDisplayMode: (mode: DisplayMode) => Promise<void>;
  setSetting: (key: string, value: unknown) => Promise<void>;
  setPricingDefaults: (defaults: PricingAssumptions) => Promise<void>;
  setBackupReminder: (enabled: boolean) => Promise<void>;
  generateBackup: () => Promise<ValidatedBackup>;
  importBackup: (backup: ValidatedBackup) => Promise<void>;
  resetApplication: () => Promise<void>;
}

function messageFromError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected local application error occurred.';
}

function applyTheme(theme: ThemePreference): void {
  const resolved =
    theme === 'system'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

async function loadCatalog(): Promise<{
  portfolios: Portfolio[];
  archivedPortfolios: Portfolio[];
}> {
  const [portfolios, archivedPortfolios] = await Promise.all([
    optionsLabService.listPortfolios(),
    optionsLabService.listArchivedPortfolios(),
  ]);
  return { portfolios, archivedPortfolios };
}

async function createState(
  selectedPortfolioId: string | null,
): Promise<
  Pick<
    AppStoreState,
    'portfolios' | 'archivedPortfolios' | 'view' | 'selectedPortfolioId'
  >
> {
  const catalog = await loadCatalog();
  const nextId =
    selectedPortfolioId &&
    catalog.portfolios.some((portfolio) => portfolio.id === selectedPortfolioId)
      ? selectedPortfolioId
      : (catalog.portfolios[0]?.id ?? null);
  const view = nextId ? await optionsLabService.getPortfolioView(nextId) : null;
  return { ...catalog, view, selectedPortfolioId: nextId };
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const perform = async (operation: () => Promise<void>, refreshAfter = true) => {
    set({ busy: true, error: null });
    try {
      await operation();
      if (refreshAfter) {
        await get().refresh();
      }
    } catch (error) {
      set({ error: messageFromError(error) });
      throw error;
    } finally {
      set({ busy: false });
    }
  };

  return {
    initialized: false,
    loading: true,
    busy: false,
    error: null,
    portfolios: [],
    archivedPortfolios: [],
    selectedPortfolioId: null,
    view: null,
    storagePersistence: 'unknown',
    storageStatus: null,
    theme: 'system',
    displayMode: 'beginner',
    pricingDefaults: DEFAULT_PRICING_ASSUMPTIONS,
    backupReminder: true,
    async initialize() {
      if (get().initialized) {
        return;
      }
      set({ loading: true, error: null });
      try {
        await optionsLabService.initialize();
        const portfolios = await optionsLabService.listPortfolios();
        for (const portfolio of portfolios) {
          await optionsLabService.processCalendarCatchup(portfolio.id);
        }
        const [
          savedPortfolioId,
          theme,
          displayMode,
          pricingDefaults,
          backupReminder,
          persistence,
        ] = await Promise.all([
          optionsLabService.getSetting<string | null>('selectedPortfolioId', null),
          optionsLabService.getSetting<ThemePreference>('theme', 'system'),
          optionsLabService.getSetting<DisplayMode>('displayMode', 'beginner'),
          optionsLabService.getSetting<PricingAssumptions>(
            'pricingDefaults',
            DEFAULT_PRICING_ASSUMPTIONS,
          ),
          optionsLabService.getSetting<boolean>('weeklyBackupReminder', true),
          requestPersistentStorage(),
        ]);
        const state = await createState(savedPortfolioId);
        const storageStatus = await readStorageStatus(
          optionsLabService.database,
          persistence,
        );
        applyTheme(theme);
        set({
          ...state,
          initialized: true,
          loading: false,
          storagePersistence: persistence,
          storageStatus,
          theme,
          displayMode,
          pricingDefaults,
          backupReminder,
        });
      } catch (error) {
        set({ error: messageFromError(error), loading: false });
      }
    },
    clearError() {
      set({ error: null });
    },
    async refresh(portfolioId = get().selectedPortfolioId) {
      const next = await createState(portfolioId);
      const storageStatus = await readStorageStatus(
        optionsLabService.database,
        get().storagePersistence,
      );
      set({ ...next, storageStatus });
    },
    async selectPortfolio(portfolioId) {
      set({ busy: true, error: null });
      try {
        const view = await optionsLabService.getPortfolioView(portfolioId);
        await optionsLabService.setSetting('selectedPortfolioId', portfolioId);
        set({ selectedPortfolioId: portfolioId, view });
      } catch (error) {
        set({ error: messageFromError(error) });
      } finally {
        set({ busy: false });
      }
    },
    async createPortfolio(settings) {
      await perform(async () => {
        const view = await optionsLabService.createPortfolio({
          ...settings,
          pricingAssumptions: settings.pricingAssumptions ?? get().pricingDefaults,
        });
        await optionsLabService.setSetting('selectedPortfolioId', view.portfolio.id);
        set({ selectedPortfolioId: view.portfolio.id });
      });
    },
    buy(input) {
      return perform(() => optionsLabService.buyOption(input));
    },
    sell(input) {
      return perform(() => optionsLabService.sellOption(input));
    },
    exercise(input) {
      return perform(() => optionsLabService.exerciseOption(input));
    },
    advanceSandbox(portfolioId, days) {
      return perform(() => optionsLabService.advanceSandbox(portfolioId, days));
    },
    advanceSandboxMonth(portfolioId) {
      return perform(() => optionsLabService.advanceSandboxMonth(portfolioId));
    },
    setUnderlyingPrice(input) {
      return perform(() => optionsLabService.setUnderlyingPrice(input));
    },
    setUnderlyingVolatility(portfolioId, symbol, volatility) {
      return perform(() =>
        optionsLabService.setUnderlyingVolatility(portfolioId, symbol, volatility),
      );
    },
    addUnderlying(input) {
      return perform(() => optionsLabService.addUnderlying(input));
    },
    addManualUnderlying(input) {
      return perform(() => optionsLabService.addManualUnderlying(input));
    },
    recordManualObservation(input) {
      return perform(() => optionsLabService.recordManualObservation(input));
    },
    saveJournal(draft) {
      return perform(() => optionsLabService.saveJournalEntry(draft));
    },
    transitionPortfolio(portfolioId, action) {
      return perform(() => optionsLabService.transitionPortfolio(portfolioId, action));
    },
    async setTheme(theme) {
      await perform(() => optionsLabService.setSetting('theme', theme), false);
      applyTheme(theme);
      set({ theme });
    },
    async setDisplayMode(displayMode) {
      await perform(
        () => optionsLabService.setSetting('displayMode', displayMode),
        false,
      );
      set({ displayMode });
    },
    setSetting(key, value) {
      return perform(() => optionsLabService.setSetting(key, value));
    },
    async setPricingDefaults(pricingDefaults) {
      await perform(
        () => optionsLabService.setSetting('pricingDefaults', pricingDefaults),
        false,
      );
      set({ pricingDefaults });
    },
    async setBackupReminder(backupReminder) {
      await perform(
        () => optionsLabService.setSetting('weeklyBackupReminder', backupReminder),
        false,
      );
      set({ backupReminder });
    },
    async generateBackup() {
      set({ busy: true, error: null });
      try {
        const backup = await optionsLabService.generateBackup();
        await get().refresh();
        return backup;
      } catch (error) {
        set({ error: messageFromError(error) });
        throw error;
      } finally {
        set({ busy: false });
      }
    },
    async importBackup(backup) {
      await perform(() => optionsLabService.importBackup(backup));
    },
    async resetApplication() {
      await optionsLabService.resetApplication();
      set({
        portfolios: [],
        archivedPortfolios: [],
        selectedPortfolioId: null,
        view: null,
      });
      await get().refresh();
    },
  };
});

export function errorMessage(error: unknown): string {
  return messageFromError(error);
}
