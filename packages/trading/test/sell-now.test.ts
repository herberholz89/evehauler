import { describe, expect, test } from 'vitest';
import { evaluate, planTrip, priceLine, sellable, sellToOrders } from '../src/index.ts';
import type { BuyOrder, Candidate, SellLevel, TripSettings, Verdict } from '../src/index.ts';
import { market } from './market.ts';
import type { Goods } from './market.ts';
import { dest, item, settings, source } from './samples.ts';

const now: TripSettings = { ...settings, sell: 'now' };
const hidden = (reason: string) => ({ kind: 'hidden', reason });

function judge(buy: BuyOrder[], change: Partial<TripSettings> = {}, sell: SellLevel[] = source.sell): Verdict {
  return evaluate(item, { ...source, sell }, { ...dest, buy }, { ...now, ...change });
}
function candidate(...given: Parameters<typeof judge>): Candidate {
  const verdict = judge(...given);
  if (verdict.kind !== 'candidate') throw new Error(`Expected a candidate, got ${JSON.stringify(verdict)}`);
  return verdict.candidate;
}

describe('filling buy orders', () => {
  test('the highest orders are filled first', () => {
    const sold = sellToOrders(
      [
        [150, 30, 1],
        [130, 50, 1],
      ],
      60,
    );
    expect(sold).toEqual({
      orders: [
        [150, 30],
        [130, 30],
      ],
      units: 60,
      sales: 8_400,
    });
  });
  test('an order is skipped when too few units are left for its minimum', () => {
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
      [130, 50, 1],
    ];
    expect(sellToOrders(buy, 60)).toEqual({
      orders: [
        [150, 30],
        [130, 30],
      ],
      units: 60,
      sales: 8_400,
    });
    expect(sellToOrders(buy, 80)).toEqual({
      orders: [
        [150, 30],
        [140, 50],
      ],
      units: 80,
      sales: 11_500,
    });
  });
  test('units nobody will take are not counted as sold', () => {
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
    ];
    expect(sellToOrders(buy, 60)).toMatchObject({ units: 30, sales: 4_500 });
  });
});

const three: BuyOrder[] = [
  [150, 30, 1],
  [130, 50, 1],
  [115, 100, 1],
];

describe('how much to sell', () => {
  test('stops before a loss', () => {
    expect(candidate(three).limit).toBe(80);
  });
  test('a minimum that fits is met', () => {
    expect(candidate([[150, 500, 500]]).limit).toBe(500);
  });
  test('quantity is trimmed to the minimum return', () => {
    const buy: BuyOrder[] = [
      [150, 40, 1],
      [122, 100, 1],
    ];
    expect(candidate(buy, { minReturn: 0.2 }).limit).toBe(79);
  });
  test('a small order is found when the best one needs too many dear units', () => {
    // 80 units return 12%, but the first 30 return 20% when sold to the second order.
    const buy: BuyOrder[] = [
      [150, 80, 80],
      [130, 30, 1],
    ];
    const levels: SellLevel[] = [
      [100, 30],
      [138, 1000],
    ];
    expect(candidate(buy, {}, levels).limit).toBe(80);
    expect(candidate(buy, { minReturn: 0.15 }, levels).limit).toBe(30);
  });
  test('trimming finds the largest good quantity below an order that has to be skipped', () => {
    // 144 takes no fewer than 100, which is too many dear units. Without it, 138 takes 59 or more.
    const buy: BuyOrder[] = [
      [156, 4, 1],
      [144, 122, 100],
      [138, 83, 59],
    ];
    const levels: SellLevel[] = [
      [77, 37],
      [98, 100],
    ];
    const s = { minReturn: 0.48 };
    const { limit } = candidate(buy, s, levels);
    const returnOf = (n: number) => {
      const line = priceLine(candidate(buy, {}, levels), n, now);
      return line.profit / line.cost;
    };
    expect(limit).toBe(69);
    expect(returnOf(limit)).toBeGreaterThanOrEqual(0.48);
    expect(returnOf(limit + 1)).toBeLessThan(0.48);
  });
  test('an item that rarely sells there is still a candidate', () => {
    const verdict = evaluate(item, source, { ...dest, buy: [[150, 30, 1]], daysSold14: 0 }, now);
    expect(verdict.kind).toBe('candidate');
  });
  test('only quantities the orders will take can be sold', () => {
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
    ];
    expect(sellable(candidate(buy), 79)).toBe(30);
    expect(sellable(candidate(buy), 80)).toBe(80);
  });
  test('any quantity can be listed', () => {
    const verdict = evaluate(item, source, dest, settings);
    if (verdict.kind !== 'candidate') throw new Error('Expected a candidate');
    expect(sellable(verdict.candidate, 60)).toBe(60);
  });
});

describe('a line', () => {
  test('profit adds up', () => {
    const line = priceLine(candidate(three), 80, now);
    expect(line.cost).toBeCloseTo(8_400);
    expect(line.sales).toBeCloseTo(11_000);
    expect(line.salesTax).toBeCloseTo(825);
    expect(line.brokerFee).toBe(0);
    expect(line.profit).toBeCloseTo(1_775);
    expect(line.sellPrice).toBeCloseTo(137.5);
    expect(line.daysToSell).toBe(0);
    expect(line.soldTo).toEqual([
      [150, 30],
      [130, 50],
    ]);
  });
  test('a quantity that cannot all be sold is refused', () => {
    const one = candidate([[150, 30, 1]]);
    expect(() => priceLine(one, 60, now)).toThrow(RangeError);
  });
  test('a listed line is sold to nobody yet', () => {
    const verdict = evaluate(item, source, { ...dest, buy: three }, settings);
    if (verdict.kind !== 'candidate') throw new Error('Expected a candidate');
    expect(verdict.candidate.buyers).toEqual([]);
    expect(priceLine(verdict.candidate, 60, settings).soldTo).toEqual([]);
  });
});

describe('hidden trades', () => {
  test('nobody pays enough', () => {
    expect(judge([[100, 50, 1]])).toEqual({ kind: 'no-profit' });
  });
  test('no buy orders, or the item is unknown there', () => {
    expect(judge([])).toEqual({ kind: 'no-profit' });
    expect(evaluate(item, source, undefined, now)).toEqual({ kind: 'no-profit' });
  });
  test('a minimum above what is listed', () => {
    expect(judge([[150, 5000, 5000]])).toEqual(hidden('minimum-too-high'));
  });
  test('a minimum above what fits', () => {
    expect(judge([[150, 500, 500]], { cargoM3: 100 })).toEqual(hidden('minimum-too-high'));
  });
  test('a minimum above what can be afforded', () => {
    expect(judge([[150, 500, 500]], { budgetIsk: 10_000 })).toEqual(hidden('minimum-too-high'));
  });
  test('a minimum above what can be sold at a profit', () => {
    // Only the 40 units at 100 are worth less than 115 after tax.
    expect(judge([[115, 100, 50]])).toEqual(hidden('minimum-too-high'));
  });
  test('an item too big or dear to bring one of is not blamed on the minimum', () => {
    expect(judge([[150, 500, 500]], { cargoM3: 1 }).kind).toBe('candidate');
    expect(judge([[150, 500, 500]], { budgetIsk: 99 }).kind).toBe('candidate');
  });
  test('low return', () => {
    expect(judge([[112, 30, 1]])).toEqual(hidden('low-return'));
  });
});

describe('planning', () => {
  const plan = (buy: BuyOrder[], change: Partial<TripSettings> = {}, updated24h = 0) => {
    const { items, from, to } = market([{ typeId: 1, to: { buy, updated24h } }]);
    return planTrip(items, from, to, { ...now, ...change });
  };
  const loaded = (...given: Parameters<typeof plan>) => plan(...given).load.map((line) => line.quantity);

  test('competition does not matter', () => {
    expect(loaded(three, {}, 50)).toEqual([80]);
  });
  test('only what the orders will take is loaded', () => {
    // 60 fit, but the second order takes no fewer than 50.
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
    ];
    expect(loaded(buy, { cargoM3: 120 })).toEqual([30]);
  });
  test('units are not sold to an order that pays less than they cost', () => {
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
      [101, 50, 1],
    ];
    expect(loaded(buy, { cargoM3: 120 })).toEqual([30]);
  });
  test('units stop before a loss when the hold is too small for the best orders', () => {
    // 60 fit. The 140 order needs 50 after the first 30, and units after the 40th cost more than 112 after tax.
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
      [112, 50, 1],
    ];
    const trip = plan(buy, { cargoM3: 120 });
    expect(trip.load.map((line) => line.quantity)).toEqual([40]);
    expect(trip.profit).toBeCloseTo(1_198.5);
  });
  test('units stop before a loss when other items take the space', () => {
    const fillers: Goods[] = Array.from({ length: 15 }, (_, i) => ({
      typeId: i + 2,
      volume: 1,
      from: { sell: [[100, 10]] },
      to: { buy: [[1_000, 10, 1]] },
    }));
    const { items, from, to } = market([
      {
        typeId: 1,
        volume: 1,
        from: {
          sell: [
            [100, 40],
            [130, 1000],
          ],
        },
        to: {
          buy: [
            [190, 30, 1],
            [185, 200, 100],
            [115, 90, 1],
          ],
        },
      },
      ...fillers,
    ]);
    const trip = planTrip(items, from, to, { ...now, cargoM3: 240, maxItems: 50 });
    const line = trip.load.find((one) => one.item.typeId === 1);
    expect(line?.quantity).toBe(40);
    expect(line?.profit).toBeCloseTo(2_336.25);
  });
  test('an item left out is not shown with units that lose money', () => {
    const buy: BuyOrder[] = [
      [150, 30, 1],
      [140, 60, 50],
      [112, 50, 1],
    ];
    const { items, from, to } = market([
      { typeId: 1, to: { buy } },
      { typeId: 2, to: { buy: [[300, 60, 1]] } },
    ]);
    const trip = planTrip(items, from, to, { ...now, cargoM3: 120, maxItems: 1 });
    expect(trip.load.map((line) => line.item.typeId)).toEqual([2]);
    expect(trip.others.map(({ line }) => [line.item.typeId, line.quantity])).toEqual([[1, 40]]);
  });
  test('fewer are loaded when all that fit would miss the minimum return', () => {
    // Too few fit for the best order. 60 sold to the other return 9.9%, and 59 return 10.0%.
    const buy: BuyOrder[] = [
      [150, 100, 80],
      [122.8, 100, 1],
    ];
    expect(loaded(buy, { cargoM3: 120 })).toEqual([59]);
  });
  test('space is shared so that both items meet a minimum', () => {
    // 13 of the first item would fit, but 11 leave room for 3 of the second and earn more.
    const { items, from, to } = market([
      {
        typeId: 1,
        volume: 1,
        from: { sell: [[50, 15]] },
        to: {
          buy: [
            [85, 7, 1],
            [58, 6, 4],
          ],
        },
      },
      {
        typeId: 2,
        volume: 1,
        from: {
          sell: [
            [50, 2],
            [57.5, 2],
          ],
        },
        to: { buy: [[64, 4, 3]] },
      },
    ]);
    const trip = planTrip(items, from, to, { ...now, cargoM3: 14 });
    expect(trip.load.map((line) => [line.item.typeId, line.quantity])).toEqual([
      [1, 11],
      [2, 3],
    ]);
  });
  test('hidden trades are listed', () => {
    expect(plan([[150, 5000, 5000]]).hidden['minimum-too-high']).toMatchObject([{ typeId: 1 }]);
  });
});
