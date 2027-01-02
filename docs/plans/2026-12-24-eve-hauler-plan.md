# EVE Hauler Implementation Plan

> **For whoever builds this:** use superpowers:subagent-driven-development or superpowers:executing-plans to work through it task by task. Steps use checkboxes for tracking.

**Goal:** Put a trustworthy trip planner online with live prices, then add the rest of the first release in small, usable phases.

**Architecture:** A refresh job downloads ESI market orders, checks them and publishes small price files to Cloudflare R2. A static Angular site loads two of those files and plans the trip in the browser. One Cloudflare Worker serves the site and price files, and separately watches how old the prices are. All trading rules live in one shared library.

**Tech stack:** Node 26 LTS, TypeScript 6.0, npm workspaces, Angular 22, Vitest 4, fast-check, Playwright with axe, ESLint, Prettier, Wrangler 4, aws4fetch, Docker.

**Spec:** [2026-12-23-eve-hauler-design.md](../specs/2026-12-23-eve-hauler-design.md). Section numbers below refer to it.

## Phases

| Phase | What you can do when it's finished | Spec |
|---|---|---|
| **1. First working version** | Plan a "List and wait" trip between any two hubs using live prices, on a free address | 4.1, 4.2 (part), 5.1–5.8 (part), 5.10, 6, 7, 11 |
| **2. Full trip planner** | Sell right away, see the cargo hold, share links, copy a shopping list, see why trades are hidden | 4.2, 4.4, 4.6, 5.4, 5.6–5.8, 6.5 |
| **3. Supply gaps** | Find what a hub is short of, and haul or build it | 4.3, 5.5, 5.9 |
| **4. Ready for visitors** | Final look and logo, hub pages, guides, anonymous counts, feedback form | 4.5, 8, 9 |
| **5. Launch checks** | Everything in section 12 is checked, and the owner decides on the domain | 7, 10, 12 |

Phase 1 is planned in full below. Phases 2 to 5 are outlined at the end. Each gets its own detailed plan when the one before it is finished, so it can use what we learned.

## Global constraints

- Node 26, TypeScript `>=6.0 <6.1` (Angular 22 requires it), Vitest `^4.1` (the Workers test tools require it).
- No feature may depend on a paid service.
- All quantities are whole units. ISK is only rounded for display.
- `packages/trading` has no network, file, clock or screen code. Times are passed in.
- Prices are never requested from ESI before `Expires`. Requests use `X-Compatibility-Date: 2026-11-19` and the User-Agent `EVEHauler/<version> (+<site address>)`, with no personal email.
- No code, text, styling or images from `evetrade_original`. Nothing in this repository refers to that folder's files.
- Keys and webhook addresses never enter the repository.
- WCAG 2.2 AA, and colour is never the only signal.
- Work happens on a branch per phase. Commits are authored only by `herberholz89`. Nothing is pushed without the owner's approval, and commit messages carry no tool attribution.

## Review focus

Situations the spec implies that are most likely to trip up a real visitor. Each has a test in the task named.

1. **ESI is down for daily maintenance.** The last good prices stay up with their true age, and refreshes resume on their own. (Task 7)
2. **A tab is left open for hours, then used again.** Its price files have been deleted, so the site reloads the index and tries once more. (Task 9)
3. **Odd money and cargo entries:** `2b`, `1.5B`, `2,000,000`, blank, `0`, `-5`, `abc`. Valid forms work, and others get a message beside the field. (Task 9)
4. **The same hub chosen twice.** The site asks for a different hub instead of planning nothing. (Task 9)
5. **An item is so cheap or common that 15 price levels don't cover the quantity.** The plan uses only the units listed. (Task 3)

## File layout

```
packages/trading/src/
  hubs.ts        hub names and IDs
  fees.ts        sales tax, broker fee, price-change fee
  history.ts     usual price and units sold a day
  files.ts       published file types and their checks
  evaluate.ts    is one item worth hauling, and why not
  plan.ts        picks the load
apps/refresh/src/
  esi.ts         downloads one region
  check.ts       accepts or rejects a download
  static-data.ts item list, routes, buy-order reach
  sales.ts       daily sales history
  summarize.ts   orders to a hub price file
  store.ts       local folder or R2
  publish.ts     writes files in a safe order
  cycle.ts       one full refresh; main.ts repeats it
apps/worker/src/
  index.ts       serves /prices/*, runs the scheduled check
  freshness.ts   decides when to alert
apps/site/       Angular site
e2e/             browser tests
docs/runbook.md  how to run, move and fix it
```

---

# Phase 1: First working version

**Included:** all five hubs, "List and wait", skills and standings, competition rating, hidden-trade counts, profit breakdown, five-hub stock, price age, stale-price alerts.

**Left for later:** selling to buy orders, cargo hold drawing, low-stock label, share links, CSV, shopping list, final visual design.

## Needed from the owner

Tasks 1 to 9 need no accounts. Task 10 needs:

- a Cloudflare account with R2 turned on (it asks for a payment method);
- an Oracle Cloud account with one free server;
- a private Discord channel with a webhook address;
- agreement to the EVE Developer License Agreement.

The owner creates these and enters all keys.

---

### Task 1: Project foundation and automatic checks

**Files:** Create `package.json`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc`, `.nvmrc`, `.gitignore`, `README.md`, `.github/workflows/ci.yml`, `packages/trading/{package.json,tsconfig.json,src/hubs.ts,src/index.ts,test/hubs.test.ts}`

**Interfaces:**
- Produces: `type HubId = 'jita' | 'amarr' | 'dodixie' | 'rens' | 'hek'`; `HUBS: Record<HubId, { name: string; regionId: number; systemId: number; stationId: number }>`; `HUB_IDS: HubId[]`. The package is named `@evehauler/trading`.
- Produces root scripts: `lint`, `typecheck`, `test`, `build`, and `check`, which runs all four.

- [ ] **Step 1: Set up the workspace** with the versions above. `.gitignore` covers `node_modules`, `dist`, `.angular`, `.idea`, `.env*`, `data/`, `test-results`.
- [ ] **Step 2: Write the failing test**

```ts
test('hubs use the main trading stations', () => {
  expect(HUBS.jita).toEqual({ name: 'Jita', regionId: 10000002, systemId: 30000142, stationId: 60003760 });
  expect(HUBS.amarr).toEqual({ name: 'Amarr', regionId: 10000043, systemId: 30002187, stationId: 60008494 });
  expect(HUBS.dodixie).toEqual({ name: 'Dodixie', regionId: 10000032, systemId: 30002659, stationId: 60011866 });
  expect(HUBS.rens).toEqual({ name: 'Rens', regionId: 10000030, systemId: 30002510, stationId: 60004588 });
  expect(HUBS.hek).toEqual({ name: 'Hek', regionId: 10000042, systemId: 30002053, stationId: 60005686 });
});
```

- [ ] **Step 3: Run `npm test`.** Expected: fails, `HUBS` is not defined.
- [ ] **Step 4: Add `hubs.ts`**, export it from `index.ts`, and run `npm run check`. Expected: passes.
- [ ] **Step 5: Add CI.** On pull requests and pushes to `main`: `npm ci`, then `npm run check`, with read-only repository permissions.
- [ ] **Step 6: Commit** `set up workspace and checks`

---

### Task 2: Fees and sales history

**Files:** Create `packages/trading/src/{fees,history}.ts`, tests alongside in `packages/trading/test/`

**Interfaces:**
- Produces: `Skills { accounting; brokerRelations; advancedBrokerRelations }` (each 0–5), `Standings { faction; corporation }` (each −10 to 10)
- Produces: `salesTaxRate(accounting: number): number`, `brokerFeeRate(brokerRelations: number, standings: Standings): number`, `brokerFee(orderValue: number, rate: number): number`, `priceChangeFee(oldValue: number, newValue: number, rate: number, advancedBrokerRelations: number): number`
- Produces: `DailySale { date: string; average: number; highest: number; lowest: number; volume: number }`
- Produces: `summarizeSales(sales: DailySale[], dates: string[]): SalesSummary | null`, where `dates` is the 30 days oldest first, and `SalesSummary { usualPrice; medianAverage; soldPerDay; daysSold14; daysSold30 }`. Returns `null` if nothing sold.

- [ ] **Step 1: Write the failing fee tests**

```ts
test('rates from section 5.2', () => {
  expect(salesTaxRate(0)).toBeCloseTo(0.075);
  expect(salesTaxRate(5)).toBeCloseTo(0.03375);
  expect(brokerFeeRate(0, { faction: 0, corporation: 0 })).toBeCloseTo(0.03);
  expect(brokerFeeRate(5, { faction: 10, corporation: 10 })).toBeCloseTo(0.01);
  expect(brokerFeeRate(0, { faction: -10, corporation: -10 })).toBeCloseTo(0.035);
});
test('broker fee is at least 100 ISK', () => {
  expect(brokerFee(1_000, 0.03)).toBe(100);
  expect(brokerFee(1_000_000, 0.03)).toBeCloseTo(30_000);
});
test('changing a price from 60,000 to 70,000 ISK', () => {
  expect(priceChangeFee(60_000, 70_000, 0.0188, 4)).toBeCloseTo(530.16);
});
test('skills outside 0 to 5 are rejected', () => {
  expect(() => salesTaxRate(6)).toThrow(RangeError);
});
```

- [ ] **Step 2: Write the failing history tests**

```ts
const dates = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const day = (date: string, average: number, lowest: number, highest: number, volume: number) => ({ date, average, lowest, highest, volume });

test('days without sales count as zero', () => {
  const s = summarizeSales([day(dates[29], 15, 10, 20, 600)], dates)!;
  expect(s.soldPerDay).toBeCloseTo(10);          // half of 600, over 30 days
  expect(s).toMatchObject({ usualPrice: 20, medianAverage: 15, daysSold14: 1, daysSold30: 1 });
});
test('half the volume is used when high and low match', () => {
  expect(summarizeSales([day(dates[0], 10, 10, 10, 300)], dates)!.soldPerDay).toBeCloseTo(5);
});
test('usual price ignores one wild day', () => {
  const s = summarizeSales([day(dates[0], 9, 8, 10, 1), day(dates[1], 9, 8, 11, 1), day(dates[2], 9, 8, 9000, 1)], dates)!;
  expect(s.usualPrice).toBe(11);
});
test('sales outside the window are ignored', () => {
  expect(summarizeSales([day('2026-10-01', 15, 10, 20, 600)], dates)).toBeNull();
});
```

- [ ] **Step 3: Run `npm test -w packages/trading`.** Expected: fails, functions are not defined.
- [ ] **Step 4: Implement both files** from the formulas in 5.1 and 5.2. Run again. Expected: passes.
- [ ] **Step 5: Commit** `add fee and sales history rules`

---

### Task 3: Judge one item

**Files:** Create `packages/trading/src/{files,evaluate}.ts` and tests

**Interfaces:**
- Consumes: everything from Task 2
- Produces in `files.ts`:

```ts
type SellLevel = [price: number, quantity: number];                        // cheapest first, at most 15
type BuyLevel = [price: number, quantity: number, minQuantity: number];    // highest first, at most 10
interface ItemPrices extends SalesSummary {
  sell: SellLevel[]; buy: BuyLevel[];
  nearStock: number;          // units within 2% of the cheapest price, from the full order book
  fairStock: number;          // units at up to 1.2 x usual price, from the full order book
  usualStock: number | null;  // null until Phase 3
  updated3h: number; updated24h: number;
}
interface HubFile { formatVersion: 1; hub: HubId; dataTime: string; items: Record<string, ItemPrices> }
interface PriceIndex { formatVersion: 1; hubs: Partial<Record<HubId, { file: string; dataTime: string; publishedAt: string }>> }
interface ItemInfo { typeId: number; name: string; volume: number; buildable: boolean }
interface RouteInfo { jumps: number; lowestSecurity: number }
interface StaticFile { formatVersion: 1; items: ItemInfo[]; routes: Record<`${HubId}-${HubId}`, { highSec: RouteInfo; shortest: RouteInfo }> }
parseHubFile(value: unknown): HubFile; parsePriceIndex(value: unknown): PriceIndex; parseStaticFile(value: unknown): StaticFile   // throw FileFormatError
```

- Produces in `evaluate.ts`:

```ts
interface TripSettings { from: HubId; to: HubId; cargoM3: number; budgetIsk: number; maxItems: number; minReturn: number;
  updates: 'rarely' | 'daily' | 'often'; skills: Skills; standings: Standings }
type HiddenReason = 'rarely-sells' | 'stock-ahead' | 'high-price-only' | 'unclear-price' | 'too-slow' | 'low-return';
type Competition = 'Low' | 'Medium' | 'High';
interface Candidate { item: ItemInfo; levels: SellLevel[]; limit: number; sellPrice: number; competition: Competition; stockAhead: number; soldPerDay: number }
type Verdict = { kind: 'candidate'; candidate: Candidate } | { kind: 'hidden'; reason: HiddenReason } | { kind: 'no-profit' };
interface Line { item: ItemInfo; quantity: number; levels: SellLevel[]; cost: number; averageBuy: number; sellPrice: number; sales: number;
  salesTax: number; brokerFee: number; profit: number; volume: number; daysToSell: number; competition: Competition }
competitionOf(updated24h: number): Competition
evaluate(item: ItemInfo, source: ItemPrices, destination: ItemPrices | undefined, settings: TripSettings): Verdict
priceLine(candidate: Candidate, quantity: number, settings: TripSettings): Line
```

`limit` is the smaller of the 5.5 limit and the units that still earn a profit in the listed levels. An item with no destination entry has no recent sales, so it is `rarely-sells`.

- [ ] **Step 1: Write the failing tests.** Start from this good trade and change one thing per test:

```ts
const settings: TripSettings = { from: 'jita', to: 'dodixie', cargoM3: 60_000, budgetIsk: 2e9, maxItems: 10, minReturn: 0.05,
  updates: 'rarely', skills: { accounting: 0, brokerRelations: 0, advancedBrokerRelations: 0 }, standings: { faction: 0, corporation: 0 } };
const item = { typeId: 1, name: 'Widget', volume: 2, buildable: false };
const base = { buy: [], usualPrice: 200, medianAverage: 190, soldPerDay: 100, daysSold14: 14, daysSold30: 30, nearStock: 50, fairStock: 50, usualStock: null, updated3h: 0, updated24h: 2 };
const source: ItemPrices = { ...base, sell: [[100, 40], [110, 1000]] };
const dest: ItemPrices = { ...base, sell: [[200, 50]] };
```

| Test | Change | Expected |
|---|---|---|
| good trade | none | candidate, `limit` 60, `sellPrice` 200, competition `Low` |
| profit adds up | `priceLine(candidate, 60)` | cost 6,200; sales 12,000; tax 900; broker fee 360; profit 4,540; volume 120; `daysToSell` 1.1 |
| high price is not trusted | destination sells at 390 | `sellPrice` 200 |
| nothing on sale there | destination `sell: []`, stocks 0 | candidate, `sellPrice` 200 |
| rarely sells | `daysSold14: 7` | hidden, `rarely-sells` |
| too much ahead | `nearStock: 501` | hidden, `stock-ahead` |
| only today's price works | source sells at 185, destination at 390 | hidden, `high-price-only` |
| unclear price | `medianAverage: 130` | hidden, `unclear-price` |
| too slow | `soldPerDay: 0.1`, nothing on sale | hidden, `too-slow` |
| low return | source sells at 175 | hidden, `low-return` |
| no profit at any price | source sells at 500 | `no-profit` |
| levels run out | source `sell: [[100, 5]]` | `limit` 5 |
| competition edges | 4, 5, 9, 10 | Low, Medium, Medium, High |
| wrong file version | `formatVersion: 2` | `FileFormatError` |

- [ ] **Step 2: Run the tests.** Expected: fail, functions are not defined.
- [ ] **Step 3: Implement.** Check reasons in the order of 5.6. Run again. Expected: passes.
- [ ] **Step 4: Commit** `add trade checks and profit breakdown`

---

### Task 4: Build the load

**Files:** Create `packages/trading/src/plan.ts`, `packages/trading/test/{plan.test.ts,plan.property.test.ts}`

**Interfaces:**
- Consumes: `Candidate`, `Line`, `TripSettings`, `evaluate`, `priceLine`
- Produces: `Trip { load: Line[]; others: { line: Line; reason: 'contested' | 'did-not-fit' }[]; hidden: Record<HiddenReason, number>; profit: number; cost: number; volume: number }`
- Produces: `planTrip(items: ItemInfo[], source: HubFile, destination: HubFile, settings: TripSettings): Trip`

**Method:** score each candidate by weighted profit against the share of space and budget it uses. Fill greedily, allowing part quantities, under several weightings of space against budget. Keep the best result, then try swapping each loaded item for each of the top 50 left out. Ties go to the lower type ID so results repeat. Weights come from 5.7 and affect ranking only.

- [ ] **Step 1: Write the failing example tests:** cargo limits quantity; budget limits quantity; `maxItems: 1` picks the most profitable item; High competition is left out as `contested` under "rarely" and included under "often"; Medium loses to an equal Low item under "rarely"; an empty market gives an empty load and zero totals.
- [ ] **Step 2: Write the failing property tests** with fast-check, 300 runs each:
  - volume, cost and number of items never exceed the limits, and quantities are positive whole numbers;
  - the same input in a different item order gives the same load;
  - with up to 5 items, limits up to 6 units and "often", profit is at least 95% of the best found by trying every combination;
  - better Accounting or Broker Relations never lowers the profit of the same line.
- [ ] **Step 3: Run the tests.** Expected: fail, `planTrip` is not defined.
- [ ] **Step 4: Implement and run again.** Expected: passes.
- [ ] **Step 5: Check the speed.** Add a test with 11,000 generated items that finishes in under 300 ms on CI. A real phone is checked in Task 10.
- [ ] **Step 6: Commit** `add trip planning`

---

### Task 5: Download prices safely

**Files:** Create `apps/refresh/{package.json,tsconfig.json}`, `apps/refresh/src/{esi,check}.ts`, tests, `apps/refresh/test/fake-esi.ts`

**Interfaces:**
- Produces: `Order` (ESI's order fields, unchanged) and `Snapshot { regionId: number; orders: Order[]; lastModified: Date; expires: Date }`
- Produces: `EsiClient` with `constructor(options: { fetch; sleep; now; userAgent: string; maxConnections?: number })` and `regionOrders(regionId: number): Promise<Snapshot>`; errors `IncompleteSnapshot` and `RateLimited { retryAfterSeconds }`
- Produces: `checkSnapshot(snapshot: Snapshot, recentCounts: number[]): { ok: true } | { ok: false; reason: string }`

- [ ] **Step 1: Write the failing tests** against the fake ESI:
  - three pages are combined, and an order on two pages is kept once;
  - every request carries the compatibility date and User-Agent;
  - no more than 8 requests are open at once;
  - a page that returns 502 is retried twice with a growing wait, then throws `IncompleteSnapshot`;
  - pages with different `Last-Modified` values throw `IncompleteSnapshot`;
  - a 429 with `Retry-After: 30`, or a 420, throws `RateLimited` with no immediate retry;
  - below 20% of `X-Ratelimit-Limit` remaining, it stops and throws `RateLimited`;
  - `checkSnapshot`: 69 orders against a median of 100 is rejected, 70 is accepted, and an empty history accepts any non-empty snapshot.
- [ ] **Step 2: Run the tests.** Expected: fail.
- [ ] **Step 3: Implement and run again.** Expected: passes.
- [ ] **Step 4: Commit** `add market download with checks`

---

### Task 6: Game data and sales history

**Files:** Create `apps/refresh/src/{static-data,sales}.ts`, tests, small fixtures

**Interfaces:**
- Consumes: `ItemInfo`, `StaticFile`, `summarizeSales`
- Produces: `buildStaticData(source: { types; blueprints; systems; stargates }): { file: StaticFile; distance(fromSystem: number, toSystem: number): number }`
- Produces: `loadStaticData(dataDir: string, fetch): Promise<…same…>`, which downloads again only when the build number in `_sde.jsonl` changes
- Produces: `loadSales(dataDir: string, today: string, fetch): Promise<Map<number, Map<number, SalesSummary>>>`, keyed by region then item

**Sources:** `https://sde.evetech.net/tranquility/latest/{types,blueprints,mapSolarSystems,mapStargates,_sde}.jsonl`, and `https://data.everef.net/market-history/YYYY/market-history-YYYY-MM-DD.csv.bz2`, unpacked with the system `bzip2`. Days already downloaded are reused.

- [ ] **Step 1: Write the failing tests:**
  - a Raven is 50,000 m³, an item with no packaged volume uses its normal volume, and unpublished items are left out;
  - manufactured products are marked buildable;
  - jumps are counted, not systems;
  - a system with security 0.45 is allowed on a high-sec route, and 0.44 is not;
  - the 30-day window ends on the latest day with a full file, because the newest file can be nearly empty (under 10% of the previous day's rows);
  - a day missing from EVE Ref is skipped without failing, and if more than 5 of 30 are missing the previous summary is kept.
- [ ] **Step 2: Implement.** Expected: tests pass.
- [ ] **Step 3: Check against real data** with `npm run static-data -w apps/refresh`. Expected jumps, high-sec then shortest: Jita–Amarr 34/11, Jita–Dodixie 15/12, Jita–Rens 24/15, Jita–Hek 19/9, Amarr–Dodixie 25/14, Amarr–Rens 15/11, Amarr–Hek 21/15, Dodixie–Rens 14/10, Dodixie–Hek 8/8, Rens–Hek 6/6. A game update may change these. To check a difference, use ESI's current `POST /route/{from}/{to}` with `X-Compatibility-Date: 2026-11-19`, which gave 34 for Jita–Amarr and 15 for Jita–Dodixie. The older `GET` version uses an outdated map and says 45 for Jita–Amarr.
- [ ] **Step 4: Commit** `add game data and sales history`

The slower ESI history fallback from 6.3 is built in Phase 5, when we know how reliable EVE Ref is.

---

### Task 7: Summarize, publish and repeat

**Files:** Create `apps/refresh/src/{summarize,store,publish,cycle,main}.ts`, `apps/refresh/Dockerfile`, tests

**Interfaces:**
- Consumes: Tasks 5 and 6, `HubFile`, `PriceIndex`
- Produces: `summarizeHub(input: { hub: HubId; snapshot: Snapshot; sales: Map<number, SalesSummary>; include: Set<number>; distance; now: Date }): HubFile`
- Produces: `Store { put(key, body, options: { cacheControl: string }): Promise<void>; get(key): Promise<string | null>; list(prefix): Promise<string[]>; delete(key): Promise<void> }` with `FolderStore` and `R2Store`
- Produces: `publishHub(store: Store, file: HubFile, now: Date): Promise<void>`, `publishStatic(store, file: StaticFile)`, `runCycle(deps): Promise<CycleReport>`

**Files published:** `index.json` (cached 30 seconds), `static.json` (1 hour), `hubs/<hub>/<dataTime>.json` (1 year, never changed), `stock/<hub>/<date>.json` (fair stock by item, once a day). The daily stock file starts now so that Phase 3 has history to use.

- [ ] **Step 1: Write the failing summary tests:** sell orders count only at the hub station; prices are merged by level, sorted, and cut to 15 and 10; `nearStock` and `fairStock` use every order, not only the listed levels; orders issued 2 and 23 hours ago count as 1 and 2; buy orders count when station, system, jump-range or region reach covers the hub; items sold on fewer than 10 of 30 days in every region are left out.
- [ ] **Step 2: Write the failing publishing tests:** the hub file is written before the index; if the hub file fails, the index is unchanged; publishing one hub keeps the others' entries; the newest 12 versions remain; running the daily stock step twice in a day writes once.
- [ ] **Step 3: Write the failing cycle tests** with a fake clock:
  - no region is requested before its `Expires`;
  - one region failing twice doesn't stop the other four;
  - ESI returning 503 for 30 minutes keeps the old files and times, then publishes again without a restart;
  - `RateLimited` waits the stated time.
- [ ] **Step 4: Implement.** `main.ts` reads `STORE`, `DATA_DIR`, `SITE_URL` and the R2 settings from the environment, logs one JSON line per cycle, and finishes the current write on shutdown. Expected: tests pass.
- [ ] **Step 5: Run it for real, locally:** `STORE=folder DATA_DIR=./data npm start -w apps/refresh -- --once`. Expected: five hub files, `index.json` and `static.json`, no errors, under 2 MB in total when compressed, and peak memory under 1 GB.
- [ ] **Step 6: Build the container and repeat Step 5 inside it.** The image runs as a non-root user and includes `bzip2`.
- [ ] **Step 7: Commit** `add refresh job`

---

### Task 8: Serve prices and watch their age

**Files:** Create `apps/worker/{package.json,wrangler.jsonc}`, `apps/worker/src/{index,freshness}.ts`, tests

**Interfaces:**
- Consumes: `parsePriceIndex`
- Produces: `checkFreshness(index: PriceIndex | null, previous: AlertState, now: Date): { state: AlertState; messages: string[] }`, where `AlertState { lateHubs: HubId[] }`
- Produces: `GET /prices/<key>`, serving `index.json`, `static.json` and `hubs/*` from the R2 binding `PRICES`

**Setup:** static site files come from the browser output folder in `apps/site/dist`, `run_worker_first` is `["/prices/*"]`, and the schedule is `*/5 * * * *`. Alert state is kept in R2 as `monitor/state.json`, which is not served. `DISCORD_WEBHOOK_URL` is a secret.

- [ ] **Step 1: Write the failing tests:**
  - a hub 20 minutes old gives no alert, and 21 minutes gives one;
  - it doesn't alert again while still late, and sends one message on recovery;
  - a missing or unreadable index alerts for all five hubs in one message;
  - if Discord fails, the state isn't saved, so the next run tries again;
  - `/prices/monitor/state.json`, `/prices/stock/…` and unknown keys return 404, and anything but GET or HEAD returns 405;
  - cache times match Task 7.
- [ ] **Step 2: Implement.** Add security headers to site files through `_headers`: a content security policy allowing only the site's own files (turn off Angular's inlined critical styles so none needs an exception), `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. Expected: tests pass.
- [ ] **Step 3: Commit** `serve prices and alert when stale`

---

### Task 9: Trip planner page

**Files:** Create the Angular app in `apps/site/`, with `src/app/prices/price.service.ts`, `src/app/settings/{settings.service,amount}.ts`, `src/app/trip/{trip-page,trip-form,trip-table,item-panel}.ts`, `src/app/shell/header.ts`, `src/app/about/about-page.ts`, and tests

**Interfaces:**
- Consumes: `planTrip`, `parse*File`, all types from Tasks 3 and 4
- Produces: `PriceService.load(from: HubId, to: HubId): Promise<{ source: HubFile; destination: HubFile; statics: StaticFile }>` and `PriceService.hub(id: HubId): Promise<HubFile>`
- Produces: `parseAmount(text: string): number | null`, `formatIsk(value: number): string`, `ageText(dataTime: string, now: Date): string`

Uses standalone components, signals and `outputMode: "static"`. Plain, accessible styling follows the approved layout in 4.2. The final look comes in Phase 4.

- [ ] **Step 1: Write the failing helper tests**

```ts
test.each([['2B', 2e9], ['2b', 2e9], ['1.5B', 1.5e9], ['500M', 5e8], ['750k', 750_000], ['2,000,000', 2_000_000], [' 60000 ', 60_000]])('%s', (t, v) => expect(parseAmount(t)).toBe(v));
test.each(['', '0', '-5', 'abc', '2BB', '1.2.3', 'Infinity'])('%s is refused', t => expect(parseAmount(t)).toBeNull());
test('age is rounded down', () => expect(ageText('2026-12-24T10:00:00Z', new Date('2026-12-24T10:03:59Z'))).toBe('Prices 3 min old'));
```

- [ ] **Step 2: Write the failing service tests:** a missing hub file reloads the index and retries once; a second failure gives a "can't load prices" result; a wrong file version gives a "please reload" result.
- [ ] **Step 3: Write the failing page tests:**
  - bad amounts show a message beside the field and keep the last good plan;
  - choosing the same hub twice shows "Choose two different hubs";
  - the header shows the older of the two hubs' ages;
  - warnings appear past 20 minutes and past 2 hours (4.6);
  - totals match the table, and columns sort both ways;
  - opening an item shows sale, purchase, sales tax, broker fee and profit, and those lines add up;
  - all five hubs' days of stock appear, with "Buy here" and "Sell here" in words; the other three hub files load only when a panel is first opened;
  - hidden trades show a count for each reason in plain words;
  - settings and skills survive a reload, and damaged saved settings fall back to defaults.
- [ ] **Step 4: Implement until the tests pass.** Fields, defaults and columns come from 4.2; the "How I'll sell" and "Route" choices wait for Phase 2, and high-sec jumps are shown. The About page carries the unofficial-site and trademark notice from section 10, and names ESI and EVE Ref as sources.
- [ ] **Step 5: Try it with the real files from Task 7** at 1280 and 375 pixels wide. Expected: the fields never wrap on desktop, form a two-by-two grid on phones, and nothing scrolls sideways.
- [ ] **Step 6: Stress-test the page** with the `break-ui` skill (`break-ui trip planner + fix`). Use the longest real item names, trillion-ISK totals, one result, no results, a full load and missing prices, at 320, 375 and 1280 pixels and at 200% zoom. The longest names come from the Task 7 files. Expected: no Broken or Ugly findings remain. Design choices with more than one right answer are listed for the owner.
- [ ] **Step 7: Keep test data off the live site.** The "Demo data / Worst case" switch and its data load only in development. Add a test that searches the production build for both and finds neither.
- [ ] **Step 8: Commit** `add trip planner page`

---

### Task 10: Prove it end to end and put it online

**Files:** Create `e2e/trip.spec.ts`, `e2e/fixtures/`, `playwright.config.ts`, `.github/workflows/deploy.yml`, `docs/runbook.md`; modify `.github/workflows/ci.yml`

- [ ] **Step 1: Write the browser tests** against the built site and saved price files, on desktop and phone sizes: plan a trip, sort it, open an item, change the budget; do the same with only the keyboard; run axe on each state and expect no serious or critical problems.
- [ ] **Step 2: Add a reviewed market sample.** Save a trimmed real snapshot from a busy and a quiet time. Check three planned items by hand against the formulas, write that working in the fixture's README, and lock the results in a test.
- [ ] **Step 3: Add these to CI.** Expected: all checks pass.
- [ ] **Step 4: Write the runbook:** first-time setup, reading logs, what each alert means, rolling back prices, moving the job to another machine, replacing a leaked key.
- [ ] **Step 5: Owner creates the accounts** and enters the keys. The server's R2 key can reach only the price bucket. The deploy key can only deploy this Worker and lives in GitHub's secrets.
- [ ] **Step 6: Set up the server.** Pick a size that Oracle won't treat as idle, allow SSH with keys only, turn on automatic security updates, and run the container so it restarts after a reboot.
- [ ] **Step 7: Deploy to the free `workers.dev` address** through a manually started GitHub workflow that runs only after CI passes.
- [ ] **Step 8: Test failure on purpose.** Stop the job for 25 minutes. Expected: one Discord alert, a warning on the site, and one recovery message after restarting.
- [ ] **Step 9: Compare with the game.** Check five planned items' prices, volumes and taxes in the EVE client, and note any difference.
- [ ] **Step 10: Check speed on a real mid-range phone.** Expected: planning takes under 300 ms once prices have loaded.
- [ ] **Step 11: Let it run for 24 hours.** Expected: at least 95% of refreshes on time outside ESI maintenance, and ESI's remaining allowance never below 20%.
- [ ] **Step 12: Commit** `add browser tests, deployment and runbook`

**Phase 1 is finished when** a stranger can open the address on a phone, plan a trip on prices normally under 7 minutes old, see how each profit is worked out, and you hear about it if prices stop updating.

---

# Later phases

### Phase 2: Full trip planner

**Live since 2027-01-02 (UTC).** The checks in the game, on a phone and after 24 hours are still to come. Planned in full in [2027-01-01-phase-2-plan.md](2027-01-01-phase-2-plan.md), where they are steps 8 to 10 of Task 11.

- Sell right away, using buy-order depth, range and minimum quantities
- High-sec or shortest route
- Cargo hold drawing linked to the table
- Other trades and hidden trades lists, with reasons
- Warnings for loads that rely on one item or few buyers
- Shareable links, shopping list, CSV download and column choices
- "Newer prices available", and helpful empty results

**Finished when** every part of 4.2, 4.4 and 4.6 works, and a test covers each EVETrade mistake found in the audit.

### Phase 3: Supply gaps

- Usual stock, from the daily records and older EVE Ref snapshots
- Low-stock label and larger quantity limit in the trip planner
- Supply gaps page, with haul and build filters and saved build costs
- Best source hub for each gap
- Link from each haulable gap to the trip planner, with both hubs filled in

**Finished when** the gap list for a saved market sample matches results worked out separately.

### Phase 4: Ready for visitors

- Final colours, type, logo and spacing, using the front-end design skill
- A design review with the `impeccable` skill, once the final look is built and before the stress test: `critique`, then `audit`, then `polish`
  - Install it only when this step begins, for this project only and without its hooks
  - Change its description to "Use only when the owner or a plan step names impeccable", so ordinary interface work doesn't start it
  - Run each of the three commands once, in that order, as part of this step. The owner doesn't need to type them
  - When the step is finished, set `disable-model-invocation: true`, so that from then on only the owner can start it
  - The approved cargo hold design wins wherever its advice disagrees
- A second stress test with the `break-ui` skill, covering every page in its final look
- 25 hub pages, three guides, sitemap and page descriptions
  - A heading of its own for each route, and a homepage title that says what the site is for
  - Links from the homepage to the route pages
  - Link previews for Discord and Reddit, with an image in the final look
  - Google Search Console and Bing Webmaster Tools, once the sitemap is live
- Anonymous monthly counts with an off switch, and a privacy page
- Feedback form with spam protection
- Data status section

**Finished when** automated accessibility checks are clean, the stress test leaves no Broken or Ugly findings, and all main tasks work with a keyboard and a screen reader.

### Phase 5: Launch checks

- Every check in section 12 of the spec
- One full week at 5 minutes on Oracle, and a practice move to another machine
- ESI history fallback, if EVE Ref proves unreliable
- R2 usage alert
- Done early: evehauler.com is the address, `www` redirects to it, and the free address is turned off
- EVE forum post

**Finished when** the owner is happy to share the link publicly.
