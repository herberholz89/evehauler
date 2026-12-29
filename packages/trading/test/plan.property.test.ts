import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { evaluate, planTrip, priceLine } from '../src/index.ts';
import type { Candidate, TripSettings } from '../src/index.ts';
import { market } from './market.ts';
import type { Goods } from './market.ts';
import { settings } from './samples.ts';

const runs = { numRuns: Number(process.env['PROPERTY_RUNS'] ?? 300) };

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
      }),
      { maxLength: options.maxLength },
    )
    .map((list) =>
      list.map(({ volume, buy, step, listed, markup, soldPerDay, updated24h }, i): Goods => {
        const price = (buy * markup) / 100;
        return {
          typeId: i + 1,
          volume,
          from: { sell: [0, 1, 2].map((n) => [buy * (1 + (n * step) / 100), listed]) },
          to: { sell: [], nearStock: 0, usualPrice: price, medianAverage: price, soldPerDay, updated24h },
        };
      }),
    );

const limits = fc.record({
  cargoM3: fc.integer({ min: 1, max: 300 }),
  budgetIsk: fc.integer({ min: 50, max: 40_000 }),
  maxItems: fc.integer({ min: 1, max: 5 }),
});

test('limits are never exceeded and quantities are positive whole numbers', async () => {
  await fc.assert(
    fc.property(
      goodsList({ maxLength: 30, soldPerDay: 200 }),
      limits,
      fc.constantFrom('rarely' as const, 'daily' as const, 'often' as const),
      (goods, limit, updates) => {
        const { items, from, to } = market(goods);
        const trip = planTrip(items, from, to, { ...settings, ...limit, updates });
        expect(trip.volume).toBeLessThanOrEqual(limit.cargoM3);
        expect(trip.cost).toBeLessThanOrEqual(limit.budgetIsk);
        expect(trip.load.length).toBeLessThanOrEqual(limit.maxItems);
        expect(trip.profit).toBeCloseTo(trip.load.reduce((total, line) => total + line.profit, 0));
        for (const line of trip.load) {
          expect(Number.isInteger(line.quantity) && line.quantity > 0).toBe(true);
          expect(line.profit).toBeGreaterThanOrEqual(settings.minReturn * line.cost);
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
      (goods, limit, keys) => {
        const { items, from, to } = market(goods);
        const shuffled = items
          .map((item, i) => ({ item, key: keys[i]! }))
          .sort((a, b) => a.key - b.key)
          .map(({ item }) => item);
        const trip = planTrip(items, from, to, { ...settings, ...limit });
        expect(planTrip(shuffled, from, to, { ...settings, ...limit })).toEqual(trip);
      },
    ),
    runs,
  );
});

/** The best possible profit, found by trying every combination. */
function bestProfit(candidates: Candidate[], s: TripSettings): number {
  const options = candidates.map((candidate) =>
    Array.from({ length: candidate.limit }, (_, i) => priceLine(candidate, i + 1, s)).filter(
      (line) => line.profit >= s.minReturn * line.cost,
    ),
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
    fc.property(goodsList({ maxLength: 5, soldPerDay: 10 }), limits, (goods, limit) => {
      const { items, from, to } = market(goods);
      const s: TripSettings = { ...settings, ...limit, updates: 'often' };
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
