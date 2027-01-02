import { HUB_IDS, HUBS, parseBuyFile } from '@evehauler/trading';
import type { HubId, PriceIndex, StaticFile } from '@evehauler/trading';
import { beforeEach, describe, expect, test } from 'vitest';
import { newState, runCycle } from '../src/cycle.ts';
import type { CycleDeps } from '../src/cycle.ts';
import { EsiClient } from '../src/esi.ts';
import { FakeEsi, order } from './fake-esi.ts';
import { MemoryStore } from './memory-store.ts';

const MINUTE = 60_000;
let esi: FakeEsi;
let store: MemoryStore;
let deps: CycleDeps;
const regionOf = (hub: HubId) => HUBS[hub].regionId;

beforeEach(() => {
  esi = new FakeEsi();
  store = new MemoryStore();
  for (const hub of HUB_IDS) {
    esi.pages[regionOf(hub)] = [[order(regionOf(hub), { location_id: HUBS[hub].stationId })]];
  }
  const now = () => new Date(esi.now);
  const summary = { usualPrice: 100, medianAverage: 95, soldPerDay: 50, daysSold14: 14, daysSold30: 30 };
  deps = {
    esi: new EsiClient({ fetch: esi.fetch, sleep: esi.sleep, now, userAgent: 'test' }),
    store,
    now,
    sleep: esi.sleep,
    state: newState(),
    data: () =>
      Promise.resolve({
        file: { formatVersion: 1, items: [], routes: {} } as unknown as StaticFile,
        distance: () => 0,
        sales: new Map(HUB_IDS.map((hub) => [regionOf(hub), new Map([[34, summary]])])),
      }),
  };
});
const index = () => JSON.parse(store.files.get('index.json')!.body) as PriceIndex;
/** ESI makes new data every five minutes, on the clock. */
function keepRefreshing() {
  const inner = esi.fetch;
  const fetch: typeof inner = (input, init) => {
    const start = Math.floor(esi.now / (5 * MINUTE)) * 5 * MINUTE;
    esi.lastModified = new Date(start).toISOString();
    esi.expires = new Date(start + 5 * MINUTE).toISOString();
    return inner(input, init);
  };
  deps.esi = new EsiClient({ fetch, sleep: esi.sleep, now: () => new Date(esi.now), userAgent: 'test' });
}

test('one cycle publishes every hub, the item file and the daily stock', async () => {
  const report = await runCycle(deps);
  expect(Object.values(report.hubs).map((hub) => hub.result)).toEqual(Array(5).fill('published'));
  expect(Object.keys(index().hubs).sort()).toEqual([...HUB_IDS].sort());
  expect(store.files.has('static.json')).toBe(true);
  expect(store.files.has('stock/hek/2026-12-24.json')).toBe(true);
});

test('buy orders are published beside the hub file', async () => {
  const location_id = HUBS.jita.stationId;
  esi.pages[regionOf('jita')] = [[order(1, { location_id }), order(2, { location_id, is_buy_order: true, price: 90 })]];
  await runCycle(deps);
  const { file, buyFile } = index().hubs.jita!;
  expect(JSON.parse(store.files.get(file)!.body)).toMatchObject({ items: { '34': { buy: [] } } });
  expect(parseBuyFile(JSON.parse(store.files.get(buyFile!)!.body)).items['34']).toHaveLength(1);
});

test('no region is requested before its data expires', async () => {
  keepRefreshing();
  for (let i = 0; i < 4; i++) await runCycle(deps);
  for (const hub of HUB_IDS) {
    const times = esi.requests.filter(({ url }) => url.pathname.includes(String(regionOf(hub)))).map(({ at }) => at);
    expect(times).toHaveLength(4);
    times.slice(1).forEach((at, i) => {
      const expired = Math.floor(times[i]! / (5 * MINUTE)) * 5 * MINUTE + 5 * MINUTE;
      expect(at).toBeGreaterThanOrEqual(expired);
      expect(at).toBeLessThan(expired + MINUTE);
    });
  }
});

test('data that has not changed is not published again', async () => {
  await runCycle(deps);
  store.writes = [];
  const report = await runCycle(deps);
  expect(report.hubs.jita!.result).toBe('unchanged');
  expect(store.writes).toEqual([]);
});

describe('when something fails', () => {
  test("one region failing twice doesn't stop the other four", async () => {
    esi.misbehave = (_page, _attempt, region) => (region === regionOf('amarr') ? { status: 502 } : undefined);
    const report = await runCycle(deps);
    expect(report.hubs.amarr).toMatchObject({ result: 'failed' });
    expect(Object.keys(index().hubs).sort()).toEqual(['dodixie', 'hek', 'jita', 'rens']);
    // Two tries, each asking for the page three times.
    expect(esi.requests.filter(({ url }) => url.pathname.includes(String(regionOf('amarr'))))).toHaveLength(6);
  });
  test('ESI being down keeps the old files and times, then refreshes resume', async () => {
    keepRefreshing();
    await runCycle(deps);
    const before = store.files.get('index.json')!.body;
    const outageEnds = esi.now + 30 * MINUTE;
    esi.misbehave = () => (esi.now < outageEnds ? { status: 503 } : undefined);
    let failures = 0;
    while (esi.now < outageEnds - MINUTE) {
      const report = await runCycle(deps);
      if (Object.values(report.hubs).every((hub) => hub.result === 'failed')) {
        failures += 1;
        expect(store.files.get('index.json')!.body).toBe(before);
      }
    }
    expect(failures).toBeGreaterThan(1);
    while (esi.now < outageEnds + 10 * MINUTE) await runCycle(deps);
    for (const hub of HUB_IDS)
      expect(Date.parse(index().hubs[hub]!.dataTime)).toBeGreaterThanOrEqual(outageEnds - 5 * MINUTE);
  });
  test('a rate limit waits for the stated time before asking again', async () => {
    esi.misbehave = () => (esi.requests.length === 1 ? { status: 429, headers: { 'Retry-After': '30' } } : undefined);
    const report = await runCycle(deps);
    expect(esi.requests[1]!.at - esi.requests[0]!.at).toBeGreaterThanOrEqual(30_000);
    expect(Object.values(report.hubs).map((hub) => hub.result)).toEqual(Array(5).fill('published'));
  });
  test('daily data that cannot be loaded is asked for once a cycle, and ESI is left alone', async () => {
    let asked = 0;
    deps.data = () => {
      asked += 1;
      return Promise.reject(new Error('no sales'));
    };
    const report = await runCycle(deps);
    expect(asked).toBe(1);
    expect(Object.values(report.hubs)).toEqual(Array(5).fill({ result: 'failed', reason: 'no sales' }));
    expect(esi.requests).toEqual([]);
    expect(esi.sleeps).toEqual([MINUTE]); // so that it isn't asked for again at once
  });
  test('a sudden drop in orders is not published, and is not asked for again until it expires', async () => {
    keepRefreshing();
    esi.pages[regionOf('jita')] = [Array.from({ length: 100 }, (_, i) => order(i))];
    await runCycle(deps);
    const before = index().hubs.jita;
    esi.pages[regionOf('jita')] = [[order(1)]];
    esi.requests = [];
    const report = await runCycle(deps);
    expect(report.hubs.jita).toMatchObject({ result: 'failed', reason: expect.stringContaining('under 70%') });
    expect(index().hubs.jita).toEqual(before);
    expect(esi.requests.filter(({ url }) => url.pathname.includes(String(regionOf('jita'))))).toHaveLength(1);
  });
  test('prices the site would refuse are not published', async () => {
    keepRefreshing();
    await runCycle(deps);
    const before = index().hubs.jita;
    esi.pages[regionOf('jita')] = [[order(1, { price: 0 })]];
    const { hubs } = await runCycle(deps);
    expect(hubs.jita).toEqual({ result: 'failed', reason: 'Bad prices for item 34' });
    expect(hubs.amarr).toMatchObject({ result: 'published' });
    expect(index().hubs.jita).toEqual(before);
  });
  test('buy orders the site would refuse are not published', async () => {
    keepRefreshing();
    await runCycle(deps);
    const before = index().hubs.jita;
    esi.pages[regionOf('jita')] = [[order(1, { is_buy_order: true, price: 0 })]];
    const { hubs } = await runCycle(deps);
    expect(hubs.jita).toEqual({ result: 'failed', reason: 'Bad buy orders for item 34' });
    expect(index().hubs.jita).toEqual(before);
  });
  test('an interrupted upload leaves the last good prices in place', async () => {
    keepRefreshing();
    await runCycle(deps);
    const before = index().hubs.jita;
    store.failOn = /^hubs\/jita/;
    expect((await runCycle(deps)).hubs.jita).toMatchObject({ result: 'failed', reason: 'upload interrupted' });
    expect(index().hubs.jita).toEqual(before);
    store.failOn = null;
    expect((await runCycle(deps)).hubs.jita).toMatchObject({ result: 'published' });
  });
});

test('stopping ends the cycle between hubs', async () => {
  const stop = new AbortController();
  store.put = async (key, body, options) => {
    await MemoryStore.prototype.put.call(store, key, body, options);
    if (key === 'index.json') stop.abort();
  };
  const report = await runCycle({ ...deps, stop: stop.signal });
  expect(Object.keys(report.hubs)).toHaveLength(1);
});
