import { describe, expect, test } from 'vitest';
import { bestSale, competitionOf, evaluate, payingOrders, plannedPrice, priceLine } from '../src/index.ts';
import type { BuyOrder, Candidate, ItemPrices, TripSettings } from '../src/index.ts';
import { dest, item, settings, source } from './samples.ts';

function candidate(from: ItemPrices, to: ItemPrices, s: TripSettings = settings): Candidate {
  const verdict = evaluate(item, from, to, s);
  if (verdict.kind !== 'candidate') throw new Error(`Expected a candidate, got ${JSON.stringify(verdict)}`);
  return verdict.candidate;
}
const hidden = (reason: string) => ({ kind: 'hidden', reason });

test('a good trade is a candidate', () => {
  expect(candidate(source, dest)).toMatchObject({ limit: 60, sellPrice: 200, competition: 'Low', stockAhead: 50 });
});

test('profit adds up', () => {
  const line = priceLine(candidate(source, dest), 60, settings);
  expect(line).toMatchObject({ quantity: 60, sellPrice: 200, volume: 120, competition: 'Low' });
  expect(line.cost).toBeCloseTo(6_200);
  expect(line.averageBuy).toBeCloseTo(6_200 / 60);
  expect(line.sales).toBeCloseTo(12_000);
  expect(line.salesTax).toBeCloseTo(900);
  expect(line.brokerFee).toBeCloseTo(360);
  expect(line.profit).toBeCloseTo(4_540);
  expect(line.daysToSell).toBeCloseTo(1.1);
  expect(line.levels).toEqual([
    [100, 40],
    [110, 20],
  ]);
});

test('a line cannot be priced beyond the listed units', () => {
  const thin = candidate({ ...source, sell: [[100, 5]] }, dest);
  expect(() => priceLine(thin, 6, settings)).toThrow(RangeError);
  expect(() => priceLine(thin, 0, settings)).toThrow(RangeError);
  expect(() => priceLine(thin, 1.5, settings)).toThrow(RangeError);
});

describe('planned sale price', () => {
  test('a high price today is not trusted', () => {
    expect(candidate(source, { ...dest, sell: [[390, 50]] })).toMatchObject({ sellPrice: 200, stockAhead: 0 });
  });
  test('a cheaper order sets the price', () => {
    expect(candidate(source, { ...dest, sell: [[180, 50]] }).sellPrice).toBe(180);
  });
  test('the usual price is used when nothing is on sale', () => {
    expect(candidate(source, { ...dest, sell: [], nearStock: 0, fairStock: 0 }).sellPrice).toBe(200);
  });
});

test('the planned price is the lower of the cheapest and the usual price', () => {
  expect(plannedPrice({ ...dest, sell: [[390, 50]] })).toBe(200);
  expect(plannedPrice({ ...dest, sell: [[180, 50]] })).toBe(180);
  expect(plannedPrice({ ...dest, sell: [] })).toBe(200);
});

test('the best sale is to an order that the units worth selling can fill', () => {
  const now: TripSettings = { ...settings, sell: 'now' };
  const buy: BuyOrder[] = [
    [200, 1_000, 500],
    [111, 50, 1],
  ];
  const best = (sell: ItemPrices['sell']) => bestSale({ ...source, sell }, { ...dest, buy }, now)?.[0];
  expect(best([[100, 500]])).toBe(200);
  expect(best([[100, 499]])).toBe(111);
  // 200 leaves 185, so units at 190 are not worth selling to it.
  const mixed: ItemPrices['sell'] = [
    [100, 3],
    [190, 1_000],
  ];
  expect(best(mixed)).toBe(111);
  expect(best([[150, 10]])).toBeUndefined();
});

test('buy orders pay only if something is left after tax', () => {
  const buy: BuyOrder[] = [
    [150, 10, 1],
    [109, 10, 1],
    [108, 10, 1],
  ];
  // 92.5% is kept, so 109 leaves 100.83 and 108 leaves 99.90.
  const now: TripSettings = { ...settings, sell: 'now' };
  expect(payingOrders(source, { ...dest, buy }, now)).toEqual(buy.slice(0, 2));
  expect(payingOrders({ ...source, sell: [] }, { ...dest, buy }, now)).toEqual([]);
  expect(payingOrders(source, undefined, now)).toEqual([]);
});

describe('hidden trades', () => {
  test('rarely sells', () => {
    expect(evaluate(item, source, { ...dest, daysSold14: 7 }, settings)).toEqual(hidden('rarely-sells'));
    expect(evaluate(item, source, { ...dest, daysSold14: 8 }, settings).kind).toBe('candidate');
  });
  test('no recent sales there at all', () => {
    expect(evaluate(item, source, undefined, settings)).toEqual(hidden('rarely-sells'));
  });
  test('too much stock ahead', () => {
    const contested = { ...dest, updated24h: 3 };
    expect(evaluate(item, source, { ...contested, nearStock: 501 }, settings)).toEqual(hidden('stock-ahead'));
    expect(evaluate(item, source, { ...contested, nearStock: 500 }, settings).kind).toBe('candidate');
  });
  test('a lot of stock is fine while competition is low', () => {
    expect(candidate(source, { ...dest, nearStock: 1_200, updated24h: 2 })).toMatchObject({
      limit: 60,
      listedDays: 12,
    });
    // Nothing sells, so no amount of waiting helps.
    const unsold = { ...dest, nearStock: 1_200, soldPerDay: 0 };
    expect(evaluate(item, source, unsold, settings)).toEqual(hidden('too-slow'));
  });
  test("only profitable at today's high price", () => {
    const verdict = evaluate(item, { ...source, sell: [[185, 1000]] }, { ...dest, sell: [[390, 50]] }, settings);
    expect(verdict).toEqual(hidden('high-price-only'));
  });
  test('unclear price', () => {
    expect(evaluate(item, source, { ...dest, medianAverage: 130 }, settings)).toEqual(hidden('unclear-price'));
  });
  test('too slow', () => {
    const slow = { ...dest, sell: [], nearStock: 0, fairStock: 0, soldPerDay: 0.1 };
    expect(evaluate(item, source, slow, settings)).toEqual(hidden('too-slow'));
    expect(evaluate(item, source, { ...slow, soldPerDay: 0 }, settings)).toEqual(hidden('too-slow'));
  });
  test('low return', () => {
    expect(evaluate(item, { ...source, sell: [[175, 1000]] }, dest, settings)).toEqual(hidden('low-return'));
  });
  test('reasons are checked in the order of section 5.6', () => {
    const bad = { ...dest, daysSold14: 1, nearStock: 9999, updated24h: 5, medianAverage: 1 };
    expect(evaluate(item, source, bad, settings)).toEqual(hidden('rarely-sells'));
    expect(evaluate(item, source, { ...bad, daysSold14: 14 }, settings)).toEqual(hidden('stock-ahead'));
  });
});

test('no profit at any price', () => {
  expect(evaluate(item, { ...source, sell: [[500, 1000]] }, dest, settings)).toEqual({ kind: 'no-profit' });
});
test('nothing for sale at the source', () => {
  expect(evaluate(item, { ...source, sell: [] }, dest, settings)).toEqual({ kind: 'no-profit' });
});

describe('how much to bring', () => {
  test('stops where the listed levels run out', () => {
    expect(candidate({ ...source, sell: [[100, 5]] }, dest).limit).toBe(5);
  });
  test('stops where the next unit would lose money', () => {
    const from: ItemPrices = {
      ...source,
      sell: [
        [100, 40],
        [180, 1000],
      ],
    };
    expect(candidate(from, dest).limit).toBe(40);
  });
  test('stops before the whole line drops below the minimum return', () => {
    // Each unit nets 179 after fees. 40 at 100, then units at 178 which earn 1 ISK each.
    const from: ItemPrices = {
      ...source,
      sell: [
        [100, 40],
        [178, 1000],
      ],
    };
    const picky = { ...settings, minReturn: 0.5 };
    const { limit } = candidate(from, dest, picky);
    const returnOf = (n: number) => {
      const line = priceLine({ ...candidate(from, dest), limit: 60 }, n, picky);
      return line.profit / line.cost;
    };
    expect(limit).toBeGreaterThan(40);
    expect(returnOf(limit)).toBeGreaterThanOrEqual(0.5);
    expect(returnOf(limit + 1)).toBeLessThan(0.5);
  });
  test('one unit is allowed when the limit is under one but it sells in time', () => {
    const slow = {
      ...dest,
      sell: [],
      nearStock: 0,
      fairStock: 0,
      soldPerDay: 0.5,
      usualPrice: 20_000,
      medianAverage: 19_000,
    };
    expect(candidate(source, slow).limit).toBe(1);
  });
});

test.each([
  [0, 'Low'],
  [2, 'Low'],
  [3, 'Medium'],
  [9, 'Medium'],
  [10, 'High'],
])('%i updates in 24 hours is %s competition', (updates, rating) => {
  expect(competitionOf(updates)).toBe(rating);
});
