import type { ItemInfo, ItemPrices, TripSettings } from '../src/index.ts';

/** A good trade. Tests change one thing at a time. */
export const settings: TripSettings = {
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
export const item: ItemInfo = { typeId: 1, name: 'Widget', volume: 2, buildable: false };
const base: ItemPrices = {
  sell: [],
  buy: [],
  usualPrice: 200,
  medianAverage: 190,
  soldPerDay: 100,
  daysSold14: 14,
  daysSold30: 30,
  nearStock: 50,
  fairStock: 50,
  usualStock: null,
  updated3h: 0,
  updated24h: 2,
};
export const source: ItemPrices = {
  ...base,
  sell: [
    [100, 40],
    [110, 1000],
  ],
};
export const dest: ItemPrices = { ...base, sell: [[200, 50]] };
