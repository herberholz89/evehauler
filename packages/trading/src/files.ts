/** The published price files, from section 6.4 of the design, and the checks made before using one. */

import type { SalesSummary } from './history.ts';
import { HUB_IDS } from './hubs.ts';
import type { HubId } from './hubs.ts';

export const FORMAT_VERSION = 1;
export const MAX_SELL_LEVELS = 15;
export const MAX_BUY_LEVELS = 10;

/** Cheapest first. */
export type SellLevel = [price: number, quantity: number];
/** Highest first. */
export type BuyLevel = [price: number, quantity: number, minQuantity: number];

export interface ItemPrices extends SalesSummary {
  sell: SellLevel[];
  buy: BuyLevel[];
  /** Units within 2% of the cheapest price, from every order. */
  nearStock: number;
  /** Units at up to 1.2 times the usual price, from every order. */
  fairStock: number;
  /** Not recorded for long enough yet when null. */
  usualStock: number | null;
  updated3h: number;
  updated24h: number;
}

export interface HubFile {
  formatVersion: 1;
  hub: HubId;
  dataTime: string;
  items: Record<string, ItemPrices>;
}

export interface PriceIndexEntry {
  file: string;
  dataTime: string;
  publishedAt: string;
}

export interface PriceIndex {
  formatVersion: 1;
  hubs: Partial<Record<HubId, PriceIndexEntry>>;
}

export interface ItemInfo {
  typeId: number;
  name: string;
  /** Packaged volume in m³. */
  volume: number;
  buildable: boolean;
}

export interface RouteInfo {
  jumps: number;
  lowestSecurity: number;
}

export type RouteKey = `${HubId}-${HubId}`;

export interface StaticFile {
  formatVersion: 1;
  items: ItemInfo[];
  routes: Record<RouteKey, { highSec: RouteInfo; shortest: RouteInfo }>;
}

/** How long browsers may keep a published file. Hub files are never changed once written. */
export function priceFileCaching(key: string): string {
  if (key === 'index.json') return 'public, max-age=30';
  if (key === 'static.json') return 'public, max-age=3600';
  return 'public, max-age=31536000, immutable';
}

export class FileFormatError extends Error {
  override name = 'FileFormatError';
  /** True when the file is from another version of the site, so reloading the page should help. */
  readonly wrongVersion: boolean;

  constructor(message: string, wrongVersion = false) {
    super(message);
    this.wrongVersion = wrongVersion;
  }
}

export function parseHubFile(value: unknown): HubFile {
  const file = versioned(value, 'Hub file');
  check(HUB_IDS.includes(file['hub'] as HubId), 'Hub file: unknown hub');
  check(isTime(file['dataTime']), 'Hub file: bad data time');
  const items = record(file['items'], 'Hub file items');
  for (const typeId in items) checkItemPrices(items[typeId], typeId);
  return value as HubFile;
}

export function parsePriceIndex(value: unknown): PriceIndex {
  const hubs = record(versioned(value, 'Index')['hubs'], 'Index hubs');
  for (const [hub, entry] of Object.entries(hubs)) {
    check(HUB_IDS.includes(hub as HubId), 'Index: unknown hub');
    const { file, dataTime, publishedAt } = record(entry, `Index entry for ${hub}`);
    check(typeof file === 'string' && /^hubs\/[a-z]+\/[\w-]+\.json$/.test(file), `Index: bad file name for ${hub}`);
    check(isTime(dataTime) && isTime(publishedAt), `Index: bad time for ${hub}`);
  }
  return value as PriceIndex;
}

export function parseStaticFile(value: unknown): StaticFile {
  const file = versioned(value, 'Item file');
  const { items } = file;
  check(Array.isArray(items), 'Item file: no items');
  for (const entry of items) {
    const { typeId, name, volume, buildable } = record(entry, 'Item');
    check(
      Number.isInteger(typeId) && typeof name === 'string' && isAmount(volume) && typeof buildable === 'boolean',
      'Item file: bad item',
    );
  }
  const routes = record(file['routes'], 'Routes');
  for (const from of HUB_IDS) {
    for (const to of HUB_IDS) {
      if (from === to) continue;
      const route = record(routes[`${from}-${to}`], `Route ${from}-${to}`);
      for (const kind of ['highSec', 'shortest']) {
        const { jumps, lowestSecurity } = record(route[kind], `Route ${from}-${to}`);
        check(isAmount(jumps) && Number.isFinite(lowestSecurity), `Bad route ${from}-${to}`);
      }
    }
  }
  return value as StaticFile;
}

function checkItemPrices(value: unknown, typeId: string): void {
  const prices = record(value, `Item ${typeId}`);
  const { sell, buy, usualStock } = prices;
  const good =
    Array.isArray(sell) &&
    sell.every((level) => isLevel(level, 2)) &&
    Array.isArray(buy) &&
    buy.every((level) => isLevel(level, 3)) &&
    (usualStock === null || isAmount(usualStock)) &&
    isAmount(prices['usualPrice']) &&
    isAmount(prices['medianAverage']) &&
    isAmount(prices['soldPerDay']) &&
    isAmount(prices['daysSold14']) &&
    isAmount(prices['daysSold30']) &&
    isAmount(prices['nearStock']) &&
    isAmount(prices['fairStock']) &&
    isAmount(prices['updated3h']) &&
    isAmount(prices['updated24h']);
  check(good, `Bad prices for item ${typeId}`);
}

function isLevel(value: unknown, length: number): boolean {
  return Array.isArray(value) && value.length === length && value.every((part) => isAmount(part) && part > 0);
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTime(value: unknown): boolean {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && !Number.isNaN(Date.parse(value));
}

function versioned(value: unknown, what: string): Record<string, unknown> {
  const file = record(value, what);
  const version = file['formatVersion'];
  if (typeof version === 'number' && version !== FORMAT_VERSION) {
    throw new FileFormatError(`${what}: version ${version} is not supported`, true);
  }
  check(version === FORMAT_VERSION, `${what}: no version`);
  return file;
}

function record(value: unknown, what: string): Record<string, unknown> {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), `${what}: not an object`);
  return value as Record<string, unknown>;
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new FileFormatError(message);
}
