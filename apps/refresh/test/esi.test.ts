import { beforeEach, describe, expect, test } from 'vitest';
import { EsiClient, IncompleteSnapshot, RateLimited } from '../src/esi.ts';
import { FakeEsi, order } from './fake-esi.ts';

const REGION = 10000002;
let esi: FakeEsi;
let client: EsiClient;
beforeEach(() => {
  esi = new FakeEsi();
  esi.pages[REGION] = [[order(1), order(2)], [order(2), order(3)], [order(4)]];
  client = new EsiClient({
    fetch: esi.fetch,
    sleep: esi.sleep,
    now: () => new Date(esi.now),
    userAgent: 'EVEHauler/test (+http://localhost)',
  });
});
const pagesRequested = () => esi.requests.map(({ url }) => Number(url.searchParams.get('page')));

test('pages are combined and an order on two pages is kept once', async () => {
  const snapshot = await client.regionOrders(REGION);
  expect(snapshot.orders.map((o) => o.order_id).sort()).toEqual([1, 2, 3, 4]);
  expect(snapshot).toMatchObject({
    regionId: REGION,
    lastModified: new Date('2026-12-24T09:58:00Z'),
    expires: new Date('2026-12-24T10:03:00Z'),
  });
  expect(pagesRequested().sort()).toEqual([1, 2, 3]);
});

test('every request carries the compatibility date and User-Agent', async () => {
  await client.regionOrders(REGION);
  for (const { headers } of esi.requests) {
    expect(headers.get('X-Compatibility-Date')).toBe('2026-11-19');
    expect(headers.get('User-Agent')).toBe('EVEHauler/test (+http://localhost)');
  }
});

test('no more than 8 requests are open at once', async () => {
  esi.pages[REGION] = Array.from({ length: 40 }, (_, i) => [order(i)]);
  expect((await client.regionOrders(REGION)).orders).toHaveLength(40);
  expect(esi.mostOpen).toBe(8);
});

describe('a page that fails', () => {
  test('is retried twice with a growing wait, then the download is given up', async () => {
    esi.misbehave = (page) => (page === 2 ? { status: 502 } : undefined);
    await expect(client.regionOrders(REGION)).rejects.toThrow(IncompleteSnapshot);
    expect(pagesRequested().filter((page) => page === 2)).toHaveLength(3);
    expect(esi.sleeps).toHaveLength(2);
    expect(esi.sleeps[1]).toBeGreaterThan(esi.sleeps[0]!);
  });
  test('is used if a retry works', async () => {
    esi.misbehave = (page, attempt) => (page === 2 && attempt === 1 ? { status: 502 } : undefined);
    expect((await client.regionOrders(REGION)).orders).toHaveLength(4);
  });
  test('counts lost connections and cut-off replies as failures', async () => {
    esi.misbehave = (page, attempt) => {
      if (page === 2 && attempt === 1) return 'network-error';
      return page === 3 && attempt === 1 ? { body: '[{"order_id":' } : undefined;
    };
    expect((await client.regionOrders(REGION)).orders).toHaveLength(4);
    esi.misbehave = () => 'network-error';
    await expect(client.regionOrders(REGION)).rejects.toThrow(IncompleteSnapshot);
  });
  test('is not retried when asking again cannot help', async () => {
    esi.misbehave = (page) => (page === 2 ? { status: 404 } : undefined);
    await expect(client.regionOrders(REGION)).rejects.toThrow(IncompleteSnapshot);
    expect(pagesRequested().filter((page) => page === 2)).toHaveLength(1);
  });
});

test('pages from different refreshes are refused', async () => {
  esi.misbehave = (page) =>
    page === 3 ? { headers: { 'Last-Modified': 'Thu, 24 Dec 2026 10:03:00 GMT' } } : undefined;
  await expect(client.regionOrders(REGION)).rejects.toThrow(IncompleteSnapshot);
});

test.each(['Last-Modified', 'Expires', 'X-Pages'])('a reply with no usable %s is refused', async (header) => {
  esi.misbehave = () => ({ headers: { [header]: '' } });
  await expect(client.regionOrders(REGION)).rejects.toThrow(IncompleteSnapshot);
});

describe('rate limits', () => {
  test('a 429 stops at once and says how long to wait', async () => {
    esi.misbehave = () => ({ status: 429, headers: { 'Retry-After': '30' } });
    await expect(client.regionOrders(REGION)).rejects.toThrow(expect.objectContaining({ retryAfterSeconds: 30 }));
    await expect(client.regionOrders(REGION)).rejects.toThrow(RateLimited);
    expect(esi.sleeps).toEqual([]);
  });
  test('a 420 stops at once and waits for the error limit to reset', async () => {
    esi.misbehave = () => ({ status: 420, headers: { 'X-Esi-Error-Limit-Reset': '45' } });
    await expect(client.regionOrders(REGION)).rejects.toThrow(expect.objectContaining({ retryAfterSeconds: 45 }));
    expect(esi.requests).toHaveLength(1);
  });
  test('a wait is still given when ESI does not state one', async () => {
    esi.misbehave = () => ({ status: 429 });
    await expect(client.regionOrders(REGION)).rejects.toThrow(expect.objectContaining({ retryAfterSeconds: 60 }));
  });
  test('stops when less than 20% of the allowance is left', async () => {
    esi.remaining = 2_399;
    await expect(client.regionOrders(REGION)).rejects.toThrow(RateLimited);
    expect(pagesRequested()).toEqual([1]);
  });
  test('continues at exactly 20%', async () => {
    esi.remaining = 2_400;
    expect((await client.regionOrders(REGION)).orders).toHaveLength(4);
  });
  test('no new pages are requested once one has failed', async () => {
    esi.pages[REGION] = Array.from({ length: 100 }, (_, i) => [order(i)]);
    esi.misbehave = (page) => (page === 2 ? { status: 429, headers: { 'Retry-After': '30' } } : undefined);
    await expect(client.regionOrders(REGION)).rejects.toThrow(RateLimited);
    expect(esi.requests.length).toBeLessThan(20);
    expect(esi.open).toBe(0);
  });
});
