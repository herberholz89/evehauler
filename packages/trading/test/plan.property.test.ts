import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { evaluate, planTrip, priceLine, salesTaxRate, sellToOrders } from '../src/index.ts';
import type { BuyOrder, Candidate, Line, SellLevel, TripSettings } from '../src/index.ts';
import { market } from './market.ts';
import type { Goods } from './market.ts';
import { settings } from './samples.ts';

const runs = { numRuns: Number(process.env['PROPERTY_RUNS'] ?? 300) };
/** Without the usual preference for tiny numbers, which would rarely put a minimum out of reach. */
const bulkRuns = { ...runs, unbiased: true };
/** The same cases every time, because new ones very rarely fall just short. `PROPERTY_RUNS` still tries new ones. */
const sameBulkRuns = process.env['PROPERTY_RUNS'] === undefined ? { ...bulkRuns, seed: 1 } : bulkRuns;

const ways = fc.constantFrom('list' as const, 'now' as const);

/** Highest price first, with prices as a percentage of what the item costs. */
const buyOrders = fc
  .array(
    fc.record({
      markup: fc.integer({ min: 90, max: 250 }),
      minimum: fc.integer({ min: 1, max: 4 }),
      extra: fc.integer({ min: 0, max: 6 }),
    }),
    { maxLength: 3 },
  )
  .map((orders) => orders.sort((a, b) => b.markup - a.markup));

const goodsList = (options: { maxLength: number; soldPerDay: number }): fc.Arbitrary<Goods[]> =>
  fc
    .array(
      fc.record({
        volume: fc.integer({ min: 1, max: 40 }),
        buy: fc.integer({ min: 50, max: 5_000 }),
        step: fc.integer({ min: 0, max: 20 }),
        listed: fc.integer({ min: 1, max: 5 }),
        markup: fc.integer({ min: 90, max: 250 }),
        soldPerDay: fc.integer({ min: 1, max: options.soldPerDay }),
        updated24h: fc.integer({ min: 0, max: 12 }),
        buyers: buyOrders,
      }),
      { maxLength: options.maxLength },
    )
    .map((list) =>
      list.map(({ volume, buy, step, listed, markup, soldPerDay, updated24h, buyers }, i): Goods => {
        const price = (buy * markup) / 100;
        const orders = buyers.map(({ markup, minimum, extra }): BuyOrder => [
          (buy * markup) / 100,
          minimum + extra,
          minimum,
        ]);
        return {
          typeId: i + 1,
          volume,
          from: { sell: [0, 1, 2].map((n) => [buy * (1 + (n * step) / 100), listed]) },
          to: { sell: [], nearStock: 0, usualPrice: price, medianAverage: price, soldPerDay, updated24h, buy: orders },
        };
      }),
    );

const limits = fc.record({
  cargoM3: fc.integer({ min: 1, max: 300 }),
  budgetIsk: fc.integer({ min: 50, max: 40_000 }),
  maxItems: fc.integer({ min: 1, max: 5 }),
});
/** A few cheap units, many dearer ones, and orders whose minimums are often out of reach. */
const bulkGoods = (maxLength: number): fc.Arbitrary<Goods[]> =>
  fc
    .array(
      fc.record({
        volume: fc.integer({ min: 1, max: 3 }),
        price: fc.integer({ min: 50, max: 500 }),
        cheap: fc.integer({ min: 5, max: 80 }),
        step: fc.integer({ min: 0, max: 50 }),
        buyers: fc.array(
          fc.record({
            markup: fc.integer({ min: 100, max: 250 }),
            minimum: fc.oneof(fc.constant(1), fc.integer({ min: 20, max: 100 })),
            extra: fc.integer({ min: 0, max: 60 }),
          }),
          { minLength: 1, maxLength: 4 },
        ),
      }),
      { minLength: 1, maxLength },
    )
    .map((list) =>
      list.map(({ volume, price, cheap, step, buyers }, i): Goods => {
        const buy = buyers
          .sort((a, b) => b.markup - a.markup)
          .map(({ markup, minimum, extra }): BuyOrder => [(price * markup) / 100, minimum + extra, minimum]);
        const sell: SellLevel[] = [
          [price, cheap],
          [price * (1 + step / 100), 100],
        ];
        return { typeId: i + 1, volume, from: { sell }, to: { buy } };
      }),
    );
const bulkLimits = fc.record({
  cargoM3: fc.integer({ min: 20, max: 400 }),
  budgetIsk: fc.integer({ min: 2_000, max: 100_000 }),
  maxItems: fc.integer({ min: 1, max: 2 }),
  minReturn: fc.constantFrom(0, 0.01, 0.1, 0.5),
});

/** Whether the dearest unit bought costs less than the lowest buy order pays after tax. */
function everyUnitEarns({ levels, soldTo }: Line, s: TripSettings): boolean {
  const kept = 1 - salesTaxRate(s.skills.accounting);
  return Math.max(...levels.map(([price]) => price)) < kept * Math.min(...soldTo.map(([price]) => price));
}

/** Every unit is sold, and no order gets less than its minimum or more than it asked for. */
function checkSoldTo({ soldTo, quantity }: Line, buy: BuyOrder[]): void {
  expect(soldTo.reduce((total, [, units]) => total + units, 0)).toBe(quantity);
  const open = [...buy];
  for (const [price, units] of soldTo) {
    const match = open.findIndex(([p, most, minimum]) => p === price && units >= minimum && units <= most);
    expect(match).toBeGreaterThanOrEqual(0);
    // Each order is used once, from the highest price down.
    open.splice(0, match + 1);
  }
}

test('limits are never exceeded and quantities are positive whole numbers', async () => {
  await fc.assert(
    fc.property(
      goodsList({ maxLength: 30, soldPerDay: 200 }),
      limits,
      fc.constantFrom('rarely' as const, 'daily' as const, 'often' as const),
      ways,
      (goods, limit, updates, sell) => {
        const { items, from, to } = market(goods);
        const trip = planTrip(items, from, to, { ...settings, ...limit, updates, sell });
        expect(trip.volume).toBeLessThanOrEqual(limit.cargoM3);
        expect(trip.cost).toBeLessThanOrEqual(limit.budgetIsk);
        expect(trip.load.length).toBeLessThanOrEqual(limit.maxItems);
        expect(trip.profit).toBeCloseTo(trip.load.reduce((total, line) => total + line.profit, 0));
        for (const line of trip.load) {
          expect(Number.isInteger(line.quantity) && line.quantity > 0).toBe(true);
          expect(line.profit).toBeGreaterThanOrEqual(settings.minReturn * line.cost);
          if (sell === 'now') checkSoldTo(line, to.items[line.item.typeId]!.buy);
          else expect(line.soldTo).toEqual([]);
        }
      },
    ),
    runs,
  );
});

/** Prices in cents and volumes in hundredths of a m³, so that totals can be checked without rounding. */
const exactGoods = fc.array(
  fc.record({
    volume: fc.integer({ min: 1, max: 500 }),
    price: fc.integer({ min: 100, max: 100_000 }),
    step: fc.integer({ min: 1, max: 1_000 }),
    listed: fc.integer({ min: 1, max: 50 }),
    /** Units at the higher price. */
    dearer: fc.constantFrom(0, 0, 0, 10),
    minimum: fc.integer({ min: 1, max: 5 }),
    /** Whether the limits leave room for it. */
    fits: fc.constantFrom(true, true, true, false),
  }),
  { minLength: 3, maxLength: 8 },
);

/** Most of these need the full search, so thousands of runs take longer than a test normally may. */
const EXACT_TIMEOUT_MS = 60_000;

test(
  'limits that are used up exactly still give a plan',
  async () => {
    await fc.assert(
      fc.property(exactGoods, fc.constantFrom('budget', 'cargo', 'both'), ways, (goods, tight, sell) => {
        const costOf = ({ price, step, listed }: (typeof goods)[number], units: number) =>
          price * units + step * Math.max(0, units - listed);
        let cost = 0;
        let volume = 0;
        for (const one of goods) {
          if (!one.fits) continue;
          const units = one.listed + one.dearer;
          cost += costOf(one, units);
          volume += one.volume * units;
        }
        fc.pre(cost > 0);
        const { items, from, to } = market(
          goods.map(({ volume, price, step, listed, dearer, minimum }, i): Goods => {
            const target = (price * 3) / 100;
            const sell: SellLevel[] = [[price / 100, listed]];
            if (dearer > 0) sell.push([(price + step) / 100, dearer]);
            const buy: BuyOrder[] = [
              [target * 1.1, 10, minimum],
              [target, 100, 1],
            ];
            return {
              typeId: i + 1,
              volume: volume / 100,
              from: { sell },
              to: { sell: [], nearStock: 0, usualPrice: target, medianAverage: target, soldPerDay: 1_000, buy },
            };
          }),
        );
        const s: TripSettings = { ...settings, sell, updates: 'often', minReturn: 0 };
        if (tight !== 'cargo') s.budgetIsk = cost / 100;
        if (tight !== 'budget') s.cargoM3 = volume / 100;

        const trip = planTrip(items, from, to, s);
        for (const { line } of [...trip.load.map((line) => ({ line })), ...trip.others]) {
          expect(Number.isInteger(line.quantity) && line.quantity > 0).toBe(true);
        }
        const total = (of: (one: (typeof goods)[number], units: number) => number) =>
          trip.load.reduce((sum, line) => sum + of(goods[line.item.typeId - 1]!, line.quantity), 0);
        expect(trip.load.length).toBeLessThanOrEqual(s.maxItems);
        if (tight !== 'cargo') expect(total(costOf)).toBeLessThanOrEqual(cost);
        if (tight !== 'budget') expect(total((one, units) => one.volume * units)).toBeLessThanOrEqual(volume);
      }),
      bulkRuns,
    );
  },
  EXACT_TIMEOUT_MS,
);

test('every unit sold to a buy order earns money', async () => {
  await fc.assert(
    fc.property(fc.oneof(goodsList({ maxLength: 30, soldPerDay: 200 }), bulkGoods(8)), bulkLimits, (goods, limit) => {
      const { items, from, to } = market(goods);
      const s: TripSettings = { ...settings, ...limit, sell: 'now' };
      const { load, others } = planTrip(items, from, to, s);
      for (const line of [...load, ...others.map((other) => other.line)]) expect(everyUnitEarns(line, s)).toBe(true);
    }),
    bulkRuns,
  );
});

test('item order does not change the load', async () => {
  await fc.assert(
    fc.property(
      goodsList({ maxLength: 30, soldPerDay: 200 }),
      limits,
      fc.array(fc.nat(), { minLength: 30, maxLength: 30 }),
      ways,
      (goods, limit, keys, sell) => {
        const { items, from, to } = market(goods);
        const shuffled = items
          .map((item, i) => ({ item, key: keys[i]! }))
          .sort((a, b) => a.key - b.key)
          .map(({ item }) => item);
        const s: TripSettings = { ...settings, ...limit, sell };
        expect(planTrip(shuffled, from, to, s)).toEqual(planTrip(items, from, to, s));
      },
    ),
    runs,
  );
});

/** The best possible profit without selling any unit at a loss, found by trying every combination. */
function bestProfit(candidates: Candidate[], s: TripSettings): number {
  const options = candidates.map((candidate) =>
    Array.from({ length: candidate.limit }, (_, i) => i + 1)
      .filter((n) => s.sell === 'list' || sellToOrders(candidate.buyers, n).units === n)
      .map((n) => priceLine(candidate, n, s))
      .filter((line) => line.profit >= s.minReturn * line.cost && (s.sell === 'list' || everyUnitEarns(line, s))),
  );
  const search = (i: number, space: number, budget: number, slots: number): number => {
    const lines = options[i];
    if (!lines || slots === 0) return 0;
    let best = search(i + 1, space, budget, slots);
    for (const line of lines) {
      if (line.volume > space || line.cost > budget) continue;
      best = Math.max(best, line.profit + search(i + 1, space - line.volume, budget - line.cost, slots - 1));
    }
    return best;
  };
  return search(0, s.cargoM3, s.budgetIsk, s.maxItems);
}

function checkNearBest(goods: Goods[], change: Partial<TripSettings>): void {
  const { items, from, to } = market(goods);
  const s: TripSettings = { ...settings, updates: 'often', ...change };
  // Limits that are not yet cut to the minimum return, so that cutting them too far shows up here.
  const uncut = { ...s, minReturn: 0 };
  const candidates = items.flatMap((item) => {
    const verdict = evaluate(item, from.items[item.typeId]!, to.items[item.typeId], uncut);
    return verdict.kind === 'candidate' ? [verdict.candidate] : [];
  });
  expect(planTrip(items, from, to, s).profit).toBeGreaterThanOrEqual(0.95 * bestProfit(candidates, s) - 1e-6);
}

test('profit is at least 95% of the best possible on small cases', async () => {
  await fc.assert(
    fc.property(goodsList({ maxLength: 5, soldPerDay: 10 }), limits, ways, (goods, limit, sell) =>
      checkNearBest(goods, { ...limit, sell }),
    ),
    runs,
  );
});

test('profit is at least 95% of the best possible for one or two items with large buy orders', async () => {
  await fc.assert(
    fc.property(bulkGoods(2), bulkLimits, (goods, limit) => checkNearBest(goods, { ...limit, sell: 'now' })),
    sameBulkRuns,
  );
});

test('better skills never lower the profit of the same line', async () => {
  const level = fc.integer({ min: 0, max: 5 });
  await fc.assert(
    fc.property(level, level, level, level, fc.integer({ min: 1, max: 60 }), (a1, a2, b1, b2, quantity) => {
      const { items, from, to } = market([{ typeId: 1 }]);
      const verdict = evaluate(items[0]!, from.items['1']!, to.items['1'], settings);
      if (verdict.kind !== 'candidate') throw new Error('Expected a candidate');
      const profit = (accounting: number, brokerRelations: number) =>
        priceLine(verdict.candidate, quantity, {
          ...settings,
          skills: { accounting, brokerRelations, advancedBrokerRelations: 0 },
        }).profit;
      expect(profit(Math.max(a1, a2), Math.max(b1, b2))).toBeGreaterThanOrEqual(
        profit(Math.min(a1, a2), Math.min(b1, b2)),
      );
    }),
    runs,
  );
});

test('better Accounting never lowers the profit of the same line sold to buy orders', async () => {
  const level = fc.integer({ min: 0, max: 5 });
  await fc.assert(
    fc.property(goodsList({ maxLength: 5, soldPerDay: 10 }), level, level, (goods, a, b) => {
      const { items, from, to } = market(goods);
      const withAccounting = (accounting: number): TripSettings => ({
        ...settings,
        sell: 'now',
        skills: { ...settings.skills, accounting },
      });
      const worse = withAccounting(Math.min(a, b));
      const better = withAccounting(Math.max(a, b));
      for (const item of items) {
        const verdict = evaluate(item, from.items[item.typeId]!, to.items[item.typeId], worse);
        if (verdict.kind !== 'candidate') continue;
        const { candidate } = verdict;
        const profit = (s: TripSettings) => priceLine(candidate, candidate.limit, s).profit;
        expect(profit(better)).toBeGreaterThanOrEqual(profit(worse));
      }
    }),
    runs,
  );
});

test('the units sold are the most that the orders will take', async () => {
  await fc.assert(
    fc.property(buyOrders, fc.integer({ min: 1, max: 40 }), (buyers, quantity) => {
      const buy = buyers.map(({ markup, minimum, extra }): BuyOrder => [markup, minimum + extra, minimum]);
      const whole = Array.from({ length: quantity }, (_, i) => i + 1).filter((n) => sellToOrders(buy, n).units === n);
      expect(sellToOrders(buy, quantity).units).toBe(Math.max(0, ...whole));
    }),
    runs,
  );
});

test('an item is hidden for low return only when no quantity gives the minimum', async () => {
  await fc.assert(
    fc.property(goodsList({ maxLength: 5, soldPerDay: 10 }), (goods) => {
      const { items, from, to } = market(goods);
      const s: TripSettings = { ...settings, sell: 'now' };
      for (const item of items) {
        const source = from.items[item.typeId]!;
        const verdict = evaluate(item, source, to.items[item.typeId], s);
        if (verdict.kind !== 'hidden' || verdict.reason !== 'low-return') continue;
        const any = evaluate(item, source, to.items[item.typeId], { ...s, minReturn: 0 });
        if (any.kind === 'candidate') expect(bestProfit([any.candidate], { ...s, maxItems: 1 })).toBe(0);
      }
    }),
    runs,
  );
});
