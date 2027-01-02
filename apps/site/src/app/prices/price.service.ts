import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import {
  FileFormatError,
  parseBuyFile,
  parseHubFile,
  parsePriceIndex,
  parseStaticFile,
  withBuyOrders,
} from '@evehauler/trading';
import type { BuyFile, HubFile, HubId, PriceIndex, StaticFile, TripSettings } from '@evehauler/trading';

/** Fetches a published file by its key, such as `index.json`. */
export type PriceFetch = (key: string, init?: RequestInit) => Promise<Response>;
export const PRICE_FETCH = new InjectionToken<PriceFetch>('PRICE_FETCH', {
  providedIn: 'root',
  factory: () => (key, init) => fetch(`/prices/${key}`, init),
});

/** `reload` means the page is older than the files, so only reloading it helps. */
export type PriceProblem = 'unavailable' | 'reload';

export class PriceError extends Error {
  readonly kind: PriceProblem;

  constructor(kind: PriceProblem, cause?: unknown) {
    super(`Prices: ${kind}`, { cause });
    this.kind = kind;
  }
}

export interface RoutePrices {
  /** How the goods are sold. For `now`, the destination carries its buy orders. */
  sell: TripSettings['sell'];
  source: HubFile;
  destination: HubFile;
  statics: StaticFile;
}

/** When a route's prices were current, which is the older time of its two hubs. */
export function olderTime({ source, destination }: RoutePrices): string {
  const [a, b] = [source.dataTime, destination.dataTime];
  return Date.parse(a) < Date.parse(b) ? a : b;
}

interface Download<T> {
  key: string;
  file: Promise<T>;
}

@Injectable({ providedIn: 'root' })
export class PriceService {
  readonly #fetch = inject(PRICE_FETCH);
  readonly #dataTime = signal<string | null>(null);
  #index: Promise<PriceIndex> | null = null;
  #statics: Promise<StaticFile> | null = null;
  /** The latest file downloaded for each hub. */
  readonly #hubs = new Map<HubId, Download<HubFile>>();
  readonly #buys = new Map<HubId, Download<BuyFile>>();

  /** When the prices on screen were current. With two hubs, the older time. */
  readonly dataTime = this.#dataTime.asReadonly();

  /** Checks for newer prices, then downloads only what has changed. */
  async load(from: HubId, to: HubId, sell: TripSettings['sell']): Promise<RoutePrices> {
    return this.#explain(async () => {
      void this.#readIndex(); // used, and any failure reported, by the lines below
      const [source, destination, statics] = await Promise.all([
        this.#hub(from),
        sell === 'now' ? this.#hubWithBuyOrders(to) : this.#hub(to),
        this.#readStatics(),
      ]);
      return { sell, source, destination, statics };
    });
  }

  /** Prices at one hub, as of the last load. */
  async hub(id: HubId): Promise<HubFile> {
    return this.#explain(() => this.#hub(id));
  }

  /**
   * Whether either hub has newer prices than these. Only looks: an item opened afterwards still gets
   * prices as of the last load. The browser may answer from a copy up to 30 seconds old, as for a load.
   */
  async isNewer({ source, destination }: RoutePrices): Promise<boolean> {
    try {
      const { hubs } = parsePriceIndex(await this.#read('index.json'));
      return [source, destination].some(({ hub, dataTime }) => {
        const latest = hubs[hub]?.dataTime;
        return latest !== undefined && Date.parse(latest) > Date.parse(dataTime);
      });
    } catch {
      return false;
    }
  }

  /** Call when a route's prices are put on screen. */
  show(prices: RoutePrices): void {
    this.#dataTime.set(olderTime(prices));
  }

  #hub(id: HubId): Promise<HubFile> {
    return this.#fromIndex((index) => this.#hubFile(id, index));
  }

  #hubWithBuyOrders(id: HubId): Promise<HubFile> {
    return this.#fromIndex(async (index) => {
      const [file, buy] = await Promise.all([this.#hubFile(id, index), this.#buyFile(id, index)]);
      if (buy.hub !== file.hub) throw new Error(`The buy orders for ${id} belong to ${buy.hub}`);
      return withBuyOrders(file, buy);
    });
  }

  async #fromIndex(read: (index: PriceIndex) => Promise<HubFile>): Promise<HubFile> {
    const index = this.#index ?? this.#readIndex();
    try {
      return await read(await index);
    } catch (error) {
      if (!(error instanceof MissingFile)) throw error;
      // Old versions are deleted after about an hour, so this index is out of date.
      const newer = this.#index === index ? this.#readIndex({ cache: 'no-cache' }) : this.#index;
      return await read(await (newer ?? this.#readIndex()));
    }
  }

  async #hubFile(id: HubId, index: PriceIndex): Promise<HubFile> {
    const key = index.hubs[id]?.file;
    if (!key) throw new Error(`There are no prices for ${id} yet`);
    return this.#download(this.#hubs, id, key, parseHubFile);
  }

  async #buyFile(id: HubId, index: PriceIndex): Promise<BuyFile> {
    const key = index.hubs[id]?.buyFile;
    if (!key) throw new Error(`There are no buy orders for ${id} yet`);
    return this.#download(this.#buys, id, key, parseBuyFile);
  }

  #download<T>(kept: Map<HubId, Download<T>>, id: HubId, key: string, parse: (value: unknown) => T): Promise<T> {
    const known = kept.get(id);
    if (known?.key === key) return known.file;
    const file = this.#read(key).then(parse);
    kept.set(id, { key, file });
    return this.#forgetOnFailure(file, () => kept.get(id)?.file === file && kept.delete(id));
  }

  #readIndex(init?: RequestInit): Promise<PriceIndex> {
    const index = this.#read('index.json', init).then(parsePriceIndex);
    this.#index = index;
    return this.#forgetOnFailure(index, () => this.#index === index && (this.#index = null));
  }

  #readStatics(): Promise<StaticFile> {
    if (this.#statics) return this.#statics;
    const statics = this.#read('static.json').then(parseStaticFile);
    this.#statics = statics;
    return this.#forgetOnFailure(statics, () => (this.#statics = null));
  }

  #forgetOnFailure<T>(reading: Promise<T>, forget: () => void): Promise<T> {
    reading.catch(forget);
    return reading;
  }

  async #read(key: string, init?: RequestInit): Promise<unknown> {
    const response = await this.#fetch(key, init);
    if (response.status === 404) throw new MissingFile(key);
    if (!response.ok) throw new Error(`${key} answered ${response.status}`);
    return response.json();
  }

  async #explain<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const reload = error instanceof FileFormatError && error.wrongVersion;
      throw new PriceError(reload ? 'reload' : 'unavailable', error);
    }
  }
}

class MissingFile extends Error {}
