# Market samples

Real prices from two times of day, trimmed to about 90 items each. They are in the same layout as the published files, so the browser tests serve them as they are.

| Sample  | Orders from      | EVE time                 | Source                                                                                          |
| ------- | ---------------- | ------------------------ | ----------------------------------------------------------------------------------------------- |
| `quiet` | 29 December 2026 | 06:10, few pilots online | ESI, through the refresh job                                                                    |
| `busy`  | 28 December 2026 | 19:15, peak evening      | EVE Ref's saved copy of the same ESI orders, put through the refresh job's own summarising code |

Sales history for both runs up to 28 December 2026. Each sample keeps every item planned from Jita to Dodixie with the default settings at the time, which had a 5% minimum return, the 40 best left out, and up to six for each reason a trade is hidden. At that minimum, the plan from the trimmed files is identical to the plan from the full ones. At today's 10% default, this was checked again for `quiet` only.

The buy orders are in the files ending in `-buy.json`, for the items each hub file already had. Both samples take them from EVE Ref, through the same summarising code. For `busy` it is the same copy as the prices. For `quiet` it is the copy saved on 29 December 2026 at 06:15, so those buy orders were saved a few minutes apart from the prices, and up to 7 minutes later. The items were chosen for listing, so a plan that sells right away earns less here than with the full files.

`packages/trading/test/sample.test.ts` locks the plans. If a trading rule changes on purpose, work the items below out again before changing that test.

## Three listed items worked out by hand

Default settings: Jita to Dodixie, 60,000 m³, 2B ISK, 10% minimum return, no skills or standings. So sales tax is 7.5%, the broker fee is 3%, and 89.5% of a sale is kept. The formulas are in sections 5.2 to 5.5 of the design.

### Cryostatic Estimator, `quiet`

Bought from three price levels.

| Step              | Working                                                   | Result            |
| ----------------- | --------------------------------------------------------- | ----------------- |
| Sale price        | lower of 5,099,000 (cheapest there) and 4,698,500 (usual) | 4,698,500         |
| Most worth buying | Jita orders below 4,698,500 × 0.895 = 4,205,157.50        | all 300 listed    |
| Quantity          | 20% × 3 days × 28.83 a day = 17.298, rounded down         | 17                |
| Purchase          | 1 × 3,483,000 + 13 × 3,484,000 + 3 × 3,485,000            | 59,230,000        |
| Sale              | 17 × 4,698,500                                            | 79,874,500        |
| Sales tax         | 79,874,500 × 0.075                                        | 5,990,587.50      |
| Broker fee        | 79,874,500 × 0.03                                         | 2,396,235         |
| **Profit**        | 79,874,500 − 5,990,587.50 − 2,396,235 − 59,230,000        | **12,257,677.50** |
| Days to sell      | (0 at or below our price + 17) ÷ 28.83                    | 0.59              |
| Competition       | 0 orders updated in 24 hours                              | Low               |

### Pulse-Mimic Circuitry, `quiet`

Limited by the orders that leave a profit, not by sales.

| Step              | Working                                                 | Result            |
| ----------------- | ------------------------------------------------------- | ----------------- |
| Sale price        | lower of 59,000 and 50,635                              | 50,635            |
| Most worth buying | below 50,635 × 0.895 = 45,318.33: only the 40,070 order | 1,994             |
| Quantity          | lower of 1,994 and 20% × 3 × 8,353 = 5,011              | 1,994             |
| Purchase          | 1,994 × 40,070                                          | 79,899,580        |
| Sale              | 1,994 × 50,635                                          | 100,966,190       |
| Sales tax         | 100,966,190 × 0.075                                     | 7,572,464.25      |
| Broker fee        | 100,966,190 × 0.03                                      | 3,028,985.70      |
| **Profit**        | 100,966,190 − 7,572,464.25 − 3,028,985.70 − 79,899,580  | **10,465,160.05** |
| Days to sell      | (0 + 1,994) ÷ 8,353                                     | 0.24              |
| Competition       | 2 orders updated in 24 hours                            | Low               |

### Sisters Expanded Probe Launcher, `busy`

Medium competition, which counts for half when choosing the load but never changes the profit shown. It returns 7.5% of its cost, so it is planned with a 5% minimum return instead of the default.

| Step              | Working                                            | Result         |
| ----------------- | -------------------------------------------------- | -------------- |
| Sale price        | lower of 38,450,000 and 38,160,000                 | 38,160,000     |
| Most worth buying | Jita orders below 38,160,000 × 0.895 = 34,153,200  | all 241 listed |
| Quantity          | 20% × 3 × 13.63 = 8.178, rounded down              | 8              |
| Purchase          | 8 × 31,780,000                                     | 254,240,000    |
| Sale              | 8 × 38,160,000                                     | 305,280,000    |
| Sales tax         | 305,280,000 × 0.075                                | 22,896,000     |
| Broker fee        | 305,280,000 × 0.03                                 | 9,158,400      |
| **Profit**        | 305,280,000 − 22,896,000 − 9,158,400 − 254,240,000 | **18,985,600** |
| Days to sell      | (0 + 8) ÷ 13.63                                    | 0.59           |
| Competition       | 5 orders updated in 24 hours                       | Medium         |

## Two items sold right away, worked out by hand

Both are from `busy`, sold to buy orders on arrival: 60,000 m³, 2B ISK, no skills. There is no broker fee, so 92.5% of a sale is kept after the 7.5% sales tax. Jita to Amarr has no item of either kind: its only two trades are one unit each.

### Liquid Ozone, Jita to Dodixie

Limited by the buy order, not by stock. Default 10% minimum return.

| Step              | Working                                                                       | Result           |
| ----------------- | ----------------------------------------------------------------------------- | ---------------- |
| Buy orders        | 93,722 at 100. The next pays 88.03 × 0.925 = 81.43, below the cheapest, 81.82 | 1 order          |
| Most worth buying | Jita orders below 100 × 0.925 = 92.50                                         | all 22,370,962   |
| Quantity          | lowest of 93,722 wanted, 22,370,962 listed and 60,000 ÷ 0.4 = 150,000         | 93,722           |
| Purchase          | 408 × 81.82 + 93,314 × 81.83                                                  | 7,669,267.18     |
| Sale              | 93,722 × 100                                                                  | 9,372,200        |
| Sales tax         | 9,372,200 × 0.075                                                             | 702,915          |
| **Profit**        | 9,372,200 − 702,915 − 7,669,267.18                                            | **1,000,017.82** |
| Return            | 1,000,017.82 ÷ 7,669,267.18                                                   | 13.0%            |
| Competition       | 2 orders updated in 24 hours                                                  | Low              |

### Pyerite, Amarr to Jita

Sold to two buy orders. It returns 2.8% of its cost, so it is planned with a 2% minimum return, and as the only item in the load. This is the first hub pair with an item that sells to two orders. No pair in `busy` has one at the default 10%.

| Step               | Working                                                               | Result           |
| ------------------ | --------------------------------------------------------------------- | ---------------- |
| Quantity           | 60,000 ÷ 0.01, fewer than the 120,056,546 listed at 12.81             | 6,000,000        |
| First order        | all 2,775,639 at 14.24, which keeps 14.24 × 0.925 = 13.17 a unit      | 2,775,639        |
| Second order       | the other 3,224,361 of 102,986,476 at 14.23, which keeps 13.16 a unit | 3,224,361        |
| Purchase           | 6,000,000 × 12.81                                                     | 76,860,000       |
| Sale               | 2,775,639 × 14.24 + 3,224,361 × 14.23 = 39,525,099.36 + 45,882,657.03 | 85,407,756.39    |
| Sales tax          | 85,407,756.39 × 0.075                                                 | 6,405,581.73     |
| **Profit**         | 85,407,756.39 − 6,405,581.73 − 76,860,000                             | **2,142,174.66** |
| Average sale price | 85,407,756.39 ÷ 6,000,000                                             | 14.23            |
| Competition        | 8 orders updated in 24 hours                                          | Medium           |
