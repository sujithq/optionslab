# OptionsLab architecture

## Overview

```mermaid
flowchart TD
  UI[React features and components] --> APP[Application services]
  APP --> DOMAIN[Pure domain]
  APP --> DB[Dexie repositories]
  APP --> BACKUP[Validated backup service]
  APP --> MARKET[Local market providers]
  MARKET --> DB
  DB --> IDB[(IndexedDB)]
  BACKUP --> DB
  UI --> PWA[Vite PWA shell]
  PWA --> SW[Service worker]
```

The browser is the complete runtime. React renders screens, application services
coordinate use cases, the domain calculates financial state, and infrastructure
adapters persist that state. No layer makes a runtime network request.

## Dependency rules

1. `src/domain` may not import React, Dexie, Zustand, browser APIs, or UI code.
2. `src/application` depends on domain interfaces and repository ports.
3. `src/infrastructure` implements repository and browser adapters.
4. UI features call application services and never rewrite financial projections.
5. Every portfolio-scoped write includes `portfolioId`; cross-portfolio mutation
   is rejected at the domain or repository boundary.
6. Money in persisted/domain transactions is integer minor currency units.
7. User-entered observation data is never fetched, verified, or FX-converted by
   an infrastructure provider.

## Runtime state

Persisted state is authoritative. Zustand only holds UI selection, loading,
errors, dialogs, and cached projections loaded by an application service. The
selected portfolio cannot accidentally substitute a value belonging to another
portfolio: repositories expose explicit portfolio-scoped queries.

The initial application view verifies database metadata, requests persistent
storage on a best-effort basis, and processes calendar catch-up for eligible
portfolios. Calculation errors and storage failures remain visible to the user.

## Key flows

### Buy

1. Load the selected portfolio, contract, quote, and latest portfolio projection.
2. Validate lifecycle status, date, quantity, premium, and available cash.
3. Compute the integer total cost.
4. Atomically append a `BUY_TO_OPEN` transaction, add or replace the position
   projection, and advance the per-portfolio sequence number.
5. Refresh only that portfolio's projections.

### Manual stock observation

1. Validate the active portfolio, normalized ticker, positive integer price,
   currency match, model-volatility range, and as-of date.
2. Reject dates after simulation time or earlier than the latest observation;
   initial observations may predate the portfolio start date.
3. Atomically add the `user-observation` quote, update the underlying metadata,
   and mark local data changed.
4. Select the current quote by as-of date, entry timestamp, and quote ID. Future
   time advancement does not generate random prices for manual underlyings.
5. Derive option values with Black-Scholes while retaining the underlying
   observation's date, currency, and provenance in the UI.

### Sell, exercise, and expiration

FIFO lots are consumed in sequence order. A closing transaction records
`quantity`, execution/intrinsic premium, integer cash movement, and realized
P&L. Expiration is guarded by the combination of portfolio, contract, quantity,
and settlement date, making repeated settlement idempotent.

### Rebuild

Projection builders replay all ledger transactions for one portfolio in sequence
order. The resulting positions and cash are written in a Dexie transaction and
verified against ledger totals before normal use continues.

### Backup import

Zod validates the untrusted file, then domain consistency checks validate all
references and replay each ledger. The user sees counts and a destructive warning.
Confirmation starts one Dexie read-write transaction that clears and inserts all
stores, rebuilds positions, and rolls back every change on error.

## Architecture decisions

- [ADR-001: Backendless GitHub Pages application](adr/ADR-001-backendless.md)
- [ADR-002: IndexedDB primary persistence](adr/ADR-002-indexeddb.md)
- [ADR-003: Immutable ledger as source of truth](adr/ADR-003-ledger.md)
- [ADR-004: Versioned JSON backups](adr/ADR-004-backup.md)
- [ADR-005: Pluggable market data providers](adr/ADR-005-market-provider.md)

## Deployment and offline model

The Pages workflow receives the effective `base_path` from
`actions/configure-pages`, normalizes it, and passes the same `BASE_PATH` to the
Vite/PWA build and production E2E preview. A configured CNAME resolves to `/`;
standard repository Pages resolves to `/optionslab/`. `HashRouter` keeps routes
in the fragment, and vite-plugin-pwa emits a manifest and Workbox service worker
relative to that base. A build verification step rejects drift between the Pages
output and generated URLs. The manifest advertises 192×192 and 512×512 PNG
icons, with a separate 180×180 Apple touch icon. The generated shell is cached,
while IndexedDB remains outside service-worker storage and is preserved across
app updates.
