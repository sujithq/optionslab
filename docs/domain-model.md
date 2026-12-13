# OptionsLab domain model

## Entities

### Portfolio

An experiment owns `id`, name, status (`active`, `paused`, `completed`, or
`archived`), time mode (`calendar` or `sandbox`), currency, starting capital,
start/end dates, current simulation date, benchmark symbol, pricing assumptions,
seed, PRNG state, lifecycle timestamps, and next transaction sequence. Every
dependent record is keyed by this portfolio ID.

Default values are EUR 10,000, a three-calendar-month end date, a 100-share
multiplier, 25% volatility, 0% rates/dividends, and long options only.

### Transaction

Transactions are append-only and ordered by the unique
`[portfolioId+sequence]` index. Supported kinds are:

- `INITIAL_DEPOSIT`
- `BUY_TO_OPEN`
- `SELL_TO_CLOSE`
- `EXERCISE`
- `EXPIRATION_SETTLEMENT`

Money-bearing fields use integer minor units. A transaction may additionally
store the underlying symbol, contract ID, quantity, premium per share,
multiplier, option terms, effective date, and note. Its cash movement is always
signed: buying is negative and sale/settlement is positive.

### Position lot and projection

A long lot stores the contract and the remaining quantity. Buy transactions
create FIFO lots; closing transactions consume the oldest available lots.
`positions` is a derived, optional-performance table. It is not authoritative.

### Market quote

Quotes store model source (`simulated`, `manual`, or `theoretical`), portfolio ID,
underlying symbol, UTC simulation date, price in minor units, annual volatility,
and quote timestamp. A unique `[portfolioId+symbol+date]` prevents accidental
duplicate history.

### Snapshot and journal

A daily snapshot is keyed by portfolio/date and records cash, option market value,
total value, realized/unrealized P&L, benchmark value, and drawdown inputs. Journal
entries are plain text with optional transaction or contract references and are
never interpreted as HTML.

## Financial invariants

- Cash equals starting capital plus every signed ledger cash movement.
- No buy can make projected cash negative.
- Available quantity equals quantity consumed by FIFO minus previous closes.
- Open interest is never negative or greater than purchased quantity.
- Realized P&L is sale or settlement proceeds minus FIFO cost basis.
- Unrealized P&L is current model value minus remaining FIFO cost basis.
- A settlement repeats safely when replayed and cannot create new cash movement.
- All totals use integer arithmetic and reject unsafe/out-of-range values.
- Portfolio IDs and transaction sequences are immutable.
- No service modifies a record belonging to another portfolio.

## Date and time model

Persisted dates are ISO `YYYY-MM-DD` UTC calendar days. Time-to-expiry uses
ACT/365 and is `max(0, expiration - valuationDate) / 365`. Calendar portfolios
generate each missing day through the current injected clock date without
regenerating existing history. Sandbox portfolios only advance through explicit
commands. Expiration is settled once when the simulation date is at or after the
expiration date.

## Analytics

Account value is cash plus estimated current option value. Daily/cumulative
returns start from initial capital, maximum drawdown uses peak-to-trough equity,
and win rate includes only fully closed lots. The MVP benchmark is a full-cash
purchase of the selected benchmark underlying at its first quote, represented as
fractional shares for comparison only.

## Lifecycle rules

Only active portfolios accept trades or time advancement. Paused portfolios can
resume. Completing a portfolio settles eligible positions and emits completion
data but does not delete it. Archived portfolios are read-only and do not process
calendar catch-up.
