import { HUB_IDS } from '@evehauler/trading';
import type { BuyFile, HubFile, HubId, ItemInfo, ItemPrices, PriceIndex, StaticFile } from '@evehauler/trading';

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
  updated3h: 1,
  updated24h: 2,
};
const route = { highSec: { jumps: 15, lowestSecurity: 0.5 }, shortest: { jumps: 12, lowestSecurity: 0.3 } };

/** Selling right away pays for Widget, then Gadget, then the Dust collector, but not for Sprocket. */
const buyOrders: BuyFile['items'] = {
  '1': [
    [160, 30, 1],
    [150, 30, 1],
    [90, 1_000, 1],
  ],
  '2': [[180, 20, 1]],
  '3': [[170, 50, 1]],
  '4': [[20, 10, 1]],
};

/**
 * Prices as the site would download them. Three items are worth taking from Jita to anywhere:
 * Widget earns most, then Gadget, then Sprocket. A fourth rarely sells.
 */
export class FakePrices {
  requests: string[] = [];
  missing = new Set<string>();
  down = false;
  index: PriceIndex = { formatVersion: 1, hubs: {} };
  files = new Map<string, unknown>();
  readonly #held = new Map<string, Promise<void>>();

  constructor(dataTimes: Partial<Record<HubId, string>> = {}, fallback = '2026-12-24T10:00:00.000Z') {
    const items: ItemInfo[] = [
      { typeId: 1, name: 'Widget', volume: 2, buildable: false },
      { typeId: 2, name: 'Gadget', volume: 5, buildable: false },
      { typeId: 3, name: 'Sprocket', volume: 1, buildable: true },
      { typeId: 4, name: 'Dust collector', volume: 1, buildable: false },
    ];
    const routes = Object.fromEntries(
      HUB_IDS.flatMap((a) => HUB_IDS.filter((b) => a !== b).map((b) => [`${a}-${b}`, route])),
    ) as StaticFile['routes'];
    this.files.set('static.json', { formatVersion: 1, items, routes } satisfies StaticFile);
    for (const hub of HUB_IDS) this.publish(hub, dataTimes[hub] ?? fallback);
  }

  /** Adds an item that Jita sells at 150. Everywhere else it goes for 200, apart from any changes. */
  add(typeId: number, name: string, there: Partial<ItemPrices> = {}): void {
    (this.files.get('static.json') as StaticFile).items.push({ typeId, name, volume: 1, buildable: false });
    for (const [hub, { file }] of Object.entries(this.index.hubs)) {
      const { items } = this.files.get(file) as HubFile;
      items[typeId] = hub === 'jita' ? { ...base, sell: [[150, 500]] } : { ...base, sell: [[200, 50]], ...there };
    }
  }

  publish(hub: HubId, dataTime: string): void {
    const cheap = hub === 'jita';
    const sell = (low: number, high: number): Partial<ItemPrices> => ({ sell: [cheap ? [low, 500] : [high, 50]] });
    const file: HubFile = {
      formatVersion: 1,
      hub,
      dataTime,
      items: {
        '1': { ...base, ...sell(100, 200) },
        '2': { ...base, ...sell(150, 200) },
        '3': { ...base, ...sell(160, 200), fairStock: 400 },
        '4': { ...base, ...sell(10, 200), daysSold14: 2 },
      },
    };
    const key = `hubs/${hub}/${dataTime.replace(/\D/g, '-')}.json`;
    const buyKey = key.replace('.json', '-buy.json');
    const old = this.index.hubs[hub];
    if (old) this.files.delete(old.file);
    if (old?.buyFile) this.files.delete(old.buyFile);
    this.files.set(key, file);
    this.files.set(buyKey, { formatVersion: 1, hub, dataTime, items: buyOrders } satisfies BuyFile);
    this.index = structuredClone(this.index);
    this.index.hubs[hub] = { file: key, buyFile: buyKey, dataTime, publishedAt: dataTime };
  }

  /** Makes the next answer for a file wait, as it was when asked for. Gives the function that lets it through. */
  holdNext(key: string): () => void {
    let release = () => {};
    this.#held.set(key, new Promise((resolve) => (release = resolve)));
    return release;
  }

  readonly fetch = (key: string): Promise<Response> => {
    this.requests.push(key);
    const answer = this.#answer(key);
    const held = this.#held.get(key);
    this.#held.delete(key);
    return held ? held.then(() => answer) : answer;
  };

  #answer(key: string): Promise<Response> {
    if (this.down) return Promise.reject(new TypeError('Failed to fetch'));
    const body = key === 'index.json' ? this.index : this.files.get(key);
    if (!body || this.missing.has(key)) return Promise.resolve(new Response('Not found', { status: 404 }));
    return Promise.resolve(new Response(JSON.stringify(body)));
  }
}
