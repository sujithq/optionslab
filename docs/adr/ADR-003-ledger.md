# ADR-003: Immutable ledger as financial source of truth

**Status:** Accepted

## Decision

All financial changes append sequenced immutable transactions. Portfolio cash and
positions are rebuilt with FIFO and may be stored as projections for performance.

## Rationale

Replay gives a transparent audit trail, exact integer totals, deterministic
reconstruction, and a clear basis for backup validation and repair.

## Consequences

Atomic multi-table transactions are required. Transactions need stable contracts
and explicit idempotency keys for expiration/exercise.
