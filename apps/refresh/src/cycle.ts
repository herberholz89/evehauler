/** One refresh of every hub. Section 6.3 of the design. */

import { HUB_IDS, HUBS, parseHubFile } from '@evehauler/trading';
import type { HubId } from '@evehauler/trading';
import { checkSnapshot } from './check.ts';
import type { DailyData } from './daily.ts';
import { RateLimited } from './esi.ts';
import type { EsiClient, Sleep, Snapshot } from './esi.ts';
import { messageOf } from './file.ts';
import { publishHub, publishStatic, publishStock, readIndex } from './publish.ts';
import type { Store } from './store.ts';
import { itemsWorthListing, summarizeHub } from './summarize.ts';

/** A little past `Expires`, so that every ESI server has the new data. */
const GRACE_MS = 2_000;
const RETRY_WAIT_MS = 10_000;
const WAIT_AFTER_FAILURE_MS = 60_000;
const DAY_MS = 86_400_000;

/** What one cycle needs to know from the ones before it. */
export interface CycleState {
  /** When each hub's region may next be requested. */
  notBefore: Partial<Record<HubId, number>>;
  /** Accepted order counts over the last day. */
  counts: Partial<Record<HubId, { at: number; count: number }[]>>;
}
export const newState = (): CycleState => ({ notBefore: {}, counts: {} });

export interface CycleDeps {
  esi: Pick<EsiClient, 'regionOrders'>;
  store: Store;
  data: () => Promise<DailyData>;
  state: CycleState;
  now: () => Date;
  /** Rejects if the job is told to stop. */
  sleep: Sleep;
  /** Ends the cycle before the next hub. */
  stop?: AbortSignal;
}

export type HubReport =
  | { result: 'published'; orders: number; dataTime: string }
  | { result: 'unchanged'; dataTime: string }
  | { result: 'failed'; reason: string };

export interface CycleReport {
  startedAt: string;
  hubs: Partial<Record<HubId, HubReport>>;
}

export async function runCycle(deps: CycleDeps): Promise<CycleReport> {
  const { state, now } = deps;
  const report: CycleReport = { startedAt: now().toISOString(), hubs: {} };
  let data: DailyData;
  try {
    data = await deps.data();
  } catch (error) {
    for (const hub of HUB_IDS) report.hubs[hub] = { result: 'failed', reason: messageOf(error) };
    await deps.sleep(WAIT_AFTER_FAILURE_MS);
    return report;
  }

  const due = (hub: HubId) => state.notBefore[hub] ?? 0;
  for (const hub of [...HUB_IDS].sort((a, b) => due(a) - due(b))) {
    const wait = due(hub) - now().getTime();
    if (wait > 0) await deps.sleep(wait);
    if (deps.stop?.aborted) break;
    state.notBefore[hub] = now().getTime() + WAIT_AFTER_FAILURE_MS;
    try {
      report.hubs[hub] = await refreshHub(hub, data, deps);
    } catch (error) {
      if (deps.stop?.aborted) break;
      report.hubs[hub] = { result: 'failed', reason: messageOf(error) };
    }
  }
  return report;
}

async function refreshHub(hub: HubId, data: DailyData, deps: CycleDeps): Promise<HubReport> {
  const { state, store, now } = deps;
  const snapshot = await download(hub, deps);
  // Nothing newer exists until then, so there is no point in asking sooner, whatever happens next.
  const expires = snapshot.expires.getTime() + GRACE_MS;
  state.notBefore[hub] = Math.max(expires, now().getTime() + RETRY_WAIT_MS);

  const dataTime = snapshot.lastModified.toISOString();
  const published = (await readIndex(store)).hubs[hub];
  if (published && published.dataTime >= dataTime) return { result: 'unchanged', dataTime: published.dataTime };

  const counts = (state.counts[hub] ?? []).filter(({ at }) => at > now().getTime() - DAY_MS);
  const recentCounts = counts.map(({ count }) => count);
  const checked = checkSnapshot(snapshot, recentCounts);
  if (!checked.ok) return { result: 'failed', reason: checked.reason };

  const file = summarizeHub({
    hub,
    snapshot,
    sales: data.sales.get(HUBS[hub].regionId) ?? new Map(),
    include: itemsWorthListing(data.sales),
    // The site doesn't use buy orders until Phase 2, and they add half as much again to every download.
    buyOrders: false,
    distance: data.distance,
    now: snapshot.lastModified,
  });
  parseHubFile(file); // the site refuses a whole file for one bad value, so keep the last good one instead
  await publishStatic(store, data.file);
  await publishHub(store, file, now());
  state.counts[hub] = [...counts, { at: now().getTime(), count: snapshot.orders.length }];
  await publishStock(store, file, now());
  return { result: 'published', orders: snapshot.orders.length, dataTime };
}

/** Tries twice. A rate limit is waited out in full first, which also holds up the hubs after this one. */
async function download(hub: HubId, { esi, sleep }: CycleDeps): Promise<Snapshot> {
  try {
    return await esi.regionOrders(HUBS[hub].regionId);
  } catch (error) {
    await sleep(error instanceof RateLimited ? error.retryAfterSeconds * 1_000 : RETRY_WAIT_MS);
  }
  try {
    return await esi.regionOrders(HUBS[hub].regionId);
  } catch (error) {
    if (error instanceof RateLimited) await sleep(error.retryAfterSeconds * 1_000);
    throw error;
  }
}
