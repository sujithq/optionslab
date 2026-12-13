# OptionsLab

OptionsLab is a local-first, educational options paper-trading PWA. It runs entirely
in the browser, uses IndexedDB for durable storage, and has no account, backend,
telemetry, real-money trading, or runtime market-data dependency.

The MVP supports independent experiments, long calls and puts, deterministic
simulated markets, manual time controls, an append-only financial ledger, and
versioned JSON backup and restore.

## Product boundaries

- Default experiment: EUR 10,000, three calendar months, 100-share multiplier.
- Instruments: long calls and long puts only.
- Cash amounts are integer minor currency units.
- Positions and balances are rebuildable from an immutable transaction ledger.
- Expiration and exercise use simplified cash settlement.
- Market prices and option quotes are fictional educational values, not real
  quotes or investment recommendations.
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
GitHub Pages. Production deployments set Vite's base path to `/optionslab/`.
Manifest URLs, the generated service worker, static assets, and the PWA scope
are derived from that base; local development uses `/`.

GitHub Pages must use **Settings > Pages > Build and deployment > Source:
GitHub Actions**. After the branch is merged to `main`, the deployment workflow
can be run by a push to `main` or manually from **Actions > Deploy to GitHub
Pages > Run workflow**. The expected URL is:

`https://sujithq.github.io/optionslab/`

The deployment workflow uses official `configure-pages`, `upload-pages-artifact`,
and `deploy-pages` actions, grants only the permissions needed for Pages, and
uploads `dist` as a Pages artifact. Service-worker updates never modify
IndexedDB, so app updates preserve financial data.

## Privacy and storage

All portfolio data remains in the current browser profile. Export a complete
JSON backup from Settings when data must be moved or retained independently of
browser storage. Import is a full replacement with schema, reference, and
transaction validation followed by explicit destructive confirmation.

Browsers can evict local storage and do not guarantee that a download completed
successfully. OptionsLab requests persistent storage where supported and displays
this limitation in the application.

## License

[MIT](LICENSE)
