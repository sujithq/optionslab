# Local persistence

## Dexie schema

The current schema version is 1. Stores and identifying indexes are:

| Store             | Key/indexes                                               |
| ----------------- | --------------------------------------------------------- |
| `portfolios`      | `id`, `status`, `timeMode`                                |
| `transactions`    | `id`, `portfolioId`, compound `[portfolioId+sequence]`    |
| `positions`       | `id`, `portfolioId`, compound `[portfolioId+symbol]`      |
| `underlyings`     | `id`, `portfolioId`, compound `[portfolioId+symbol]`      |
| `marketQuotes`    | `id`, `portfolioId`, compound `[portfolioId+symbol+date]` |
| `dailySnapshots`  | `id`, portfolio-scoped compound date key                  |
| `journal`         | `id`, `portfolioId`, date, transaction/position reference |
| `settings`        | `key`                                                     |
| `metadata`        | `key`                                                     |
| `simulationState` | `portfolioId`                                             |

`portfolioId` is mandatory for every financial and simulation record. The unique
transaction sequence and quote/snapshot date compounds prevent duplicates.

## Authority and atomic writes

The transaction ledger is the financial source of truth. `positions`,
cash-bearing portfolio projections, and snapshots may be rebuilt. A trade, close,
exercise, expiration, or import updates the necessary tables in a single Dexie
read-write transaction. No broad `try/catch` converts an unsuccessful write into
success; callers receive an actionable error and the UI does not claim persistence.

## Rebuild and repair

Application startup validates metadata and offers a deterministic rebuild of
all derived position projections from validated transaction sequences. Rebuilds
run per portfolio so one portfolio cannot overwrite another. Imported data is
also rebuilt after its atomic replacement.

## Migrations

Dexie version callbacks add new indexes or transform legacy records. Version 1
is the initial schema and is tested with fake IndexedDB. Backup migrations are
kept separate from Dexie schema migrations because their formats are deliberately
independent.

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
