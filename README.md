# EVE Hauler

A free website that helps EVE Online players decide what to haul between trade hubs. Unofficial and not affiliated with the makers of EVE Online.

- [Design](docs/specs/2026-12-23-eve-hauler-design.md)
- [Plan](docs/plans/2026-12-24-eve-hauler-plan.md), and [Phase 2](docs/plans/2027-01-01-phase-2-plan.md) in full
- [Runbook](docs/runbook.md): setting up, deploying and fixing the live site

## Working on it

Needs Node 26 (`nvm use`) and `bzip2`, which macOS and most Linux systems have.

```bash
npm ci
npm run check
```

`npm run check` runs linting, type checks, tests and builds. After a build, the browser tests run against the real Worker with saved prices:

```bash
npx playwright install chromium
npm run test:browser
```

Every pull request runs both.

To try the page with made-up markets, run `npm start -w apps/site` and use the switch in the corner. For real prices, refresh once, copy them into the local bucket, and also run the Worker:

```bash
STORE=folder DATA_DIR=data node apps/refresh/src/main.ts --once
(cd apps/worker && node scripts/seed-local.ts ../../data/public)
npm start -w apps/worker
```

| Folder             | What it holds                                          |
| ------------------ | ------------------------------------------------------ |
| `packages/trading` | Every trading rule. No network, file or screen code.   |
| `apps/refresh`     | Downloads market orders and publishes the price files. |
| `apps/worker`      | Serves the site and prices, and alerts when stale.     |
| `apps/site`        | The website. Plans trips in the browser.               |
| `e2e`              | Browser tests, and the market samples they use.        |
