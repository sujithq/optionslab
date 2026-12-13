# OptionsLab

OptionsLab is a local-first, educational options paper-trading PWA. It runs entirely
in the browser, uses IndexedDB for durable storage, and has no account, backend,
telemetry, real-money trading, or runtime market-data dependency.

The MVP supports independent experiments, long calls and puts, deterministic
fictional markets, user-entered stock observations, manual time controls, an
append-only financial ledger, and versioned JSON backup and restore.

## Product boundaries

- Default experiment: EUR 10,000, three calendar months, 100-share multiplier.
  EUR and USD can be selected when creating each experiment.
- Instruments: long calls and long puts only.
- Cash amounts are integer minor currency units.
- Positions and balances are rebuildable from an immutable transaction ledger.
- Expiration and exercise use simplified cash settlement.
- Fictional prices and option quotes are model-generated educational values,
  not real quotes or investment recommendations.
- User-entered stock observations remain local, unverified as-of values. There
  is no market-data fetch, verification, or foreign-exchange conversion.
- Calendar and sandbox experiments are independent.

See [the roadmap](docs/roadmap.md) for postponed functionality and
[domain-model.md](docs/domain-model.md) for the financial invariants.

## Local development

Requirements: Node.js 22 LTS and npm 10 or newer.

```bash
npm ci
npm run dev
```

For a local environment that uses the Microsoft package proxy, pass it explicitly
when installing:

```bash
npm ci --registry=https://packagefeedproxy.microsoft.io/npm/
```

The project does not commit `.npmrc` or machine-specific credentials. GitHub
Actions use the public npm registry and the portable `package-lock.json`.

## Quality commands

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

`npm test` covers domain, component, and IndexedDB integration behavior.
`npm run test:e2e` runs Chromium against the production preview.

## Market and observation modes

An experiment can contain both deterministic fictional underlyings and
user-entered observed stocks. In Market, choose **Add asset** and enter an
observed stock's ticker, name, currency, price, model-volatility assumption, and
as-of date. A ticker can be added only once per portfolio, and its currency must
match the portfolio. Observations do not undergo FX conversion.

For an editable starting point, choose **Data source → yfinance ticker suggestion
(offline)**. Select a ticker and choose **Use suggestion** to fill in its name,
price, currency, and observation date. Change any field (including the ticker)
before choosing **Add observed stock**. The picker includes dated historical
examples; it does not look up today's price. You can also [prepare a snapshot
with your own tickers](docs/yfinance.md).

New observations append to history; they do not overwrite earlier entries.
Their date cannot be later than the portfolio simulation date or earlier than
the latest recorded observation. A valuation uses the latest observation on or
before simulation time and displays how stale that value is when the simulation
advances. OptionsLab does not fetch, update, or independently verify these
prices, and manual stock input never changes option premiums into live market
quotes: option values remain theoretical model outputs. A user can separately
enter a manual execution premium when recording a paper trade.

## Architecture

- `src/domain`: React- and storage-independent financial rules.
- `src/application`: use cases that coordinate domain logic and repositories.
- `src/infrastructure`: Dexie, backup validation, and local adapters.
- `src/features`: responsive application screens.
- `src/components`: accessible shared UI primitives.

Start with [architecture.md](docs/architecture.md), then read:

- [domain model](docs/domain-model.md)
- [pricing engine](docs/pricing-engine.md)
- [persistence](docs/persistence.md)
- [backup format](docs/backup-format.md)
- [roadmap](docs/roadmap.md)

## GitHub Pages and PWA paths

The app uses hash routing, so screen navigation never requests nested paths from
GitHub Pages. The deployment workflow obtains the effective `base_path` from
the official `configure-pages` action, normalizes its trailing slash, and gives
that same value to Vite, the generated PWA files, and production E2E tests.
Manifest URLs, the generated service worker, static assets, and the PWA scope
therefore follow the Pages configuration automatically.

When a Pages custom domain (CNAME) is configured, its site is served at `/`, so
production URLs use the configured domain, for example
`https://optionslab.quintelier.dev/`. Without a custom domain, repository Pages
uses the project subpath `https://sujithq.github.io/optionslab/` with
`base_path` set to `/optionslab/`. Changing the custom-domain setting and
redeploying updates the build path; do not hardcode `BASE_PATH` for production.
Local development defaults to `/`.

GitHub Pages must use **Settings > Pages > Build and deployment > Source:
GitHub Actions**. After the branch is merged to `main`, the deployment workflow
can be run by a push to `main` or manually from **Actions > Deploy to GitHub
Pages > Run workflow**. Configure or remove the CNAME under the Pages settings;
the custom domain is owned by that Pages configuration rather than by the Vite
build.

The deployment workflow uses official `configure-pages`, `upload-pages-artifact`,
and `deploy-pages` actions, grants only the permissions needed for Pages, and
verifies the generated index, manifest, service worker, and precached assets
against the configured base path before uploading `dist`. CI performs that
verification and the E2E flow at both `/` and `/optionslab/`. Service-worker
updates never modify IndexedDB, so app updates preserve financial data.

## Privacy and storage

All portfolio data, including manual observation history, remains in the
current browser profile. Export a complete schema-v2 JSON backup from Settings
when data must be moved or retained independently of browser storage. Import
migrates supported schema 0 and 1 files, then performs a full replacement with
strict schema, reference, currency, provenance, and transaction validation
followed by explicit destructive confirmation.

Browsers can evict local storage and do not guarantee that a download completed
successfully. OptionsLab requests persistent storage where supported and displays
this limitation in the application.

## License

[MIT](LICENSE)
