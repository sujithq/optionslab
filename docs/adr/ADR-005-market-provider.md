# ADR-005: Pluggable local market providers

**Status:** Accepted

## Decision

Portfolio services depend on a `MarketDataProvider` interface. The MVP supplies
only deterministic local simulated and manual providers.

## Rationale

The boundary separates quotes from trading and analytics without prematurely
adding network infrastructure. It keeps future providers possible while preserving
educational quote provenance.

## Consequences

No provider may require credentials or a runtime API. The UI must distinguish
theoretical, manual, simulated, and any future real quotes.
