# ADR-002: IndexedDB primary persistence

**Status:** Accepted

## Decision

Use IndexedDB through Dexie as the authoritative persistence store. localStorage
is never used as a database or silent fallback.

## Rationale

IndexedDB offers structured, queryable, transactional local storage with enough
capacity for a longer experiment and is available in every supported browser.

## Consequences

Schema and backup migrations require tests. The app must explain eviction risk
and request persistent storage when the browser supports it.
