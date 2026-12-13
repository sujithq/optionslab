import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useAppStore } from '../../src/app/store';
import type { PortfolioView, TradeInput } from '../../src/application/services/types';
import { createExperiment } from '../../src/domain/portfolio/experiment';
import { replayPortfolioTransactions } from '../../src/domain/portfolio/replay';
import { createBuyToOpenTransaction } from '../../src/domain/portfolio/transactions';
import { DashboardPage } from '../../src/features/dashboard/DashboardPage';
import { MarketPage } from '../../src/features/market/MarketPage';
import { OptionChainPage } from '../../src/features/chain/OptionChainPage';
import { PortfolioPage } from '../../src/features/portfolio/PortfolioPage';
import { TradePage } from '../../src/features/trade/TradePage';

const originalState = useAppStore.getState();

function portfolioView(): PortfolioView {
  const created = createExperiment({
    id: 'component-portfolio',
    depositTransactionId: 'component-deposit',
    name: 'Component experiment',
    startDate: '2027-01-01',
    timestamp: '2027-01-01T00:00:00.000Z',
    timeMode: 'sandbox',
  });
  return {
    portfolio: created.portfolio,
    projection: replayPortfolioTransactions(created.portfolio.id, [created.deposit]),
    transactions: [created.deposit],
    underlyings: created.underlyings,
    quotes: created.initialQuotes,
    snapshots: [],
    journal: [],
    simulationState: created.simulationState,
  };
}

afterEach(() => {
  cleanup();
  useAppStore.setState(originalState, true);
  vi.restoreAllMocks();
});

describe('component workflows', () => {
  it('shows an actionable onboarding state without a portfolio', () => {
    useAppStore.setState({ view: null, displayMode: 'beginner' });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Start an experiment' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Create the first experiment' }),
    ).toBeEnabled();
  });

  it('creates an experiment with an explicit portfolio currency', async () => {
    const user = userEvent.setup();
    const createPortfolio = vi.fn().mockResolvedValue(undefined);
    useAppStore.setState({ view: null, createPortfolio, busy: false });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    await user.click(
      screen.getByRole('button', { name: 'Create the first experiment' }),
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Create a paper-trading experiment',
    });
    await user.type(within(dialog).getByLabelText('Experiment name'), 'USD lab');
    await user.selectOptions(
      within(dialog).getByLabelText('Portfolio currency'),
      'USD',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Create experiment' }));

    expect(createPortfolio).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'USD lab',
        currency: 'USD',
      }),
    );
  });

  it('opens a dashboard with reconciled cash and current positions', () => {
    const view = portfolioView();
    useAppStore.setState({ view });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Component experiment' })).toBeVisible();
    expect(screen.getAllByText('€10,000.00').length).toBeGreaterThan(0);
    expect(screen.getByText(/No open positions/)).toBeVisible();
  });

  it('reviews and submits a call with the complete contract premium', async () => {
    const user = userEvent.setup();
    const view = portfolioView();
    const buy = vi.fn<(input: TradeInput) => Promise<void>>().mockResolvedValue();
    useAppStore.setState({ view, buy, busy: false });
    render(
      <MemoryRouter initialEntries={['/trade']}>
        <TradePage />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Review order' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Confirm paper trade',
    });
    expect(within(dialog).getByText('Total contract cost')).toBeVisible();
    expect(within(dialog).getAllByText(/€\d/)).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchase' }));

    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0]?.[0]).toMatchObject({
      portfolioId: view.portfolio.id,
      quantity: 1,
      contract: {
        underlyingSymbol: 'TECH',
        optionType: 'CALL',
        multiplier: 100,
      },
    });
  });

  it('shows execution-based break-even and order-level put profit', async () => {
    const user = userEvent.setup();
    const view = portfolioView();
    useAppStore.setState({ view, busy: false });
    render(
      <MemoryRouter initialEntries={['/trade']}>
        <TradePage />
      </MemoryRouter>,
    );

    await user.selectOptions(screen.getByLabelText(/Option type/), 'PUT');
    const contracts = screen.getByLabelText('Contracts');
    await user.clear(contracts);
    await user.type(contracts, '2');
    await user.type(
      screen.getByLabelText(/Manual execution premium per share/),
      '1.00',
    );

    expect(screen.getByText('€99.00')).toBeVisible();
    expect(screen.getByText(/€19,800.00 for this put/)).toBeVisible();
  });

  it('builds a position valuation from a persisted FIFO lot', () => {
    const view = portfolioView();
    const contract = {
      id: 'TECH:CALL:10000:2027-02-01:100',
      underlyingSymbol: 'TECH' as const,
      optionType: 'CALL' as const,
      strikeCents: 10_000,
      expirationDate: '2027-02-01',
      multiplier: 100,
      currency: 'EUR' as const,
    };
    const transaction = createBuyToOpenTransaction({
      id: 'component-buy',
      portfolio: view.portfolio,
      projection: view.projection,
      timestamp: '2027-01-01T00:01:00.000Z',
      effectiveDate: '2027-01-01',
      contract,
      quantity: 2,
      premiumPerShareCents: 500,
    });
    const projection = replayPortfolioTransactions(view.portfolio.id, [
      ...view.transactions,
      transaction,
    ]);

    expect(projection.cashCents).toBe(900_000);
    expect(projection.positions[0]?.openQuantity).toBe(2);
    expect(projection.positions[0]?.costBasisCents).toBe(100_000);
  });

  it('submits a cash exercise from the portfolio action dialog', async () => {
    const user = userEvent.setup();
    const base = portfolioView();
    const contract = {
      id: 'TECH:CALL:10000:2027-02-01:100',
      underlyingSymbol: 'TECH' as const,
      optionType: 'CALL' as const,
      strikeCents: 10_000,
      expirationDate: '2027-02-01',
      multiplier: 100,
      currency: 'EUR' as const,
    };
    const transaction = createBuyToOpenTransaction({
      id: 'exercise-component-buy',
      portfolio: base.portfolio,
      projection: base.projection,
      timestamp: '2027-01-01T00:01:00.000Z',
      effectiveDate: '2027-01-01',
      contract,
      quantity: 2,
      premiumPerShareCents: 500,
    });
    const view = {
      ...base,
      transactions: [...base.transactions, transaction],
      projection: replayPortfolioTransactions(base.portfolio.id, [
        ...base.transactions,
        transaction,
      ]),
      quotes: base.quotes.map((quote) =>
        quote.symbol === 'TECH'
          ? { ...quote, priceCents: 13_000, source: 'manual' as const }
          : quote,
      ),
    };
    const exercise = vi.fn<(input: TradeInput) => Promise<void>>().mockResolvedValue();
    useAppStore.setState({ view, exercise, busy: false });
    render(
      <MemoryRouter initialEntries={['/portfolio']}>
        <PortfolioPage />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Exercise' }));
    const dialog = screen.getByRole('dialog', { name: 'Exercise option' });
    const quantity = within(dialog).getByLabelText(/Contracts to close/);
    await user.clear(quantity);
    await user.type(quantity, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Exercise for cash' }));

    expect(exercise).toHaveBeenCalledWith({
      portfolioId: view.portfolio.id,
      contract,
      quantity: 1,
    });
  });

  it('reconciles stale option-chain selections after a portfolio switch', async () => {
    const user = userEvent.setup();
    const first = portfolioView();
    useAppStore.setState({ view: first });
    const rendered = render(
      <MemoryRouter>
        <OptionChainPage />
      </MemoryRouter>,
    );
    const expiration = screen.getByLabelText(/Expiration/);
    await user.selectOptions(expiration, '2027-02-01');

    const second = {
      ...first,
      portfolio: {
        ...first.portfolio,
        id: 'component-portfolio-later',
        startDate: '2027-03-15',
        simulationDate: '2027-03-15',
        endDate: '2027-06-15',
      },
      projection: {
        ...first.projection,
        portfolioId: 'component-portfolio-later',
      },
      underlyings: first.underlyings.map((underlying) => ({
        ...underlying,
        id: `${'component-portfolio-later'}:${underlying.symbol}`,
        portfolioId: 'component-portfolio-later',
      })),
      quotes: first.quotes.map((quote) => ({
        ...quote,
        id: `component-portfolio-later:${quote.symbol}:2027-03-15`,
        portfolioId: 'component-portfolio-later',
        date: '2027-03-15',
      })),
    };
    useAppStore.setState({ view: second });
    rendered.rerender(
      <MemoryRouter>
        <OptionChainPage />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText(/Expiration/)).toHaveValue('2027-04-15');
  });

  it('records an append-only user observation from the Market screen', async () => {
    const user = userEvent.setup();
    const base = createExperiment({
      id: 'manual-component',
      depositTransactionId: 'manual-component-deposit',
      name: 'Manual component',
      startDate: '2027-01-01',
      timestamp: '2027-01-01T00:00:00.000Z',
      timeMode: 'sandbox',
      defaults: { currency: 'USD' },
    });
    const manualView: PortfolioView = {
      portfolio: base.portfolio,
      projection: replayPortfolioTransactions(base.portfolio.id, [base.deposit]),
      transactions: [base.deposit],
      underlyings: [
        ...base.underlyings,
        {
          id: `${base.portfolio.id}:AAPL`,
          portfolioId: base.portfolio.id,
          symbol: 'AAPL',
          name: 'Apple Inc.',
          source: 'manual',
          currency: 'USD',
          startingPriceCents: 18_000,
          annualVolatility: 0.3,
          isBenchmark: false,
          createdAt: base.portfolio.createdAt,
        },
      ],
      quotes: [
        ...base.initialQuotes,
        {
          id: 'manual-aapl-quote',
          portfolioId: base.portfolio.id,
          symbol: 'AAPL',
          date: '2027-01-01',
          timestamp: '2027-01-01T08:00:00.000Z',
          observedAt: '2027-01-01T00:00:00.000Z',
          priceCents: 18_000,
          annualVolatility: 0.3,
          currency: 'USD',
          source: 'manual',
          provenance: 'user-observation',
        },
      ],
      snapshots: [],
      journal: [],
      simulationState: base.simulationState,
    };
    const recordManualObservation = vi.fn().mockResolvedValue(undefined);
    useAppStore.setState({
      view: manualView,
      recordManualObservation,
      busy: false,
    });
    render(
      <MemoryRouter>
        <MarketPage />
      </MemoryRouter>,
    );

    await user.selectOptions(screen.getByLabelText('Underlying'), 'AAPL');
    expect(
      screen.getByText(/user-entered USD observation as of 2027-01-01/i),
    ).toBeVisible();
    const price = screen.getByLabelText('Observed price (USD)');
    await user.clear(price);
    await user.type(price, '185.00');
    await user.click(screen.getByRole('button', { name: 'Append observation' }));

    expect(recordManualObservation).toHaveBeenCalledWith({
      portfolioId: base.portfolio.id,
      symbol: 'AAPL',
      name: 'Apple Inc.',
      currency: 'USD',
      priceCents: 18_500,
      annualVolatility: 0.3,
      asOfDate: '2027-01-01',
    });
  });
});
