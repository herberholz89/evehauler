/** Writes price files in an order that never leaves the site pointing at a missing or partial one. */

import { parsePriceIndex, priceFileCaching } from '@evehauler/trading';
import type { BuyFile, HubFile, HubId, PriceIndex, StaticFile } from '@evehauler/trading';
import type { Store } from './store.ts';

const VERSIONS_KEPT = 12;

/** An index that is missing or damaged reads as empty, so the next refresh replaces it. */
export async function readIndex(store: Store): Promise<PriceIndex> {
  const text = await store.get('index.json');
  try {
    if (text !== null) return parsePriceIndex(JSON.parse(text));
  } catch {
    // Start again below.
  }
  return { formatVersion: 1, hubs: {} };
}

/** Call for one hub at a time, because the index is read, changed and written back. */
export async function publishHub(store: Store, files: { prices: HubFile; buy: BuyFile }, now: Date): Promise<void> {
  const { hub, dataTime } = files.prices;
  const folder = `hubs/${hub}/`;
  const version = `${folder}${dataTime.replace(/\.\d+Z$/, 'Z').replaceAll(':', '-')}`;
  const file = `${version}.json`;
  const buyFile = `${version}-buy.json`;
  await put(store, buyFile, JSON.stringify(files.buy));
  await put(store, file, JSON.stringify(files.prices));

  const index = await readIndex(store);
  index.hubs[hub] = { file, buyFile, dataTime, publishedAt: now.toISOString() };
  await put(store, 'index.json', JSON.stringify(index));

  try {
    await removeOldVersions(store, folder, version);
  } catch {
    // The new prices are already live, and the next refresh clears up again.
  }
}

function put(store: Store, key: string, body: string): Promise<void> {
  return store.put(key, body, { cacheControl: priceFileCaching(key) });
}

/** Names hold the time of the data, so the newest sort last. A hub file and its buy file share one. */
async function removeOldVersions(store: Store, folder: string, current: string): Promise<void> {
  const keys = await store.list(folder);
  const versionOf = (key: string) => key.replace(/(-buy)?\.json$/, '');
  const kept = new Set([...new Set(keys.map(versionOf))].sort().slice(-VERSIONS_KEPT)).add(current);
  for (const key of keys) if (!kept.has(versionOf(key))) await store.delete(key);
}

export async function publishStatic(store: Store, file: StaticFile): Promise<void> {
  const body = JSON.stringify(file);
  if ((await store.get('static.json')) !== body) await put(store, 'static.json', body);
}

/** Records the day's first fair stock, which later shows what is usual for the hub. */
export async function publishStock(store: Store, file: HubFile, now: Date): Promise<void> {
  const date = now.toISOString().slice(0, 10);
  const key = stockKey(file.hub, date);
  if ((await store.get(key)) !== null) return;
  const fairStock = Object.fromEntries(Object.entries(file.items).map(([item, prices]) => [item, prices.fairStock]));
  const body = JSON.stringify({ formatVersion: 1, hub: file.hub, date, fairStock });
  await put(store, key, body);
}

function stockKey(hub: HubId, date: string): string {
  return `stock/${hub}/${date}.json`;
}
