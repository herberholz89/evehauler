import { expect, test } from 'vitest';
import { planTrip, tripWarnings } from '../src/index.ts';
import type { BuyOrder, TripSettings, TripWarning } from '../src/index.ts';
import { market } from './market.ts';
import type { Goods } from './market.ts';
import { settings } from './samples.ts';

function warnings(goods: Goods[], change: Partial<TripSettings> = {}): TripWarning[] {
  const { items, from, to } = market(goods);
  const trip = planTrip(items, from, to, { ...settings, ...change });
  expect(trip.load).toHaveLength(goods.length);
  return tripWarnings(trip);
}

/** One unit of each item is on sale, at these prices, and listed for far more. */
const costing = (...prices: number[]): Goods[] =>
  prices.map((price, i) => ({
    typeId: i + 1,
    from: { sell: [[price, 1]] },
    to: { sell: [[20_000, 50]], usualPrice: 20_000, medianAverage: 20_000 },
  }));

/** One unit of each item costs 1,000, and a single buy order makes this much on it after tax. */
const earning = (...profits: number[]): Goods[] =>
  profits.map((profit, i) => ({
    typeId: i + 1,
    from: { sell: [[1_000, 1]] },
    to: { buy: [[(1_000 + profit) / 0.925, 1, 1]] },
  }));

test('no item over 40% of the money is fine', () => {
  expect(warnings(costing(4_000, 3_000, 3_000))).toEqual([]);
});

test('warns when one item takes over 40% of the money', () => {
  expect(warnings(costing(3_000, 4_100, 2_900))).toEqual([
    { kind: 'one-item', typeId: 2, name: 'Item 2', share: 0.41 },
  ]);
});

test('warns when one buy order brings over 40% of the profit', () => {
  const buy: BuyOrder[] = [
    [150, 30, 1],
    [130, 50, 1],
    [115, 100, 1],
  ];
  expect(warnings([{ typeId: 1, to: { buy } }], { sell: 'now' })).toEqual([
    { kind: 'one-item', typeId: 1, name: 'Item 1', share: 1 },
    // 1,012.50 of 1,775.
    { kind: 'few-buyers', orders: 1, typeIds: [1], share: expect.closeTo(0.57, 3) },
  ]);
});

test('warns when two buy orders bring over 40% of the profit', () => {
  expect(warnings(earning(300, 400, 300), { sell: 'now' })).toEqual([
    { kind: 'few-buyers', orders: 2, typeIds: [2, 1], share: expect.closeTo(0.7) },
  ]);
});

test('profit spread over many buy orders is fine', () => {
  expect(warnings(earning(300, 300, 300, 300, 300, 300), { sell: 'now' })).toEqual([]);
});

test('warns about loaded items with over 5 days of sales already listed, those with most first', () => {
  const goods: Goods[] = [500, 800, 1_200, 50].map((nearStock, i) => ({ typeId: i + 1, to: { nearStock } }));
  expect(warnings(goods)).toEqual([
    {
      kind: 'stock-listed',
      items: [
        { typeId: 3, name: 'Item 3', days: 12 },
        { typeId: 2, name: 'Item 2', days: 8 },
      ],
    },
  ]);
});

test('stock already listed is no risk when selling to buy orders', () => {
  const crowded = earning(300, 300, 300, 300, 300, 300).map((goods) => ({
    ...goods,
    to: { ...goods.to, nearStock: 1_200 },
  }));
  expect(warnings(crowded, { sell: 'now' })).toEqual([]);
});

test('an empty load has no warnings', () => {
  expect(warnings([])).toEqual([]);
});
