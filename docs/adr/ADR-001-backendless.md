# ADR-001: Backendless GitHub Pages application

**Status:** Accepted

## Decision

OptionsLab runs entirely in the browser and deploys as static assets to GitHub
Pages. No account, API, telemetry endpoint, server function, or cloud database is
part of the MVP runtime.

## Rationale

The product is an educational paper-trading tool over private local data. A static
PWA minimizes cost, operating burden, credentials, and attack surface while
supporting offline use.

## Consequences

Storage and recovery are browser-scoped, so users must use backups to move data.
Real market data and cross-device sync are future, separately reviewed decisions.
