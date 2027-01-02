import { describe, expect, test } from 'vitest';
import { planTrip } from '../src/index.ts';
import type { BuyOrder, Trip, TripSettings } from '../src/index.ts';
import { market } from './market.ts';
import type { Goods } from './market.ts';
import { settings } from './samples.ts';

function plan(goods: Goods[], change: Partial<TripSettings> = {}): Trip {
  const { items, from, to } = market(goods);
  return planTrip(items, from, to, { ...settings, ...change });
}
const loaded = (trip: Trip) => trip.load.map((line) => [line.item.typeId, line.quantity]);

test('loads as much of a good item as is worth bringing', () => {
  const trip = plan([{ typeId: 1 }]);
  expect(loaded(trip)).toEqual([[1, 60]]);
  expect(trip.profit).toBeCloseTo(4_540);
  expect(trip.cost).toBeCloseTo(6_200);
  expect(trip.volume).toBe(120);
  expect(trip.others).toEqual([]);
});
test('cargo space limits quantity', () => {
  expect(loaded(plan([{ typeId: 1 }], { cargoM3: 21 }))).toEqual([[1, 10]]);
});
test('budget limits quantity', () => {
  // 40 at 100, then 5 at 110.
  expect(loaded(plan([{ typeId: 1 }], { budgetIsk: 4_600 }))).toEqual([[1, 45]]);
});
test('a budget can be used up exactly', () => {
  // 63.70 + 2 × 68.00. Taking the costs off one by one leaves slightly less than 0.
  const goods: Goods[] = [
    { typeId: 1, from: { sell: [[63.7, 1]] } },
    { typeId: 2, from: { sell: [[68, 2]] } },
    { typeId: 3, from: { sell: [[72.8, 1]] } },
  ];
  expect(loaded(plan(goods, { budgetIsk: 199.7 }))).toEqual([
    [2, 2],
    [1, 1],
  ]);
});
test('with one item allowed, the most profitable is picked', () => {
  const goods: Goods[] = [
    { typeId: 1 },
    { typeId: 2, to: { sell: [[195, 50]] } },
    { typeId: 3, to: { usualPrice: 300, medianAverage: 290, sell: [[300, 50]] } },
  ];
  const trip = plan(goods, { maxItems: 1 });
  expect(loaded(trip)).toEqual([[3, 60]]);
  expect(trip.others.map(({ line, reason }) => [line.item.typeId, reason])).toEqual([
    [1, 'did-not-fit'],
    [2, 'did-not-fit'],
  ]);
});

describe('competition', () => {
  const contested = { typeId: 1, to: { updated24h: 10 } };
  test('high is left out when prices are rarely updated', () => {
    const trip = plan([contested]);
    expect(trip.load).toEqual([]);
    expect(trip.others).toMatchObject([{ line: { quantity: 60 }, reason: 'contested' }]);
  });
  test('high is included when prices are updated often', () => {
    expect(loaded(plan([contested], { updates: 'often' }))).toEqual([[1, 60]]);
  });
  test('high counts for half when prices are updated daily', () => {
    expect(loaded(plan([contested, { typeId: 2 }], { updates: 'daily', maxItems: 1 }))).toEqual([[2, 60]]);
    expect(loaded(plan([contested], { updates: 'daily' }))).toEqual([[1, 60]]);
  });
  test('medium loses to an equal item with low competition', () => {
    const goods = [{ typeId: 1, to: { updated24h: 5 } }, { typeId: 2 }];
    expect(loaded(plan(goods, { maxItems: 1 }))).toEqual([[2, 60]]);
    expect(loaded(plan(goods, { maxItems: 1, updates: 'daily' }))).toEqual([[1, 60]]);
  });
  test('the profit shown is not reduced for competition', () => {
    expect(plan([{ typeId: 1, to: { updated24h: 5 } }]).profit).toBeCloseTo(4_540);
  });
});

describe('a lot of stock with low competition', () => {
  const crowded = { typeId: 1, to: { nearStock: 1_200 } };
  test('counts for half when prices are rarely updated', () => {
    const goods = [crowded, { typeId: 2 }];
    expect(loaded(plan(goods, { maxItems: 1 }))).toEqual([[2, 60]]);
    expect(loaded(plan(goods, { maxItems: 1, updates: 'daily' }))).toEqual([[1, 60]]);
    expect(loaded(plan(goods, { maxItems: 1, updates: 'often' }))).toEqual([[1, 60]]);
  });
  test('is still loaded, and the profit shown is not reduced', () => {
    const trip = plan([crowded]);
    expect(loaded(trip)).toEqual([[1, 60]]);
    expect(trip.profit).toBeCloseTo(4_540);
  });
  test('makes no difference when selling to buy orders', () => {
    const buy: BuyOrder[] = [[200, 60, 1]];
    const goods = [
      { typeId: 1, to: { nearStock: 1_200, buy } },
      { typeId: 2, to: { buy } },
    ];
    expect(loaded(plan(goods, { maxItems: 1, sell: 'now' }))).toEqual([[1, 60]]);
  });
});

test('ties go to the lower type ID', () => {
  expect(loaded(plan([{ typeId: 9 }, { typeId: 4 }], { maxItems: 1 }))).toEqual([[4, 60]]);
});

test('hidden trades are listed by reason', () => {
  const trip = plan([
    { typeId: 1, to: { daysSold14: 2 } },
    { typeId: 2, to: { daysSold14: 2 } },
    { typeId: 3, to: { nearStock: 9_999, updated24h: 3 } },
    { typeId: 4, from: { sell: [[500, 10]] } },
  ]);
  const ids = Object.fromEntries(
    Object.entries(trip.hidden).map(([reason, items]) => [reason, items.map((item) => item.typeId)]),
  );
  expect(ids).toEqual({
    'rarely-sells': [1, 2],
    'stock-ahead': [3],
    'high-price-only': [],
    'unclear-price': [],
    'too-slow': [],
    'low-return': [],
    'minimum-too-high': [],
  });
});

test('items that could never fit say why', () => {
  expect(plan([{ typeId: 1 }], { cargoM3: 1 }).others).toMatchObject([{ reason: 'too-big' }]);
  expect(plan([{ typeId: 1 }], { budgetIsk: 99 }).others).toMatchObject([{ reason: 'too-expensive' }]);
  // Competition is the first reason given.
  expect(plan([{ typeId: 1, to: { updated24h: 10 } }], { cargoM3: 1 }).others).toMatchObject([{ reason: 'contested' }]);
});

test('no item disappears from a full market', () => {
  const trip = plan(Array.from({ length: 11_000 }, (_, i) => ({ typeId: i + 1, to: { daysSold14: i % 2 ? 14 : 2 } })));
  const hidden = Object.values(trip.hidden).flat();
  expect(trip.load.length + trip.others.length + hidden.length).toBe(11_000);
});

test('an empty market gives an empty load', () => {
  expect(plan([])).toMatchObject({ load: [], others: [], profit: 0, cost: 0, volume: 0 });
});

test('a bulky item is swapped out when smaller ones earn more together', () => {
  const goods = [
    {
      typeId: 1,
      volume: 100,
      to: { soldPerDay: 5 / 3, nearStock: 0, sell: [], usualPrice: 1_000, medianAverage: 990 },
    },
    { typeId: 2, volume: 50, to: { soldPerDay: 5 / 3, nearStock: 0, sell: [], usualPrice: 900, medianAverage: 890 } },
    { typeId: 3, volume: 50, to: { soldPerDay: 5 / 3, nearStock: 0, sell: [], usualPrice: 900, medianAverage: 890 } },
  ];
  expect(loaded(plan(goods, { cargoM3: 100 }))).toEqual([
    [2, 1],
    [3, 1],
  ]);
});

test.each([
  ['ten items', {}],
  ['fifty items on a large budget', { maxItems: 50, budgetIsk: 2e10 }],
  ['selling to 20 buy orders an item', { sell: 'now' as const }],
  ['selling fifty items to 20 buy orders each', { sell: 'now' as const, maxItems: 50, budgetIsk: 2e10 }],
])('plans a full market of 11,000 items quickly: %s', (_, change) => {
  let seed = 7;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const goods: Goods[] = Array.from({ length: 11_000 }, (_, i) => {
    const buy = 10 ** (2 + 6 * random());
    const sell = buy * (0.8 + 0.8 * random());
    const soldPerDay = 10 ** (3 * random());
    const buyOrders = Array.from({ length: 20 }, (_, n): BuyOrder => {
      const minimum = n % 4 === 3 ? 5 : 1;
      return [sell * (1 - n / 100), minimum + ((i + n) % 10), minimum];
    });
    return {
      typeId: i + 1,
      volume: 10 ** (-2 + 5 * random()),
      from: { sell: Array.from({ length: 15 }, (_, n) => [buy * (1 + n / 100), Math.ceil(50 * random())]) },
      to: {
        sell: [[sell, 1 + Math.floor(random() * soldPerDay)]],
        usualPrice: sell,
        medianAverage: sell,
        soldPerDay,
        buy: buyOrders,
      },
    };
  });
  const { items, from, to } = market(goods);
  // The best of several runs, so that other work on the computer doesn't count against it.
  const times = Array.from({ length: 5 }, () => {
    const start = performance.now();
    planTrip(items, from, to, { ...settings, ...change });
    return performance.now() - start;
  });
  const trip = planTrip(items, from, to, { ...settings, ...change });
  expect(trip.load.length).toBeGreaterThan(5);
  expect(Math.min(...times)).toBeLessThan(300);
});
