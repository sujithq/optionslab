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
User-entered observations are private local inputs, not fetched or verified
market data. External market feeds and cross-device sync are future, separately
reviewed decisions.

GitHub Pages deployments use the path reported by `actions/configure-pages`.
A configured custom domain/CNAME deploys at `/`, while repository Pages deploys
below the repository subpath. Production build and PWA paths must come from that
action output rather than a hardcoded repository path.
