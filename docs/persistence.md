# Local persistence

## Dexie schema

The current Dexie schema version is 3. Stores and identifying indexes are:

| Store             | Key/indexes                                                                  |
| ----------------- | ---------------------------------------------------------------------------- |
| `portfolios`      | `id`, `status`, `timeMode`, `updatedAt`                                      |
| `transactions`    | `id`, `portfolioId`, `timestamp`, unique `[portfolioId+sequence]`, contract  |
| `positions`       | `id`, `portfolioId`, underlying symbol, expiration date                      |
| `underlyings`     | `id`, `portfolioId`, `symbol`, `source`, `currency`, unique portfolio/ticker |
| `marketQuotes`    | `id`, `portfolioId`, `symbol`, `date`, `source`, `currency`, compound date   |
| `dailySnapshots`  | `id`, `portfolioId`, `date`, unique `[portfolioId+date]`                     |
| `journal`         | `id`, `portfolioId`, `date`, transaction/position reference                  |
| `settings`        | `key`                                                                        |
| `metadata`        | `key`                                                                        |
| `simulationState` | `portfolioId`                                                                |

`portfolioId` is mandatory for every financial and simulation record. The unique
transaction sequence prevents duplicate ledger entries, and snapshots and
underlying tickers remain unique per portfolio. Quote history intentionally
allows multiple records for the same symbol and as-of date; deterministic
ordering uses date, entry timestamp, and record ID.

## Authority and atomic writes

The transaction ledger is the financial source of truth. `positions`,
cash-bearing portfolio projections, and snapshots may be rebuilt. A trade, close,
exercise, expiration, or import updates the necessary tables in a single Dexie
read-write transaction. No broad `try/catch` converts an unsuccessful write into
success; callers receive an actionable error and the UI does not claim persistence.
Adding or appending a manual observation is also one atomic write across the
underlying, quote history, portfolio metadata, and change marker. Time
advancement writes no generated quote for a manual observation source.

## Rebuild and repair

Application startup validates metadata and offers a deterministic rebuild of
all derived position projections from validated transaction sequences. Rebuilds
run per portfolio so one portfolio cannot overwrite another. Imported data is
also rebuilt after its atomic replacement.

## Migrations

Dexie version callbacks add new indexes or transform legacy records. Version 2
adds deterministic simulation state and stronger indexes. Version 3 adds
underlying source/currency, quote provenance/currency, and the non-unique quote
date compound required for append-only same-day history. It converts legacy
underlyings and quotes to their owning portfolio's currency and assigns
`simulated`/`local-simulation` or `manual`/`manual-scenario` defaults. Backup
migrations are kept separate from Dexie schema migrations because their formats
are deliberately independent.

## Storage lifecycle

The app requests `navigator.storage.persist()` once on first use where supported.
The result is displayed as persistent, best-effort, denied, or unavailable.
IndexedDB size is estimated through `navigator.storage.estimate()` and metadata.
The Settings screen warns that user or browser deletion can remove data.

There is no localStorage financial fallback. If IndexedDB is unavailable, the app
shows a blocking error rather than silently operating on ephemeral state.

## Concurrency

Dexie serializes conflicting IndexedDB transactions. A service reads and then
mutates under the same write transaction and checks the expected portfolio
sequence before appending, preventing stale simultaneous orders.
