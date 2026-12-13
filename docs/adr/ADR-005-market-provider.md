# ADR-005: Pluggable local market providers

**Status:** Accepted

## Decision

Portfolio services depend on a `MarketDataProvider` interface. The MVP supplies
deterministic local simulated and manual providers. The manual provider reads
only portfolio-local values entered by the user; it never calls a market API or
verifies an observation.

A separate [yfinance suggestion adapter](../yfinance.md) reads bundled historical
examples or a user-selected local snapshot. It supplies editable form defaults,
not valuation quotes. Only the user's confirmed fields enter the manual provider
as an ordinary `user-observation`; no snapshot or live-provider state is persisted.
The optional Python exporter runs outside the app, never during build or startup.

## Rationale

The boundary separates quotes from trading and analytics without prematurely
adding network infrastructure. It keeps future providers possible while preserving
educational quote provenance.

## Consequences

No provider may require credentials or a runtime API. The UI must distinguish
fictional simulation, manual user observations, manual scenario edits, and
theoretical option premiums. The current input is the latest quote on or before
simulation time, ordered by as-of date, entry timestamp, and ID. Manual
observations are append-only, require a matching portfolio currency, and cause
no FX conversion. Future live providers require a separately reviewed decision
and must preserve these provenance boundaries.
