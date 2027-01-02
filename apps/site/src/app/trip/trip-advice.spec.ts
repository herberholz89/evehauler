import { evaluate, planTrip } from '@evehauler/trading';
import type {
  HiddenReason,
  HubFile,
  HubId,
  ItemInfo,
  ItemPrices,
  LeftOutReason,
  Trip,
  TripSettings,
  TripWarning,
} from '@evehauler/trading';
import { emptyAdvice, hiddenDetail, hiddenText, leftOutText, routeText, warningText } from './trip-advice';

const settings: TripSettings = {
  from: 'jita',
  to: 'dodixie',
  cargoM3: 60_000,
  budgetIsk: 2e9,
  maxItems: 10,
  minReturn: 0.1,
  sell: 'list',
  updates: 'rarely',
  skills: { accounting: 0, brokerRelations: 0, advancedBrokerRelations: 0 },
  standings: { faction: 0, corporation: 0 },
};
const source: ItemPrices = {
  sell: [[100, 100_000]],
  buy: [],
  usualPrice: 100,
  medianAverage: 100,
  soldPerDay: 100,
  daysSold14: 14,
  daysSold30: 30,
  nearStock: 50,
  fairStock: 50,
  usualStock: null,
  updated3h: 0,
  updated24h: 2,
};
const there: ItemPrices = { ...source, sell: [[200, 50]], usualPrice: 200, medianAverage: 190 };
const now: TripSettings = { ...settings, sell: 'now' };

const route = (jumps: number, lowestSecurity: number) => ({ jumps, lowestSecurity });
test.each([
  [route(8, 0.5), route(8, 0.5), '8 jumps, all high-sec'],
  [route(6, 0.8), route(6, 0.8), '6 jumps, all high-sec'],
  [route(1, 1), route(1, 1), '1 jump, all high-sec'],
  [route(34, 0.5), route(11, 0.4), '34 jumps in high-sec, or 11 through low-sec (lowest 0.4)'],
  [route(15, 0.5), route(12, 0.1), '15 jumps in high-sec, or 12 through low-sec (lowest 0.1)'],
  [route(15, 0.5), route(9, 0), '15 jumps in high-sec, or 9 through null-sec (lowest 0.0)'],
  [route(20, 0.5), route(1, -0.2), '20 jumps in high-sec, or 1 through null-sec (lowest -0.2)'],
])('%j in high-sec and %j at the shortest is "%s"', (highSec, shortest, text) => {
  expect(routeText({ highSec, shortest })).toBe(text);
});

test.each<[TripWarning, string]>([
  [
    { kind: 'one-item', typeId: 1, name: 'Raven', share: 0.62 },
    "Raven is 62% of what you'll spend. If its price drops, much of your money is at risk.",
  ],
  [
    { kind: 'few-buyers', orders: 1, typeIds: [1], share: 0.5704 },
    "One buy order brings 57% of the profit. If it's filled before you arrive, you'll earn much less.",
  ],
  [
    { kind: 'few-buyers', orders: 2, typeIds: [1, 2], share: 0.7 },
    "Two buy orders bring 70% of the profit. If they're filled before you arrive, you'll earn much less.",
  ],
  [
    { kind: 'stock-listed', items: [{ typeId: 1, name: 'Mamba', days: 18.4 }] },
    "Mamba already has 18 days of sales listed near the cheapest price. If you're undercut, it could sell slowly.",
  ],
  [
    {
      kind: 'stock-listed',
      items: [5.44, 5.3, 5.2].map((days, i) => ({ typeId: i, name: i ? 'Other' : 'Mamba', days })),
    },
    "3 items already have over 5 days of sales listed near the cheapest price. Mamba has the most, with 5.4 days. If you're undercut, they could sell slowly.",
  ],
])('the warning %o is in plain words', (warning, text) => {
  expect(warningText(warning)).toBe(text);
});

test.each<[LeftOutReason, string]>([
  ['contested', 'Too much competition if you rarely update orders'],
  ['too-big', 'Bigger than your cargo space'],
  ['too-expensive', 'One costs more than your budget'],
  ['did-not-fit', 'Other items are a better fit'],
])('a trade left out as %s says "%s"', (reason, text) => {
  expect(leftOutText(reason, false)).toBe(text);
});

test('with nothing loaded, a trade that did not fit is not compared with other items', () => {
  expect(leftOutText('did-not-fit', true)).toBe('Needs more units than you can bring');
  expect(leftOutText('too-big', true)).toBe('Bigger than your cargo space');
});

test('buyers who want too much have their own heading', () => {
  expect(hiddenText('minimum-too-high')).toBe('buyers want more units than you can bring');
});

describe('the detail of a hidden item', () => {
  const item: ItemInfo = { typeId: 1, name: 'Widget', volume: 2, buildable: false };
  /** Also checks that the library really hides such an item for that reason. */
  const detail = (
    reason: HiddenReason,
    change: Partial<ItemPrices> | null,
    from: Partial<ItemPrices> = {},
    chosen = settings,
  ) => {
    const here = { ...source, ...from };
    const destination = change ? { ...there, ...change } : undefined;
    expect(evaluate(item, here, destination, chosen)).toEqual({ kind: 'hidden', reason });
    return hiddenDetail(reason, here, destination, chosen);
  };

  test('rarely sells', () => {
    expect(detail('rarely-sells', { daysSold14: 3 })).toBe('sold on 3 of the last 14 days');
    expect(detail('rarely-sells', null)).toBe('sold on 0 of the last 14 days');
  });
  test('stock ahead', () => {
    const contested = (change: Partial<ItemPrices>) => detail('stock-ahead', { updated24h: 4, ...change });
    const updated = '4 orders updated in 24 hours';
    expect(contested({ nearStock: 1_200 })).toBe(`12 days of sales listed near the cheapest price, ${updated}`);
    expect(contested({ nearStock: 1_234 })).toBe(`12 days of sales listed near the cheapest price, ${updated}`);
    expect(contested({ nearStock: 540 })).toBe(`5.4 days of sales listed near the cheapest price, ${updated}`);
    expect(contested({ nearStock: 40, soldPerDay: 0 })).toBe(
      `40 listed near the cheapest price, but 0 sold a day, ${updated}`,
    );
  });
  test('only profitable at a high price', () => {
    const high = { sell: [[390, 50]] as ItemPrices['sell'] };
    expect(detail('high-price-only', high, { sell: [[190, 100]] })).toBe('390 ISK now, usually 200 ISK');
  });
  test('two prices that would look the same are given in full', () => {
    const close = { sell: [[4_701_000, 50]] as ItemPrices['sell'], usualPrice: 4_698_500 };
    expect(detail('high-price-only', close, { sell: [[4_206_000, 100]] })).toBe(
      '4,701,000.00 ISK now, usually 4,698,500.00 ISK',
    );
  });
  test('unclear price', () => {
    expect(detail('unclear-price', { medianAverage: 130 })).toBe('usually 200 ISK at most, but 130 ISK on average');
  });
  test('too slow', () => {
    expect(detail('too-slow', { soldPerDay: 0.1, nearStock: 0, sell: [] })).toBe('0.1 sold a day');
    expect(detail('too-slow', { soldPerDay: 0.004, nearStock: 0, sell: [] })).toBe('under 0.01 sold a day');
    expect(detail('too-slow', { soldPerDay: 0, nearStock: 0, sell: [] })).toBe('0 sold a day');
  });
  test('low return uses the planned price', () => {
    const from = { sell: [[175, 100]] as ItemPrices['sell'] };
    expect(detail('low-return', {}, from)).toBe('buy at 175 ISK, sell at 200 ISK');
    expect(detail('low-return', { sell: [[390, 50]] }, from)).toBe('buy at 175 ISK, sell at 200 ISK');
    expect(detail('low-return', { usualPrice: 250, medianAverage: 250 }, from)).toBe('buy at 175 ISK, sell at 200 ISK');
  });
  test('low return uses the best buy order when selling right away', () => {
    const buy: ItemPrices['buy'] = [
      [110, 50, 1],
      [109, 50, 1],
    ];
    expect(detail('low-return', { buy }, {}, now)).toBe('buy at 100 ISK, sell at 110 ISK');
  });
  test('low return leaves out buy orders that cannot be filled', () => {
    const buy: ItemPrices['buy'] = [
      [200, 1_000, 500],
      [111, 50, 1],
    ];
    expect(detail('low-return', { buy }, { sell: [[100, 10]] }, { ...now, minReturn: 0.2 })).toBe(
      'buy at 100 ISK, sell at 111 ISK',
    );
    // Enough are listed, but only 3 cost less than the best order pays.
    const dearer: ItemPrices['sell'] = [
      [100, 3],
      [190, 1_000],
    ];
    expect(detail('low-return', { buy }, { sell: dearer }, { ...now, minReturn: 0.2 })).toBe(
      'buy at 100 ISK, sell at 111 ISK',
    );
  });
  test('a minimum that is too high counts only orders that would pay', () => {
    const buy: ItemPrices['buy'] = [
      [150, 90_000, 50_000],
      [140, 90_000, 40_000],
      [105, 10, 1],
    ];
    expect(detail('minimum-too-high', { buy }, {}, { ...now, cargoM3: 100 })).toBe('smallest order takes 40,000');
  });
});

describe('advice for an empty plan', () => {
  interface Goods {
    volume?: number;
    price?: number;
    listed?: number;
    there?: Partial<ItemPrices>;
  }
  const hub = (id: HubId, items: ItemPrices[]): HubFile => ({
    formatVersion: 1,
    hub: id,
    dataTime: '2026-12-24T10:00:00.000Z',
    items: Object.fromEntries(items.map((prices, i) => [i + 1, prices])),
  });
  /** What is said about these goods, each bought at 100 and sold at twice its price unless changed. */
  const advice = (goods: Goods[], change: Partial<TripSettings> = {}) => {
    const chosen = { ...settings, ...change };
    const items = goods.map(({ volume = 1 }, i) => ({ typeId: i + 1, name: `Item ${i}`, volume, buildable: false }));
    const from = hub(
      'jita',
      goods.map(({ price = 100, listed = 1_000 }) => ({ ...source, sell: [[price, listed]] })),
    );
    const to = hub(
      'dodixie',
      goods.map(({ price = 100, there: changes }) => ({
        ...there,
        sell: [[2 * price, 50]],
        usualPrice: 2 * price,
        medianAverage: 2 * price,
        ...changes,
      })),
    );
    const trip: Trip = planTrip(items, from, to, chosen);
    expect(trip.load).toEqual([]);
    return emptyAdvice(trip, from, to, chosen);
  };
  const times = <T>(count: number, value: T): T[] => Array<T>(count).fill(value);
  const dear: Goods = { price: 5e6 };
  const big: Goods = { volume: 900 };
  const contested: Goods = { there: { updated24h: 10 } };
  const low: Goods = { price: 175, there: { sell: [[200, 50]], usualPrice: 200, medianAverage: 200 } };
  const minimum: Goods = { volume: 2, listed: 100_000, there: { buy: [[200, 90_000, 50_000]] } };
  const limits = { budgetIsk: 1e6, cargoM3: 100 };

  test('a small budget', () => {
    expect(advice([...times(11, dear), { price: 3.4e6 }], limits)).toBe(
      '12 trades cost more than your budget. The cheapest needs 3.4M ISK.',
    );
    expect(advice([{ price: 3.4e6 }], limits)).toBe('1 trade costs more than your budget. It needs 3.4M ISK.');
  });
  test('a budget that follows the advice is enough', () => {
    expect(advice([{ price: 3_401_000 }], limits)).toBe('1 trade costs more than your budget. It needs 3.41M ISK.');
  });
  test('a small hold', () => {
    expect(advice([...times(11, big), { volume: 500 }], limits)).toBe(
      '12 trades are too big for your cargo space. The smallest needs 500 m³.',
    );
    expect(advice([{ volume: 500 }], limits)).toBe('1 trade is too big for your cargo space. It needs 500 m³.');
  });
  test('too much competition', () => {
    expect(advice(times(12, contested))).toBe(
      '12 trades have too much competition for orders you rarely update. Choose Daily or Often to see them.',
    );
    expect(advice([contested])).toBe(
      '1 trade has too much competition for orders you rarely update. Choose Daily or Often to see it.',
    );
  });
  test('too much competition counts only trades where one unit fits both limits', () => {
    const contestedDear: Goods = { ...contested, price: 5e6 };
    const contestedBig: Goods = { ...contested, volume: 900 };
    const atLimits: Goods = { ...contested, price: 1e6, volume: 100 };
    expect(advice([contested, contestedDear, contestedBig], limits)).toBe(
      '1 trade has too much competition for orders you rarely update. Choose Daily or Often to see it.',
    );
    expect(advice([contested, atLimits], limits)).toContain('2 trades have too much competition');
    expect(advice([contestedDear, contestedBig, low], limits)).toContain('1 trade earns less');
    expect(advice([contestedDear, contestedBig], limits)).toContain('Nothing on this route');
  });
  test('a high minimum profit', () => {
    expect(advice(times(12, low))).toBe('12 trades earn less than your minimum profit of 10%. Lower it to see them.');
    expect(advice([low], { minReturn: 0.07 })).toBe(
      '1 trade earns less than your minimum profit of 7%. Lower it to see this one.',
    );
  });
  test('a minimum profit is not to blame for a trade that would stay hidden without one', () => {
    // One sells for 2 ISK more, but the smallest broker fee is 100 ISK.
    const fee: Goods = { price: 2, there: { soldPerDay: 1, nearStock: 0, sell: [] } };
    expect(advice([fee], { minReturn: 0 })).toContain('Nothing on this route');
    expect(advice([fee])).toContain('Nothing on this route');
    expect(advice([fee, fee, low])).toBe(
      '1 trade earns less than your minimum profit of 10%. Lower it to see this one.',
    );
  });
  test('buyers who want more than fits', () => {
    expect(advice(times(12, minimum), { sell: 'now' })).toBe(
      '12 trades need more units than you can bring. More cargo space or budget may help.',
    );
    expect(advice([minimum], { sell: 'now' })).toBe(
      '1 trade needs more units than you can bring. More cargo space or budget may help.',
    );
  });
  test('more space or budget is not suggested when too few are on sale', () => {
    const scarce: Goods = { listed: 10, there: { buy: [[200, 100, 50]] } };
    expect(advice([scarce], { sell: 'now' })).toBe(
      'Nothing on this route sells well enough right now. Try another pair of hubs.',
    );
    expect(advice([scarce, scarce, minimum], { sell: 'now' })).toContain('1 trade needs more units');
  });
  test('a trade that fits, but pays only in larger amounts, is not called too expensive', () => {
    // Five fit, and the smallest broker fee of 100 ISK takes all they earn.
    const cheap: Goods = { price: 10 };
    expect(advice([cheap], { cargoM3: 5 })).toBe(
      '1 trade needs more units than you can bring. More cargo space or budget may help.',
    );
    expect(advice([cheap], { budgetIsk: 50 })).toBe(
      '1 trade needs more units than you can bring. More cargo space or budget may help.',
    );
  });
  test('the limit that rules out the most is named, and the first when they tie', () => {
    expect(advice([dear, big, big], limits)).toContain('2 trades are too big');
    expect(advice([dear, big, contested, low], limits)).toContain('costs more');
    expect(advice([big, contested, low], limits)).toContain('too big');
    expect(advice([contested, low], limits)).toContain('competition');
    expect(advice([{ there: { buy: [[110, 50, 1]] } }, minimum], { sell: 'now' })).toContain('earns less');
  });
  test('nothing to change', () => {
    const nothing = 'Nothing on this route sells well enough right now. Try another pair of hubs.';
    expect(advice([])).toBe(nothing);
    expect(advice([{ there: { daysSold14: 2 } }])).toBe(nothing);
  });
});
