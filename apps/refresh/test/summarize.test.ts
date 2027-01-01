import { HUBS, parseBuyFile, parseHubFile } from '@evehauler/trading';
import type { SalesSummary } from '@evehauler/trading';
import { describe, expect, test } from 'vitest';
import type { Order } from '../src/esi.ts';
import { itemsWorthListing, summarizeHub } from '../src/summarize.ts';
import { order } from './fake-esi.ts';

const now = new Date('2026-12-24T10:00:00Z');
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
const summary: SalesSummary = { usualPrice: 100, medianAverage: 95, soldPerDay: 50, daysSold14: 14, daysSold30: 30 };

function summarize(orders: Order[], sales = new Map([[34, summary]]), include = new Map([[34, 1_000]])) {
  return summarizeHub({
    hub: 'jita',
    snapshot: { regionId: HUBS.jita.regionId, orders, lastModified: new Date('2026-12-24T09:58:00Z'), expires: now },
    sales,
    include,
    distance: (_from, to) => ({ [HUBS.jita.systemId]: 0, 30000144: 1, 30000999: 6 })[to] ?? Infinity,
    now,
  });
}
let id = 1;
const sell = (price: number, volume_remain: number, change: Partial<Order> = {}) =>
  order(id++, { price, volume_remain, ...change });
const buy = (price: number, volume_remain: number, change: Partial<Order> = {}) =>
  order(id++, { is_buy_order: true, price, volume_remain, ...change });

/** Through JSON, as the site gets it. */
const published = (file: object): unknown => JSON.parse(JSON.stringify(file));

test('each file carries the time of the data', () => {
  const { prices, buy: buys } = summarize([sell(100, 1), buy(90, 1)]);
  const heading = { formatVersion: 1, hub: 'jita', dataTime: '2026-12-24T09:58:00.000Z' };
  expect(prices).toMatchObject(heading);
  expect(buys).toMatchObject(heading);
  expect(parseHubFile(published(prices))).toEqual(prices);
  expect(parseBuyFile(published(buys))).toEqual(buys);
});

test('sell orders count only at the hub station', () => {
  const orders = [
    sell(100, 5),
    sell(90, 5, { location_id: 60000001 }),
    sell(80, 5, { location_id: 1_035_000_000_000 }),
  ];
  expect(summarize(orders).prices.items['34']!.sell).toEqual([[100, 5]]);
});

test('orders with nothing left are ignored', () => {
  const file = summarize([sell(90, 0), sell(100, 5), buy(95, 0), buy(80, 5)]);
  expect(file.prices.items['34']).toMatchObject({ sell: [[100, 5]], nearStock: 5, updated3h: 1 });
  expect(file.buy.items['34']).toEqual([[80, 5, 1]]);
  expect(() => parseHubFile(file.prices)).not.toThrow();
  expect(() => parseBuyFile(file.buy)).not.toThrow();
});

test('sell orders at the same price are merged and prices are sorted', () => {
  expect(summarize([sell(101, 1), sell(100, 2), sell(101, 3)]).prices.items['34']!.sell).toEqual([
    [100, 2],
    [101, 4],
  ]);
});

test('buy orders are listed one by one, highest price first', () => {
  expect(summarize([buy(90, 4), buy(95, 5), buy(90, 4)]).buy.items['34']).toEqual([
    [95, 5, 1],
    [90, 4, 1],
    [90, 4, 1],
  ]);
});

test('at one price, the lower minimum comes first, then the larger quantity', () => {
  const orders = [buy(90, 20, { min_volume: 7 }), buy(90, 4), buy(90, 6)];
  expect(summarize(orders).buy.items['34']).toEqual([
    [90, 6, 1],
    [90, 4, 1],
    [90, 20, 7],
  ]);
});

test('an order with fewer units left than its minimum is left out', () => {
  const orders = [buy(95, 3, { min_volume: 5 }), buy(90, 5, { min_volume: 5 })];
  expect(summarize(orders).buy.items['34']).toEqual([[90, 5, 5]]);
});

test('lists are cut to 15 sell prices and 20 buy orders, but stock uses every order', () => {
  const orders = Array.from({ length: 30 }, (_, i) => [sell(100 + i / 10, 1), buy(21 + i, 1)]).flat();
  const file = summarize([...orders, sell(120, 1), sell(121, 1)]);
  const prices = file.prices.items['34']!;
  expect(prices.sell).toHaveLength(15);
  expect(file.buy.items['34']!.map(([price]) => price)).toEqual(Array.from({ length: 20 }, (_, i) => 50 - i));
  expect(prices.nearStock).toBe(21); // 100.0 to 102.0
  expect(prices.fairStock).toBe(31); // up to 120, not 121
});

test('the hub file lists no buy orders, which have their own file', () => {
  const include = new Map([
    [34, 1_000],
    [35, 1_000],
  ]);
  const { prices } = summarize([buy(90, 1), sell(100, 1, { type_id: 35 })], undefined, include);
  expect(Object.values(prices.items).map((item) => item.buy)).toEqual([[], []]);
});

test('an item with no buy orders is not in the buy file', () => {
  const orders = [sell(100, 5), buy(90, 3, { min_volume: 5 })];
  expect(summarize(orders).buy.items).toEqual({});
});

test('recently updated orders are counted', () => {
  const prices = summarize([
    sell(100, 1, { issued: hoursAgo(2) }),
    sell(100, 1, { issued: hoursAgo(23) }),
    sell(100, 1, { issued: hoursAgo(25) }),
    buy(90, 1, { issued: hoursAgo(1) }),
  ]).prices.items['34']!;
  expect(prices).toMatchObject({ updated3h: 1, updated24h: 2 });
});

describe('buy orders count when their range covers the hub', () => {
  const near = { location_id: 1, system_id: 30000144 };
  const far = { location_id: 2, system_id: 30000999 };
  test.each<[string, Partial<Order>, boolean]>([
    ['station, here', { range: 'station' }, true],
    ['station, elsewhere in the system', { range: 'station', location_id: 5 }, false],
    ['system, elsewhere in the system', { range: 'solarsystem', location_id: 5 }, true],
    ['system, next door', { range: 'solarsystem', ...near }, false],
    ['1 jump, next door', { range: '1', ...near }, true],
    ['5 jumps, 6 away', { range: '5', ...far }, false],
    ['10 jumps, 6 away', { range: '10', ...far }, true],
    ['region, far away', { range: 'region', ...far }, true],
  ])('%s', (_name, change, counts) => {
    expect(summarize([sell(100, 1), buy(90, 1, change)]).buy.items['34'] ?? []).toHaveLength(counts ? 1 : 0);
  });
});

describe('what no trip could use is left out, to keep the files small', () => {
  test('sell prices stop once they cover the most a trip would bring', () => {
    const orders = [sell(100, 5), sell(101, 4), sell(102, 1), sell(103, 9)];
    const { sell: levels, fairStock } = summarize(orders, undefined, new Map([[34, 10]])).prices.items['34']!;
    expect(levels).toEqual([
      [100, 5],
      [101, 4],
      [102, 1],
    ]);
    expect(fairStock).toBe(19);
  });
  test('the most a trip would bring is half of three days of sales in the busiest region', () => {
    const region = (soldPerDay: number) => new Map([[34, { ...summary, soldPerDay }]]);
    expect(
      itemsWorthListing(
        new Map([
          [1, region(3)],
          [2, region(7)],
        ]),
      ).get(34),
    ).toBe(11);
    expect(itemsWorthListing(new Map([[1, region(0.01)]])).get(34)).toBe(1);
  });
  test('estimates are kept to four digits', () => {
    const sales = new Map([[34, { ...summary, medianAverage: 1_234_567.89, soldPerDay: 0.123456 }]]);
    expect(summarize([], sales).prices.items['34']).toMatchObject({ medianAverage: 1_235_000, soldPerDay: 0.1235 });
  });
});

describe('which items are listed', () => {
  test('an item with sales but nothing on offer is listed, because it could be brought here', () => {
    expect(summarize([]).prices.items['34']).toMatchObject({ sell: [], buy: [], fairStock: 0, usualPrice: 100 });
  });
  test('an item on offer with no sales here is listed, because it could be taken elsewhere', () => {
    expect(summarize([sell(100, 5)], new Map()).prices.items['34']).toMatchObject({ sell: [[100, 5]], daysSold14: 0 });
  });
  test('an item with only buy orders is listed, because it could be sold here', () => {
    const file = summarize([buy(90, 1)], new Map());
    expect(file.prices.items['34']).toMatchObject({ sell: [], daysSold14: 0 });
    expect(file.buy.items['34']).toHaveLength(1);
  });
  test('other items are left out', () => {
    expect(summarize([sell(100, 5, { type_id: 35 })]).prices.items).not.toHaveProperty('35');
    expect(summarize([], new Map()).prices.items).toEqual({});
  });
  test('items sold on 10 of 30 days in at least one region are worth listing', () => {
    const region = (item: number, daysSold30: number) => new Map([[item, { ...summary, daysSold30 }]]);
    const sales = new Map([
      [1, new Map([...region(34, 9), ...region(35, 10), ...region(36, 9)])],
      [2, new Map([...region(34, 9), ...region(36, 30)])],
    ]);
    expect([...itemsWorthListing(sales).keys()]).toEqual([35, 36]);
  });
});
