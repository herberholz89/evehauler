import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import { FileFormatError, parseHubFile, parsePriceIndex, parseStaticFile } from '@evehauler/trading';
import type { HubFile, HubId, PriceIndex, StaticFile } from '@evehauler/trading';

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
  source: HubFile;
  destination: HubFile;
  statics: StaticFile;
}

@Injectable({ providedIn: 'root' })
export class PriceService {
  readonly #fetch = inject(PRICE_FETCH);
  readonly #dataTime = signal<string | null>(null);
  #index: Promise<PriceIndex> | null = null;
  #statics: Promise<StaticFile> | null = null;
  /** The latest file downloaded for each hub. */
  readonly #hubs = new Map<HubId, { key: string; file: Promise<HubFile> }>();

  /** When the prices on screen were current. With two hubs, the older time. */
  readonly dataTime = this.#dataTime.asReadonly();

  /** Checks for newer prices, then downloads only what has changed. */
  async load(from: HubId, to: HubId): Promise<RoutePrices> {
    return this.#explain(async () => {
      void this.#readIndex(); // used, and any failure reported, by the lines below
      const [source, destination, statics] = await Promise.all([this.#hub(from), this.#hub(to), this.#readStatics()]);
      return { source, destination, statics };
    });
  }

  /** Prices at one hub, as of the last load. */
  async hub(id: HubId): Promise<HubFile> {
    return this.#explain(() => this.#hub(id));
  }

  /** Call when a route's prices are put on screen. */
  show({ source, destination }: RoutePrices): void {
    const [a, b] = [source.dataTime, destination.dataTime];
    this.#dataTime.set(Date.parse(a) < Date.parse(b) ? a : b);
  }

  async #hub(id: HubId): Promise<HubFile> {
    const index = this.#index ?? this.#readIndex();
    try {
      return await this.#hubFile(id, await index);
    } catch (error) {
      if (!(error instanceof MissingFile)) throw error;
      // Old versions are deleted after about an hour, so this index is out of date.
      const newer = this.#index === index ? this.#readIndex({ cache: 'no-cache' }) : this.#index;
      return await this.#hubFile(id, await (newer ?? this.#readIndex()));
    }
  }

  async #hubFile(id: HubId, index: PriceIndex): Promise<HubFile> {
    const key = index.hubs[id]?.file;
    if (!key) throw new Error(`There are no prices for ${id} yet`);
    const known = this.#hubs.get(id);
    if (known?.key === key) return known.file;
    const file = this.#read(key).then(parseHubFile);
    this.#hubs.set(id, { key, file });
    return this.#forgetOnFailure(file, () => this.#hubs.get(id)?.file === file && this.#hubs.delete(id));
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
