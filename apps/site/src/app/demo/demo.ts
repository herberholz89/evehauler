/**
 * Made-up markets for trying the page during development. A switch in the corner picks one. None of
 * this is in the live build, and scripts/check-build.ts makes sure of that.
 */

import type { Provider } from '@angular/core';
import { HUB_IDS } from '@evehauler/trading';
import type {
  BuyFile,
  BuyOrder,
  HubFile,
  HubId,
  ItemInfo,
  ItemPrices,
  PriceIndex,
  StaticFile,
} from '@evehauler/trading';
import { PRICE_FETCH } from '../prices/price.service';
import type { PriceFetch } from '../prices/price.service';

const STORAGE_KEY = 'evehauler-demo';
const CHOICES = {
  live: 'Real prices',
  demo: 'Demo data',
  worst: 'Worst case',
  one: 'One result',
  none: 'No results',
  old: 'Old prices',
  missing: 'Missing prices',
};
type Choice = keyof typeof CHOICES;

export function demoProviders(): Provider[] {
  const saved = sessionStorage.getItem(STORAGE_KEY) as Choice | null;
  const choice: Choice = saved && saved in CHOICES ? saved : 'live';
  addSwitch(choice);
  return choice === 'live' ? [] : [{ provide: PRICE_FETCH, useValue: demoFetch(choice) }];
}

function addSwitch(current: Choice): void {
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Demo data / Worst case');
  select.style.cssText = 'position: fixed; right: 0.5rem; bottom: 0.5rem; width: auto';
  for (const [choice, name] of Object.entries(CHOICES)) select.add(new Option(name, choice, false, choice === current));
  select.addEventListener('change', () => {
    sessionStorage.setItem(STORAGE_KEY, select.value);
    location.reload();
  });
  document.body.append(select);
}

const ORDINARY = ['Tritanium', 'Hammerhead II', 'Raven', 'Warp Disruptor II', 'Nanite Repair Paste', 'Mobile Depot'];
/** The longest real names, the longest real words and a very short name. */
const LONG = [
  'Counterfeit Alliance Tournament Emergency Auxiliary Rebroadcasting System',
  'Standup M-Set Advanced Medium Ship Manufacturing Material Efficiency I',
  "Vigilant Tyrannos 'Xyston' Electronic Superiority Rigging ES-1020",
  'SPZ-3 "Torch" Laser Sight Combat Ocular Enhancer (right/black)',
  'Electromechanical Microprocessor Blueprint',
  'X',
];

/** In the worst case, these keep an item out of the load, one way each. */
const SPOILED: ((prices: ItemPrices) => Partial<ItemPrices>)[] = [
  () => ({ daysSold14: 2 }),
  ({ soldPerDay }) => ({ nearStock: soldPerDay * 900, updated24h: 5 }),
  ({ usualPrice }) => ({ usualPrice: usualPrice / 2 }),
  ({ medianAverage }) => ({ medianAverage: medianAverage / 2 }),
  () => ({ soldPerDay: 0.004, nearStock: 0 }),
  ({ sell }) => ({ sell: sell.map(([price, quantity]) => [price * 0.8, quantity]) }),
  () => ({ updated24h: 40 }),
];
/** More than a list of hidden trades shows. */
const SPOILED_EACH = 60;

function demoFetch(choice: Choice): PriceFetch {
  const isWorst = choice === 'worst';
  const names = isWorst ? LONG : ORDINARY;
  const good = choice === 'one' ? 1 : choice === 'none' ? 0 : isWorst ? 60 : 30;
  const count = isWorst ? good + SPOILED.length * SPOILED_EACH : good;
  // In the worst case, newer prices are found at the first look.
  const age = choice === 'old' ? 200 : isWorst ? 7 : 3;
  const dataTime = new Date(Date.now() - age * 60_000).toISOString();
  const scale = isWorst ? 3e9 : 1e5;

  const items = Array.from({ length: count }, (_, i): ItemInfo => {
    const name = names[i % names.length] ?? 'Item';
    const volume = isWorst ? (i % 2 === 0 ? 0.01 : 4.123) : 1 + (i % 7) * 5;
    return { typeId: i + 1, name: i < names.length ? name : `${name} ${i}`, volume, buildable: false };
  });
  const usualPriceOf = (item: ItemInfo, hub: HubId) => scale * (1 + (item.typeId % 9)) * (hub === 'jita' ? 1 : 1.5);
  const soldPerDayOf = (item: ItemInfo) => (isWorst ? 40_000 : 20 + item.typeId * 3);
  const buyOrders = (item: ItemInfo, hub: HubId): BuyOrder[] => {
    // The last few of the worst case want more than anyone can bring.
    if (item.typeId > count - 9 && isWorst) return [[usualPriceOf(item, hub), 250_000_000, 250_000_000]];
    return Array.from({ length: 20 }, (_, n) => [
      usualPriceOf(item, hub) * (0.95 - n / 100),
      Math.ceil(soldPerDayOf(item) / 20),
      n % 5 === 4 ? 5 : 1,
    ]);
  };
  const prices = (item: ItemInfo, hub: HubId): ItemPrices => {
    const found = goodPrices(item, hub);
    const spoil = hub === 'jita' ? undefined : SPOILED[Math.floor((item.typeId - 1 - good) / SPOILED_EACH)];
    return { ...found, ...spoil?.(found) };
  };
  const goodPrices = (item: ItemInfo, hub: HubId): ItemPrices => {
    const usualPrice = usualPriceOf(item, hub);
    const soldPerDay = soldPerDayOf(item);
    return {
      sell: Array.from({ length: 15 }, (_, n) => [usualPrice * (1 + n / 200), Math.ceil(soldPerDay / 10)]),
      buy: [],
      usualPrice,
      medianAverage: usualPrice * 0.97,
      soldPerDay,
      daysSold14: 14,
      daysSold30: 30,
      // In the worst case, some items with low competition have years of sales listed.
      nearStock: isWorst && item.typeId % 9 < 2 ? soldPerDay * 1_234 : soldPerDay / 2,
      fairStock: Math.round(soldPerDay * (1 + (item.typeId % 5))),
      usualStock: null,
      updated3h: item.typeId % 4,
      updated24h: item.typeId % 9,
    };
  };
  const route = { highSec: { jumps: 34, lowestSecurity: 0.5 }, shortest: { jumps: 11, lowestSecurity: 0.3 } };
  const statics: StaticFile = {
    formatVersion: 1,
    items,
    routes: Object.fromEntries(
      HUB_IDS.flatMap((from) => HUB_IDS.filter((to) => to !== from).map((to) => [`${from}-${to}`, route])),
    ) as StaticFile['routes'],
  };
  const index: PriceIndex = { formatVersion: 1, hubs: {} };
  const files = new Map<string, unknown>([
    ['index.json', index],
    ['static.json', statics],
  ]);
  for (const hub of HUB_IDS) {
    const file = `hubs/${hub}/demo.json`;
    const buyFile = `hubs/${hub}/demo-buy.json`;
    index.hubs[hub] = { file, buyFile, dataTime, publishedAt: dataTime };
    const listed = Object.fromEntries(items.map((item) => [item.typeId, prices(item, hub)]));
    files.set(file, { formatVersion: 1, hub, dataTime, items: listed } satisfies HubFile);
    const wanted = Object.fromEntries(items.map((item) => [item.typeId, buyOrders(item, hub)]));
    files.set(buyFile, { formatVersion: 1, hub, dataTime, items: wanted } satisfies BuyFile);
  }
  if (choice === 'missing') files.clear();
  let looks = 0;
  return (key) => {
    if (isWorst && key === 'index.json' && ++looks > 1) {
      for (const entry of Object.values(index.hubs)) entry.dataTime = new Date().toISOString();
    }
    const file = files.get(key);
    return Promise.resolve(file ? Response.json(file) : new Response('', { status: 404 }));
  };
}
