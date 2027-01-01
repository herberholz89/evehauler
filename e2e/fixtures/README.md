# Market samples

Real prices from two times of day, trimmed to about 90 items each. They are in the same layout as the published files, so the browser tests serve them as they are.

| Sample  | Orders from      | EVE time                 | Source                                                                                          |
| ------- | ---------------- | ------------------------ | ----------------------------------------------------------------------------------------------- |
| `quiet` | 29 December 2026 | 06:10, few pilots online | ESI, through the refresh job                                                                    |
| `busy`  | 28 December 2026 | 19:15, peak evening      | EVE Ref's saved copy of the same ESI orders, put through the refresh job's own summarising code |

Sales history for both runs up to 28 December 2026. Each sample keeps every item planned from Jita to Dodixie with the default settings at the time, which had a 5% minimum return, the 40 best left out, and up to six for each reason a trade is hidden. At that minimum, the plan from the trimmed files is identical to the plan from the full ones. At today's 10% default, this was checked again for `quiet` only.

`packages/trading/test/sample.test.ts` locks both plans. If a trading rule changes on purpose, work the three items below out again before changing that test.

## Three items worked out by hand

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
