# EVE Hauler

A free website that helps EVE Online players decide what to haul between trade hubs. Unofficial and not affiliated with the makers of EVE Online.

- [Design](docs/specs/2026-12-23-eve-hauler-design.md)
- [Plan](docs/plans/2026-12-24-eve-hauler-plan.md)

## Working on it

Needs Node 26 (`nvm use`).

```bash
npm ci
npm run check
```

`npm run check` runs linting, type checks, tests and builds. The same command runs on every pull request.

| Folder             | What it holds                                          |
| ------------------ | ------------------------------------------------------ |
| `packages/trading` | Every trading rule. No network, file or screen code.   |
| `apps/refresh`     | Downloads market orders and publishes the price files. |
| `apps/worker`      | Serves the site and prices, and alerts when stale.     |
| `apps/site`        | The website. Plans trips in the browser.               |
