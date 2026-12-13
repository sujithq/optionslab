# Copilot instructions for OptionsLab

## Hard boundaries

- Keep runtime behavior backendless, private, offline-capable, and free of
  telemetry, accounts, credentials, external market APIs, and unsafe HTML.
- Use strict TypeScript. Do not add `any`, `@ts-ignore`, or non-null assertions
  unless a narrow comment proves the need.
- The append-only transaction ledger is the financial source of truth.
- Persist monetary values as integer minor units. Do not accumulate financial
  cash in floating point.
- Keep all domain code independent of React, Zustand, Dexie, and browser APIs.
- Scope portfolio data through explicit `portfolioId` at every storage and service
  boundary. Never add an "active portfolio" fallback inside a repository.
- Make financial, import, and expiration writes atomic in Dexie.

## Repository conventions

- Prefer small domain functions, named exported types, and exhaustive switches.
- Use named constants for default experiment/pricing values.
- Use `createOptionsLabDatabase` factories in tests rather than the singleton.
- Validate file input with Zod and reject unknown fields; never execute imported
  content or render it as HTML.
- Keep provider interfaces available, but the MVP implementation must remain
  deterministic and local.
- Add a focused test for every financial branch and documented edge case.
- Keep dependencies minimal; add a package only for a concrete runtime/test need.
- Commit `.github` workflows with no machine registry configuration.

## Commands

Run the smallest relevant checks while iterating. Before completion, run:

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Documentation

Update README and `docs/` when changing a public boundary, persistence schema,
backup schema, pricing assumption, PWA base path, or MVP scope. Update the
corresponding ADR rather than silently contradicting an existing decision.
