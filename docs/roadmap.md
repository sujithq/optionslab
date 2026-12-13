# OptionsLab roadmap

## MVP delivery order

1. **Foundation**: strict app/tooling setup, PWA shell, docs, CI, Pages workflow.
2. **Financial core**: integer money, Black-Scholes, ledger validation, FIFO,
   buy, sell, exercise, expiration, scenarios A-E.
3. **Persistence**: Dexie migrations, atomic services, isolated projections,
   validated backup/import, rollback and storage status.
4. **Experiments**: multiple EUR/USD portfolio lifecycles, calendar/sandbox
   clocks, portfolio-local seeded markets, append-only user observations,
   snapshots, and journal.
5. **Experience**: responsive Dashboard, Trade, Option Chain, Portfolio, Market,
   Journal, Analytics, Settings, education, and accessible themes.
6. **Quality**: local analytics/report, offline E2E, review, and release docs.

## MVP assumptions

- European-style educational cash settlement.
- ACT/365 calendar-day simulation with injected deterministic clocks.
- No commissions, taxes, bid/ask spread, slippage, or assignment mechanics.
- Manual or model-derived premiums, never real exchange option quotes.
- Fictional portfolio-local underlyings and a deterministic seeded GBM model.
- Optional user-entered stock observations, retained with as-of date,
  currency, volatility, and provenance but never fetched or independently
  verified.
- TECH full-cash buy-and-hold as the default benchmark.
- Versioned JSON backups with v0/v1-to-v2 migration and full-database
  replacement imports.
- Functional PWA quality is tested in Chromium; iOS installation is manually
  verified where a device is available.

## Deliberate non-MVP items

The following have extension points in types and provider interfaces but are not
implemented in the MVP:

- external current or historical market-data feeds, quote verification, FX, and
  real option chains
- accounts, cloud synchronization, telemetry, or remote notifications
- short positions, margin, naked writing, multi-leg strategies, covered calls,
  and cash-secured puts
- fees, taxes, physical delivery, and exchange-specific exercise/assignment
- real implied volatility, order-book behavior, and live quotes
- AI coaching, automated advice, or generated learning recommendations

## Later milestones

Future work must begin with a new issue and architecture review. It should preserve
the ledger format, backup compatibility, privacy boundary, and no-backend default.
