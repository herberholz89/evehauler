import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BuyFile, HubFile, HubId, PriceIndex, StaticFile } from '@evehauler/trading';
import { beforeEach, describe, expect, test } from 'vitest';
import { publishHub, publishStatic, publishStock } from '../src/publish.ts';
import { FolderStore, R2Store } from '../src/store.ts';
import { MemoryStore } from './memory-store.ts';

const now = new Date('2026-12-24T10:00:00Z');
const hubFile = (hub: HubId, minute = 0): HubFile => ({
  formatVersion: 1,
  hub,
  dataTime: new Date(now.getTime() + minute * 60_000).toISOString(),
  items: {
    '34': {
      sell: [[100, 5]],
      buy: [],
      usualPrice: 100,
      medianAverage: 95,
      soldPerDay: 50,
      daysSold14: 14,
      daysSold30: 30,
      nearStock: 5,
      fairStock: 5,
      usualStock: null,
      updated3h: 0,
      updated24h: 0,
    },
  },
});
const files = (hub: HubId, minute = 0): { prices: HubFile; buy: BuyFile } => {
  const prices = hubFile(hub, minute);
  return { prices, buy: { formatVersion: 1, hub, dataTime: prices.dataTime, items: { '34': [[95, 5, 1]] } } };
};
let store: MemoryStore;
beforeEach(() => {
  store = new MemoryStore();
});
const index = () => JSON.parse(store.files.get('index.json')!.body) as PriceIndex;

describe('publishing a hub', () => {
  test('the buy file and hub file are written before the index that names them', async () => {
    await publishHub(store, files('jita'), now);
    const buyFile = 'hubs/jita/2026-12-24T10-00-00Z-buy.json';
    const file = 'hubs/jita/2026-12-24T10-00-00Z.json';
    expect(store.writes).toEqual([buyFile, file, 'index.json']);
    expect(index()).toEqual({
      formatVersion: 1,
      hubs: {
        jita: { file, buyFile, dataTime: '2026-12-24T10:00:00.000Z', publishedAt: '2026-12-24T10:00:00.000Z' },
      },
    });
    expect(JSON.parse(store.files.get(buyFile)!.body)).toEqual(files('jita').buy);
    expect(JSON.parse(store.files.get(file)!.body)).toEqual(files('jita').prices);
  });
  test('files are cached for as long as they stay true', async () => {
    await publishHub(store, files('jita'), now);
    expect(store.files.get('index.json')!.cacheControl).toBe('public, max-age=30');
    for (const key of store.writes.slice(0, 2)) {
      expect(store.files.get(key)!.cacheControl).toBe('public, max-age=31536000, immutable');
    }
  });
  test.each([
    ['buy', /-buy\.json$/],
    ['hub', /Z\.json$/],
  ])('if the %s file fails, the index is unchanged', async (_name, failOn) => {
    await publishHub(store, files('jita'), now);
    const before = store.files.get('index.json')!.body;
    store.failOn = failOn;
    await expect(publishHub(store, files('jita', 5), now)).rejects.toThrow();
    expect(store.files.get('index.json')!.body).toBe(before);
  });
  test("other hubs' entries are kept", async () => {
    await publishHub(store, files('jita'), now);
    await publishHub(store, files('hek', 1), now);
    expect(Object.keys(index().hubs)).toEqual(['jita', 'hek']);
  });
  test('the newest 12 versions remain, each with its buy file', async () => {
    await publishHub(store, files('hek'), now);
    for (let i = 0; i < 13; i++) await publishHub(store, files('jita', i * 5), now);
    const kept = [...store.files.keys()].filter((key) => key.startsWith('hubs/jita/')).sort();
    const buyFiles = kept.filter((key) => key.endsWith('-buy.json'));
    const hubFiles = kept.filter((key) => !key.endsWith('-buy.json'));
    expect(hubFiles).toHaveLength(12);
    expect(buyFiles).toEqual(hubFiles.map((key) => key.replace('.json', '-buy.json')));
    expect(hubFiles[0]).toBe('hubs/jita/2026-12-24T10-05-00Z.json');
    expect(hubFiles.at(-1)).toBe(index().hubs.jita!.file);
    expect([...store.files.keys()].filter((key) => key.startsWith('hubs/hek/'))).toHaveLength(2);
  });
  test('failing to clear old versions does not undo a good refresh', async () => {
    for (let i = 0; i < 12; i++) await publishHub(store, files('jita', i), now);
    store.failDeletes = true;
    await publishHub(store, files('jita', 20), now);
    expect(index().hubs.jita!.dataTime).toBe(hubFile('jita', 20).dataTime);
  });
  test('an index that cannot be read is replaced', async () => {
    await store.put('index.json', 'damaged', { cacheControl: '' });
    await publishHub(store, files('jita'), now);
    expect(Object.keys(index().hubs)).toEqual(['jita']);
  });
});

test('the item file is written only when it changes', async () => {
  const file = { formatVersion: 1, items: [], routes: {} } as unknown as StaticFile;
  await publishStatic(store, file);
  await publishStatic(store, file);
  expect(store.writes).toEqual(['static.json']);
  expect(store.files.get('static.json')!.cacheControl).toBe('public, max-age=3600');
});

test('daily stock is written once a day', async () => {
  await publishStock(store, hubFile('jita'), now);
  await publishStock(store, hubFile('jita', 60), new Date('2026-12-24T23:59:00Z'));
  expect(store.writes).toEqual(['stock/jita/2026-12-24.json']);
  expect(JSON.parse(store.files.get(store.writes[0]!)!.body)).toEqual({
    formatVersion: 1,
    hub: 'jita',
    date: '2026-12-24',
    fairStock: { '34': 5 },
  });
  await publishStock(store, hubFile('jita'), new Date('2026-12-25T00:01:00Z'));
  expect(store.writes).toHaveLength(2);
});

test('the folder store keeps, lists and deletes files', async () => {
  const folder = new FolderStore(await mkdtemp(join(tmpdir(), 'evehauler-')));
  expect(await folder.get('hubs/jita/a.json')).toBeNull();
  expect(await folder.list('hubs/jita/')).toEqual([]);
  await folder.put('hubs/jita/a.json', 'A');
  await folder.put('hubs/hek/b.json', 'B');
  expect(await folder.get('hubs/jita/a.json')).toBe('A');
  expect(await folder.list('hubs/jita/')).toEqual(['hubs/jita/a.json']);
  await folder.delete('hubs/jita/a.json');
  expect(await folder.list('hubs/jita/')).toEqual([]);
});

describe('the R2 store', () => {
  const requests: Request[] = [];
  let answer: (request: Request) => Response;
  const r2 = new R2Store({
    endpoint: 'https://account.example',
    bucket: 'prices',
    accessKeyId: 'id',
    secretAccessKey: 'secret',
    fetch: (request) => {
      requests.push(request);
      return Promise.resolve(answer(request));
    },
  });
  beforeEach(() => {
    requests.length = 0;
    answer = () => new Response('');
  });

  test('writes signed JSON with its cache time', async () => {
    await r2.put('index.json', '{}', { cacheControl: 'public, max-age=30' });
    const [request] = requests;
    expect(request!.method).toBe('PUT');
    expect(request!.url).toBe('https://account.example/prices/index.json');
    expect(request!.headers.get('Authorization')).toContain('AWS4-HMAC-SHA256');
    expect(request!.headers.get('Cache-Control')).toBe('public, max-age=30');
    expect(request!.headers.get('Content-Type')).toBe('application/json');
    expect(await request!.text()).toBe('{}');
  });
  test('a missing file reads as null and any other problem is an error', async () => {
    answer = () => new Response('', { status: 404 });
    expect(await r2.get('index.json')).toBeNull();
    answer = () => new Response('', { status: 500 });
    await expect(r2.get('index.json')).rejects.toThrow('500');
    await expect(r2.put('a.json', '', { cacheControl: '' })).rejects.toThrow('500');
    await expect(r2.list('hubs/')).rejects.toThrow('500');
    await expect(r2.delete('a.json')).rejects.toThrow('500');
  });
  test('lists every page of a long listing', async () => {
    answer = (request) =>
      new URL(request.url).searchParams.has('continuation-token')
        ? new Response('<R><Contents><Key>hubs/b.json</Key></Contents><IsTruncated>false</IsTruncated></R>')
        : new Response(
            '<R><Contents><Key>hubs/a.json</Key></Contents><IsTruncated>true</IsTruncated>' +
              '<NextContinuationToken>x/y=</NextContinuationToken></R>',
          );
    expect(await r2.list('hubs/')).toEqual(['hubs/a.json', 'hubs/b.json']);
    expect(new URL(requests[1]!.url).searchParams.get('continuation-token')).toBe('x/y=');
  });
});
