# EVE Hauler: design

Status: approved 2026-12-23
Date: 2026-12-23

EVE Hauler is a free website that helps EVE Online players decide what to haul between trade hubs, and shows where a hub is running out of something. It succeeds the defunct EVETrade. The workflow should feel familiar to people who used that site, but the code, design, name and text are all new.

Items marked **(call)** are choices made while writing this document. They have not been discussed and are easy to change.

## 1. Why build it

Traders lost a tool they liked. The tools that replaced it are many, but none of those we looked at clearly leads with the question a hauler actually asks: *"I'm in Jita with 60,000 m³ and 2B ISK. What should I load, and will it still sell when I arrive?"*

The site answers two questions:

1. **What should I load?** (Trip planner)
2. **Where is something running out?** (Supply gaps)

It earns repeat visits with three promises:

- **Every number can be explained.** Opening an item shows the prices, fees and data age behind its profit.
- **Results are realistic by default.** Weak trades are hidden, with a count and a reason.
- **No login, scan limits or popups.**

### Goals

- A player gets a load they can realistically buy, fit, afford and sell.
- Prices refresh every 5 minutes. The slowest acceptable refresh is 20 minutes.
- The age of the data is visible on every results page.
- The site is fully usable on a phone and with a keyboard.
- It can run permanently on free services. The only expected cost is an optional domain, about $11 a year.

### Not goals for the first release

- Station trading, EVE login, alerts, player structures, or hubs beyond the five.
- Working out what an item costs to manufacture. Builders type in their own cost.
- Technical analysis, full industry planning or appraisals. Other tools cover these.

### What would make this a failure

- Showing a profit that is wrong or can't be explained.
- Presenting old or incomplete prices as current.
- Needing a paid service to keep running.

## 2. Who it is for

| User | What they need |
|---|---|
| **Hauler (first priority)** | A complete load for one trip, within cargo space and budget |
| **Gap filler** | Items a hub is short of, and the best hub to buy them from |
| **Builder** | Gaps they can manufacture for, using their own build cost |

## 3. First release

### Included

- Five hubs: Jita, Amarr, Dodixie, Rens and Hek, at their main trading stations
- Trip planner, with "List and wait" and "Sell right away"
- Supply gaps, by hauling or by building
- Taxes and fees by skill and standing
- Order depth, liquidity, competition and low-stock checks
- Trap filtering, with counts and reasons
- Warning when a load depends too much on one item or few buyers
- Sortable results, column choices and CSV download
- Shareable links and remembered settings
- Shopping list that can be pasted into the game's multibuy window
- Search-friendly pages, short guides, anonymous counts and a feedback form

### Afterwards

| When | Features |
|---|---|
| **Next** | Recheck my load, station trading with buy-side competition, return trips, route danger, saved searches |
| **Later** | EVE login, price and undercut alerts, more regions, player structures, estimated build costs, filtering supply gaps by blueprints you own |

The blueprint filter depends on EVE login: blueprints are imported automatically, because players own too many to enter by hand. Login stays optional, and everything else works without it.

## 4. Screens

The approved direction is a light blue-grey page with dark ink and amber, a drawn cargo hold, and sortable tables that turn into cards on phones. The final colors, type and logo are settled in a separate visual design step during the build.

### 4.1 Header, on every page

Site name, Trip planner, Supply gaps, and the age of the prices, such as "Prices 3 min old". When the data comes from two hubs with different ages, it shows the older one **(call)**.

### 4.2 Trip planner

One joined strip of fields that never wraps on desktop and becomes a two-by-two grid on phones:

```
| From  Jita | To  Dodixie | Cargo space, m³  60,000 | Budget, ISK  2B | Plan trip |
```

Budget accepts short forms such as `2B`, `500M` and `750k`.

"Selling and other options" opens the less common choices:

| Option | Default |
|---|---|
| How I'll sell: List and wait, or Sell right away | List and wait |
| I can update orders: Rarely, Daily or Often | Rarely |
| Maximum number of items | 10 |
| Minimum return on cost | 10% |
| Skills and standings | Untrained, no standings |

Below the strip, from top to bottom:

1. **Totals:** expected profit, cost of the load, space used, and how it will be sold. The route isn't shown, because the page is about profit and haulers between the main hubs know the way.
2. **Warnings**, if any (section 5.8).
3. **Cargo hold:** each item is a container sized by its volume, with free space left visible.
4. **The load**, as a sortable table: item, quantity, buy at, sell at, m³, stock there, competition, profit.
5. **Actions:** copy shopping list, copy link, download CSV.
6. **Other trades:** realistic items that didn't make the load, in the same table.
7. **Hidden trades:** for example "7,361 hidden: 5,538 rarely sell, 1,147 have too much stock and competition". Each reason can be opened.

Changing a field after the first plan updates the result straight away.

**Leaving items out.** Every item in the load has a "Leave out" button, and so do the items a warning names. The trip is planned again at once from the prices on the page, so other trades can take the space and budget, and other quantities may change. A message says what happened to the profit and offers to undo it. "Left out of this plan", under the actions, lists the items and puts back one or all of them.

Items left out belong to one route and last until the page is reloaded, through new settings and newer prices. They are never saved, because a forgotten choice would quietly lower every later plan.

### 4.3 Supply gaps

Fields: hub to supply, buy from (any hub by default), stock below (3 days), and sells at least (5M ISK a day).

Three filters: **All gaps**, **Haul from another hub** and **Build it myself**. The build filter shows only items that can be manufactured, with an editable cost for each. Profit updates as the cost is typed, and costs are remembered on that device. It starts from the best purchase price, labelled as a starting point and not a build cost **(call)**.

Columns: item, stock left against usual stock, where to get it or build cost, usual price, competition, profit.

A gap with no worthwhile source hub is still listed under "All gaps", marked "No good source right now", because a builder may be able to fill it.

Each gap with a worthwhile source hub has a **Plan this trip** link. It opens the trip planner with From set to that source and To set to the hub being supplied, and keeps the visitor's own cargo space, budget and other settings.

### 4.4 Opening an item

Both screens open the same panel under the row:

- **How the profit is worked out:** sale, purchase or build cost, sales tax, broker fee, profit.
- **Days of stock at each hub:** all five hubs, with **Buy here** and **Sell here** labelled in words.
- **Context:** units sold a day, cheapest price now against the usual price, sell orders updated in the last 3 and 24 hours, expected days to sell, and what one price change would cost.
- **Orders used:** the price levels that make up the quantity.
- **Something look wrong?** Opens the feedback form with the item, route and price time attached.

### 4.5 Other pages

- One page for each of the 20 hub pairs and each of the 5 hubs' supply gaps
- Guides: how profit is calculated, how taxes and fees work, what a supply gap is
- About, with the legal notices and data sources
- Privacy, with the off switch for anonymous counts

### 4.6 Empty and error states

| Situation | What the visitor sees |
|---|---|
| No realistic trades | Which limit ruled out the most trades, and what to change |
| Prices older than 20 minutes | A clear warning above the results, which remain usable |
| Prices older than 2 hours **(call)** | A stronger warning that the results shouldn't be relied on |
| Prices can't be loaded | A plain message and a retry button; previous results stay if there are any |
| Newer prices arrive | "Newer prices available" with an update button; the plan never changes by itself |
| Bad value in a link | The default is used and the page says which value was ignored |

## 5. Trading rules

This is the part that must be right. It lives in one shared library with no network or screen code, used by the refresh job and the site.

All quantities are whole units. All ISK values stay unrounded until they are displayed.

### 5.1 Words used below

| Term | Meaning |
|---|---|
| **Usual price** | Median of the daily highest sale price over the last 30 days with sales. The average price is not used, because it mixes sales to buy orders with sales from sell orders. |
| **Units sold a day** | Estimated units bought from sell orders: for each day, `volume × (average − lowest) ÷ (highest − lowest)`, kept between 0 and 1 times the volume. If the highest and lowest are within 0.1%, half the volume is used. Summed and divided by 30, **counting days with no sales as zero**. |
| **Fair stock** | Units on sale at the hub at up to 1.2 × the usual price |
| **Days of stock** | Fair stock ÷ units sold a day |
| **Usual stock** | Median of the hub's recorded daily fair stock, up to the last 30 days |

Sales history covers a whole region, not just the hub. The site says so in its guide.

### 5.2 Taxes and fees

| Charge | Formula | Applies to |
|---|---|---|
| Sales tax | `7.5% × (1 − 0.11 × Accounting)` | Every sale |
| Broker fee | `3% − 0.3% × Broker Relations − 0.03% × faction standing − 0.02% × corporation standing`, at least 100 ISK an order | Orders that wait on the market |
| Price change | `(50% − 6% × Advanced Broker Relations) × broker fee % × new value + broker fee % × any increase in value` | Changing an order; shown for information, not deducted |

Skill levels are 0 to 5 and standings are −10 to 10. Standings are the base values, before skills. Defaults are untrained, so the site understates profit until the visitor enters their skills. Buying from existing sell orders has no broker fee.

Hub stations belong to different factions and corporations, so standings are entered per hub **(call)**.

The rates come from EVE University's wiki. They must be checked against the game before launch.

### 5.3 Buying

Purchases fill the source hub's sell orders from the cheapest up. The price shown is the average for the quantity bought, not just the cheapest order.

### 5.4 Selling

**Sell right away:** fills the destination's buy orders from the highest down, after sales tax. It stops when the next unit would lose money. Buy orders count only if their range covers the hub station, and an order's minimum quantity is respected.

**List and wait:** the planned sale price is the lower of the cheapest current sell order and the usual price. If nothing is on sale, it is the usual price. Sales tax and broker fee are deducted. A temporarily high price therefore never inflates the profit.

### 5.5 How much to bring

| Case | Limit per item |
|---|---|
| List and wait | 20% of 3 days' sales |
| List and wait, low stock at the destination | 50% of 3 days' sales |
| Sell right away | What the buy orders will take at a profit |

These limits stop a load from flooding a market. If the limit is below one unit, one unit is allowed only when it should sell within 5 days. Otherwise the item is hidden as too slow **(call)**.

Expected days to sell is `(fair stock priced at or below ours + our quantity) ÷ units sold a day`.

### 5.6 Hidden trades

For "List and wait", an item is hidden for the first of these reasons that applies:

1. **Rarely sells:** sold on fewer than 8 of the last 14 days.
2. **Too much stock and competition:** more than 5 days of sales listed within 2% of the cheapest price, and competition is Medium or High.
3. **Only profitable at today's high price:** loses money at the planned price but would profit at the current one.
4. **Unclear price:** the usual price is more than 1.5 times the median average price over the same 30 days, so there is no reliable sale price **(call)**.
5. **Too slow:** even one unit would take more than 5 days to sell.
6. **Low return:** profit is below the visitor's minimum return on cost **(call)**.

Rules 4 to 6 were added after trying the first three on real data. Without them, one Jita to Amarr load included an item showing a 704% return, whose average sale price was actually below its purchase price. "Unclear price" also applies to supply gaps.

Rule 2 first applied whatever the competition. It was relaxed after comparing saved prices over three periods of 4, 11 and 89 hours, between December 28 and January 2. Each trade had passed every other rule:

| Competition and stock | Undercut after 11 hours | After 89 hours | Over a day of sales listed cheaper after 89 hours |
|---|---|---|---|
| Low, up to 5 days | 14% | 33% | 26% |
| Low, over 5 days | 21% | 46% | 42% |
| Medium, up to 5 days | 45% | 56% | 44% |
| Medium, over 5 days | 55% | 74% | 70% |

So with low competition, a lot of stock is no riskier than the Medium items that were already shown. How far over 5 days it is made little difference. This doesn't show whether goods sold, and it covers one holiday week, so check it on more days.

For "Sell right away", an item is hidden if every profitable buy order needs more units than the trip can bring.

### 5.7 Competition

Based on sell orders at the hub created or changed in the last 24 hours. ESI updates an order's timestamp when its price changes.

| Orders updated in 24 hours | Rating |
|---|---|
| 0–2 | Low |
| 3–9 | Medium |
| 10 or more | High |

In our test, items with 0–1 updates were undercut within 3 hours 13% of the time, against 72% for items with 20 or more.

Medium starts at 3 because that is where the risk jumps. Between the evening of December 28 and the next morning, 11 hours later, the cheapest price fell below the planned price for 19% of realistic trades with 2 updates, 40% with 3 and 39% with 4. That is one night of data. The cut-offs need checking on more days before launch.

The visitor's answer to "I can update orders" changes which items are picked **(call)**:

| Answer | Effect |
|---|---|
| Rarely | High is left out; Medium counts for half when ranking, and so does Low with more than 5 days of sales listed (5.6) |
| Daily | High counts for half when ranking |
| Often | No effect |

This affects ranking only. The profit shown is never adjusted. Items left out appear under Other trades with the reason.

### 5.8 Building the load

The planner picks quantities that earn the most while staying within cargo space, budget and the maximum number of items. It uses packaged volume, so a packaged Raven is 50,000 m³ and not 470,000 m³.

An exact answer isn't required. The method must:

- never exceed any limit;
- give the same answer for the same input;
- reach at least 95% of the best possible profit on small test cases that can be solved exactly **(call)**;
- finish in under 300 ms on a mid-range phone **(call)**.

It warns when:

- one item takes more than 40% of the money spent **(call)**;
- "Sell right away" relies on one or two buy orders for more than 40% of the profit **(call)**;
- a listed item already has more than 5 days of sales within 2% of the cheapest price. One warning covers all of them and names the one with the most.

Each of these warnings can be closed. It stays closed on that route while it is about the same items, and comes back when it is about another one, when the visitor leaves the page, or after a reload. It is never saved. Warnings about old prices can't be closed.

### 5.9 Supply gaps

An item is a gap at a hub when all of these are true:

1. It sold on at least 18 of the last 30 days.
2. It sells at least the chosen ISK a day (units sold a day × usual price).
3. It has less than the chosen days of stock.
4. Its fair stock is at most 40% of the hub's usual stock.

**Low stock** in the trip planner means the same thing, using the default values of 5M ISK and 3 days.

For hauling, the source is the hub that gives the highest profit for the suggested quantity and has at least 7 days of its own stock. Profit uses the usual price. The suggested quantity is 50% of 3 days' sales.

In our test, 92% of gaps were still open after 1 day and 67% after 10 days.

### 5.10 Jumps

Jumps are used only to tell which buy orders reach a hub (section 5.4). They are counted, not systems, so the start system isn't included, and security doesn't matter.

The trip itself shows no route or jumps. Older links that hold a route still open, and the route in them is passed over.

### 5.11 Trial of these rules

The rules were run on the December 24 snapshot, with 60,000 m³, 2B ISK, 10 items, untrained skills and "Rarely":

| Route | Realistic items | Load profit | Load cost |
|---|---|---|---|
| Jita to Amarr | 240 | 238M | 1.96B |
| Jita to Dodixie | 190 | 210M | 1.58B |
| Amarr to Jita | 135 | 302M | 1.99B |
| Jita to Hek | 179 | 465M | 2.00B |
| Dodixie to Rens | 120 | 117M | 547M |

This is one quiet moment, and it assumes everything sells at the planned price. It shows the rules give sensible results, not what a player will earn. Usual stock was estimated from two earlier snapshots.

## 6. How it is built

### 6.1 Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **Prepared files, planning in the browser** | Cheap and quick; needs care with download size | **Chosen** |
| Server with a database | Familiar and better for accounts; about $14–48 a month and more to maintain | Rejected for now |
| GitHub Actions as the refresh host | Free, but runs can be dropped, and GitHub's terms discourage this use | Rejected |

For the refresh job, Oracle's free server was chosen over a home computer and Cloudflare's $5 plan. Those two are the backups.

### 6.2 Parts

```
ESI ──> Refresh job ──> Price files ──> Visitor's browser
        (Oracle, free)   (Cloudflare R2)   (Angular site, plans the trip)
EVE Ref ─┘                                      │
                                                └─> Small API ──> D1 database
                                                    (counts and feedback only)
Freshness check (Cloudflare, scheduled) ──> alerts the owner
```

| Part | Job |
|---|---|
| **Trading library** | All rules in section 5. TypeScript, no outside dependencies on network or screen. |
| **Refresh job** | Downloads, checks, summarizes and publishes prices. An ordinary Node program in a container, so it runs anywhere. |
| **Site** | Angular, prepared in advance as static pages. |
| **Small API** | Accepts counts and feedback. Also serves price files while the site is on a free address. |
| **Freshness check** | Runs separately from the refresh job, so it still works when the job fails. |

Angular was chosen because the owner knows it well. A lighter framework would load somewhat faster, but price files are expected to matter more to loading time.

### 6.3 Refresh job

Each cycle, for each region:

1. Wait until ESI's `Expires` time has passed, then download every page, with at most 8 connections a region.
2. Remove duplicate order IDs.
3. **Check the result.** Every page must have arrived and share one `Last-Modified` time. The order count must be at least 70% of that region's median over the last day **(call)**.
4. If it passes, summarize and publish that hub. If not, retry once, then keep the last good file.

Hubs are published separately, so one failed region doesn't hold up the others.

**Respecting ESI:** the job sends a User-Agent with the site name, version and a contact link, never a personal email address. It pins a compatibility date, obeys `Retry-After`, and pauses when less than 20% of the rate allowance remains **(call)**. It never requests data before it expires.

**Measured load:** 952 pages, about 1,900 of 12,000 tokens per refresh, or 48% of the allowance at 5 minutes. The download took 15 seconds with 6 connections a region. Processing took about 2 seconds and 0.6 GB of memory without optimization.

Once a day the job also:

- downloads sales history from EVE Ref, falling back to ESI's slower history endpoint;
- records each hub's fair stock;
- checks for new static data and rebuilds item names, volumes, manufacturable items and the jumps between systems if it changed.

To avoid waiting weeks for usual stock, the first records are filled in from EVE Ref's archived market snapshots.

### 6.4 Files

| File | Contents | Changes |
|---|---|---|
| **Index** | Current hub and buy file names, data time and check result for each hub | Every refresh; cached for 30 seconds at most |
| **Hub prices** | For each item: up to 15 sell price levels, usual price, units sold a day, days sold, fair and usual stock, updates in 3 and 24 hours. Its list of buy orders is published empty | Every refresh; each version gets a new name and is never edited |
| **Buy orders** | For each item: up to 20 single buy orders that reach the hub, highest price first, each with its price, units left and minimum. Orders with fewer units left than their minimum are left out | With the hub prices, named after them with `-buy` added |
| **Items** | Name, packaged volume, whether it can be manufactured | When game data changes |
| **Stock history** | One small file per hub per day | Daily |

Hub price and buy files include only items sold on at least 10 of the last 30 days in one of the five regions. Buy orders have their own file so that only visitors who sell right away download them.

Measured on 1 January 2027, compressed: the five hub price files come to 1.77 MB, each 0.24 to 0.47 MB, and a trip downloads two of them. The five buy files come to 0.97 MB, each 0.08 to 0.44 MB.

If the price levels in the file run out before the quantity is filled, the planner uses only what is listed. It never assumes more stock at the same price.

The last 12 versions of each hub file and its buy file are kept, about an hour, so a bad release can be rolled back **(call)**. Every file carries a format version. The site refuses a version it doesn't understand and asks the visitor to reload.

### 6.5 Links and saved settings

Trips have readable addresses, such as `/haul/jita/dodixie?cargo=60000&budget=2000000000`. The "Copy link" button adds the items left out (4.2), by type ID, such as `&without=34-2048`. The address bar doesn't, so that a reload brings them back. IDs that don't exist are skipped. A link holds the trip settings but not skills or standings, which are personal **(call)**. The page tells the visitor that results use current prices and their own skills.

Settings, skills and build costs are stored only in the visitor's browser.

## 7. Staying free

| Service | Free allowance | Expected use |
|---|---|---|
| Oracle server | 2 processors, 12 GB of memory | One small server |
| Cloudflare static pages | Unlimited | All pages |
| Cloudflare R2 | 10 GB, 1M writes, 10M reads a month | Under 1 GB, about 175,000 writes, 4 reads for a first plan and more as below |
| Cloudflare Workers | 100,000 requests a day | Counts and feedback; also price files on a free address, enough for at most about 25,000 one-plan visits a day |
| Cloudflare D1 | 100,000 row writes a day | A handful per visitor each month |

A first plan makes 4 price requests: the index, the items and two hubs. Buy orders add 1, the first opened item adds up to 3 for the other hubs, and looking for newer prices adds more. Each is one Worker request and one R2 read.

**Rule:** no feature in the first release may depend on a paid service.

R2 is the one service that could bill for extra use, so a usage alert is set up before launch. Before relying on Oracle, we size the server so it isn't treated as idle, and we test moving the job to another machine.

While building, the site uses a free Cloudflare address. The owner decides before launch whether to buy evehauler.com. The address is a setting, and on a switch the old address redirects to the new one.

## 8. Counts, feedback and search

### Anonymous counts

The browser remembers only the last month it was counted. On the first visit of a new month it reports "one visitor", and whether it was also counted the month before. Planned trips are counted as a total.

Only totals are stored, with no ID, IP address or trip details. Counting is off if the visitor turns it off or their browser sends a Global Privacy Control signal **(call)**. Cloudflare Web Analytics covers page views.

### Page views

Cloudflare adds its script to the pages of evehauler.com by itself, and the site only allows it. Checked on January 2, 2027: it sets no cookies, and sends the address of the page without the trip settings. A page view is counted when a page opens, and not when the visitor changes hubs or settings on it, so the views of a trip are mostly visits from links and searches. Visitors who block the script aren't counted. The About page says what is counted.

### Feedback

A message, an optional contact field, and the item, route and price time if opened from a profit panel. Cloudflare Turnstile and a rate limit block spam. Messages are treated as plain text everywhere. The owner reads them in the Cloudflare dashboard, and they are deleted after 12 months **(call)**.

### Search

The 25 hub pages, guides and About page are prepared in advance with their own titles, descriptions and useful text. Links with trip settings point search engines to the plain page. There is a sitemap.

## 9. Security, privacy and accessibility

- Values from links, files and forms are checked before use, and nothing from them is inserted as HTML.
- A strict content security policy is set. The only script allowed from elsewhere is Cloudflare's for page views.
- The refresh server's storage key can write only to the price file bucket. Keys never enter the repository.
- The server accepts no public web traffic.
- The site meets WCAG 2.2 AA: full keyboard use, visible focus, no meaning by color alone, and touch targets of about 44 pixels.

## 10. Legal

- The EVE Developer License Agreement applies. The owner needs an EVE account in good standing and a monitored email address.
- The site stays free. A donation link may cover running costs but unlocks nothing. There are no ads.
- The footer carries the current trademark notice and says the site is unofficial. The studio is now called Fenris Creations, though the agreement still says CCP.
- No EVE logos or game artwork are used.
- "EVE" in the name is common among fan sites but isn't explicitly permitted. If asked to rename, the owner would need to comply, so the name is kept in one setting.
- No code, styling, images or text is reused from EVETrade, and none of its accounts, IDs or addresses.

## 11. Testing and monitoring

**Trading library**
- Worked examples for every formula, calculated by hand, including fee limits, the 100 ISK minimum and whole-unit rounding
- Rules that must always hold: limits are never exceeded, more budget or space never lowers the best profit on exactly solvable cases, better skills never lower the profit of the same load
- A test for each EVETrade mistake found in the audit, such as assembled ship volume and jumps off by one
- Saved real market data from a busy and a quiet period, with reviewed results

**Refresh job:** missing pages, mixed timestamps, sudden drops in orders, rate limits, ESI downtime and interrupted uploads, all against a fake ESI

**Site:** main journeys in a real browser on desktop and phone sizes, plus automated accessibility checks

**Every change** runs type checks, linting, tests and a build before it can be merged.

**Monitoring:** the freshness check runs every 5 minutes. It alerts the owner when any hub is more than 20 minutes old, and again when it recovers. Alerts go to a private Discord channel **(call)**. A small status section on the About page shows each hub's last update and recent missed refreshes.

## 12. To check before launch

| Check | Why |
|---|---|
| Tax and fee rates in the game | Current source is a community wiki |
| Competition cut-offs on more days | Based on two days of data |
| Gap and quantity limits on more days | Based on one month |
| Oracle server for a full week at 5 minutes | Not tested yet |
| Consent rules for the visitor count in the UK and EU | Not confirmed |
| Trademark notice wording | Studio name has changed |

## 13. Left to the builder

Repository layout, library choices within the parts above, the planning method, the exact file format, and the final visual details within the approved direction.

## Sources

- ESI: [rate limits](https://developers.eveonline.com/docs/services/esi/rate-limiting/), [best practices](https://developers.eveonline.com/docs/services/esi/best-practices/)
- [EVE Developer License Agreement](https://developers.eveonline.com/license-agreement)
- Taxes and fees: [EVE University](https://wiki.eveuniversity.org/Trading)
- History and archived orders: [EVE Ref](https://data.everef.net/)
- [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [GitHub Actions terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)
