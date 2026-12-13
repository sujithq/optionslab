# Backup format

## Format version 2

Backups are complete application snapshots in one UTF-8 JSON file:

```json
{
  "application": "optionslab",
  "schemaVersion": 2,
  "applicationVersion": "0.1.0",
  "exportedAt": "2027-01-15T18:30:00.000Z",
  "data": {
    "portfolios": [],
    "transactions": [],
    "positions": [],
    "underlyings": [],
    "marketQuotes": [],
    "dailySnapshots": [],
    "journal": [],
    "settings": [],
    "metadata": [],
    "simulationState": []
  }
}
```

The schema is independent of Dexie's internal representation. Positions are
included for preview/debugging but rebuilt from transactions during import.
Version 2 stores every portfolio's EUR/USD currency on the portfolio and
currency-bearing records. It also stores each underlying's
`simulated`/`manual` source and every market quote's currency, source,
provenance, entry timestamp, and optional observed timestamp. Multiple
user-observation rows for the same symbol and date are valid append-only history.

## Export

Export reads every store in one Dexie read transaction, so the resulting file is
internally consistent. A generated filename is
`optionslab-backup-YYYY-MM-DD-HHmmss.json`. Starting a browser download does not
prove that the file was saved outside the browser; the UI records only that a
backup file was generated.

## Validation and import

An import file is untrusted:

1. Parse as JSON with a size limit.
2. Validate exact application ID and a supported schema version.
3. Apply a supported migration: v0 and v1 are converted to v2; missing legacy
   currency values become EUR, missing underlying sources become `simulated`,
   and legacy manual quotes receive `manual-scenario` provenance.
4. Zod-validate every record and reject unknown fields.
5. Validate IDs, foreign keys, unique per-portfolio sequences, dates, money
   bounds, lifecycle values, quote source/provenance, currency agreement,
   journal ownership, stored projections, snapshot totals, current volatility,
   manual-observation dates, and ledger consistency.
6. Replay every portfolio and ensure rebuilt cash/quantities never go negative.
7. Present portfolio/transaction/journal/quote counts and the date range.
8. Require the typed or explicit destructive confirmation.
9. Clear and replace every store in one Dexie transaction.
10. Rebuild projections in that transaction; on any error, Dexie rolls everything
    back and the prior database remains intact.

The MVP supports full replacement, not merge. Future schema versions and invalid
references return a clear error. User-observation quotes may predate their
portfolio start, but no quote may extend beyond simulation time, and all quotes
must agree with their portfolio and underlying source/currency. Imported values
are rendered as React text; the application never injects imported HTML.

## Backup status

Settings shows the last generated backup time, data-change marker, estimated
database size, and counts of portfolios and transactions. Users can enable a
weekly in-app reminder. A reminder is local and not a remote notification.
