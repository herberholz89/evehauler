import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { evaluate, planTrip, priceLine, sellable, sellToOrders } from '../src/index.ts';
import type { BuyOrder, Candidate, Line, TripSettings } from '../src/index.ts';
import { market } from './market.ts';
import type { Goods } from './market.ts';
import { settings } from './samples.ts';

const runs = { numRuns: Number(process.env['PROPERTY_RUNS'] ?? 300) };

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

/** The best possible profit, found by trying every combination. */
function bestProfit(candidates: Candidate[], s: TripSettings): number {
  const options = candidates.map((candidate) =>
    Array.from({ length: candidate.limit }, (_, i) => i + 1)
      .filter((n) => sellable(candidate, n) === n)
      .map((n) => priceLine(candidate, n, s))
      .filter((line) => line.profit >= s.minReturn * line.cost),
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

test('profit is at least 95% of the best possible on small cases', async () => {
  await fc.assert(
    fc.property(goodsList({ maxLength: 5, soldPerDay: 10 }), limits, ways, (goods, limit, sell) => {
      const { items, from, to } = market(goods);
      const s: TripSettings = { ...settings, ...limit, updates: 'often', sell };
      const candidates = items.flatMap((item) => {
        const verdict = evaluate(item, from.items[item.typeId]!, to.items[item.typeId], s);
        return verdict.kind === 'candidate' ? [verdict.candidate] : [];
      });
      expect(planTrip(items, from, to, s).profit).toBeGreaterThanOrEqual(0.95 * bestProfit(candidates, s) - 1e-6);
    }),
    runs,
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
