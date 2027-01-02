import { TestBed } from '@angular/core/testing';
import type { BuyFile, HubId } from '@evehauler/trading';
import { FakePrices } from '../../testing/market';
import { PRICE_FETCH, PriceService } from './price.service';

let prices: FakePrices;
let service: PriceService;
beforeEach(() => {
  prices = new FakePrices({ hek: '2026-12-24T09:50:00.000Z' });
  TestBed.configureTestingModule({ providers: [{ provide: PRICE_FETCH, useValue: prices.fetch }] });
  service = TestBed.inject(PriceService);
});
const count = (key: string) => prices.requests.filter((request) => request === key).length;

test('a route needs only its own two hubs', async () => {
  const { source, destination, statics } = await service.load('jita', 'hek', 'list');
  expect([source.hub, destination.hub, statics.items.length]).toEqual(['jita', 'hek', 4]);
  expect(prices.requests).toHaveLength(4);
});
test('the older of the two times is given', async () => {
  expect(service.dataTime()).toBeNull();
  service.show(await service.load('jita', 'hek', 'list'));
  expect(service.dataTime()).toBe('2026-12-24T09:50:00.000Z');
});
test('files already downloaded are used again, but the index is checked', async () => {
  await service.load('jita', 'hek', 'list');
  prices.requests = [];
  await service.load('hek', 'jita', 'list');
  expect(prices.requests).toEqual(['index.json']);
});
test('new prices are picked up by the next load', async () => {
  await service.load('jita', 'hek', 'list');
  prices.publish('jita', '2026-12-24T10:05:00.000Z');
  expect((await service.load('jita', 'hek', 'list')).source.dataTime).toBe('2026-12-24T10:05:00.000Z');
});

describe('buy orders', () => {
  const buyFile = (hub: HubId) => prices.index.hubs[hub]!.buyFile!;
  test('are never downloaded for listing', async () => {
    const route = await service.load('jita', 'hek', 'list');
    expect(route.sell).toBe('list');
    expect(route.destination.items['1']!.buy).toEqual([]);
    expect(prices.requests.filter((key) => key.includes('buy'))).toEqual([]);
  });
  test('are downloaded for the destination alone when selling right away', async () => {
    const route = await service.load('jita', 'hek', 'now');
    expect(route.sell).toBe('now');
    expect(prices.requests.filter((key) => key.includes('buy'))).toEqual([buyFile('hek')]);
    expect(route.destination.items['1']!.buy[0]).toEqual([160, 30, 1]);
    expect(route.source.items['1']!.buy).toEqual([]);
  });
  test('already downloaded are used again, and never reach a list plan', async () => {
    await service.load('jita', 'hek', 'now');
    prices.requests = [];
    await service.load('jita', 'hek', 'now');
    expect((await service.load('jita', 'hek', 'list')).destination.items['1']!.buy).toEqual([]);
    expect(prices.requests).toEqual(['index.json', 'index.json']);
  });
  test('that have been deleted reload the index and use the new files', async () => {
    await service.load('jita', 'hek', 'list');
    const old = buyFile('hek');
    prices.requests = [];
    const loading = service.load('jita', 'hek', 'now');
    prices.publish('hek', '2026-12-24T15:00:00.000Z'); // just after the index was read
    const { destination } = await loading;
    expect(destination.dataTime).toBe('2026-12-24T15:00:00.000Z');
    expect(destination.items['1']!.buy).toHaveLength(3);
    expect([count(old), count(buyFile('hek')), count('index.json')]).toEqual([1, 1, 2]);
  });
  test('that stay missing are tried only once more', async () => {
    prices.missing.add(buyFile('hek'));
    await expect(service.load('jita', 'hek', 'now')).rejects.toMatchObject({ kind: 'unavailable' });
    expect(count('index.json')).toBe(2);
    expect(count(buyFile('hek'))).toBe(2);
    await expect(service.load('jita', 'hek', 'list')).resolves.toBeDefined();
  });
  test('missing from an older index are unavailable', async () => {
    delete prices.index.hubs.hek!.buyFile;
    await expect(service.load('jita', 'hek', 'now')).rejects.toMatchObject({ kind: 'unavailable' });
    await expect(service.load('jita', 'hek', 'list')).resolves.toBeDefined();
  });
  test('for another hub are refused', async () => {
    prices.files.set(buyFile('hek'), prices.files.get(buyFile('rens')));
    await expect(service.load('jita', 'hek', 'now')).rejects.toMatchObject({ kind: 'unavailable' });
  });
  test('from a few minutes before or after the other prices are fine', async () => {
    const buy = prices.files.get(buyFile('hek')) as BuyFile;
    prices.files.set(buyFile('hek'), { ...buy, dataTime: '2026-12-24T09:44:00.000Z' });
    await expect(service.load('jita', 'hek', 'now')).resolves.toBeDefined();
  });
});

describe('looking for newer prices', () => {
  const LATER = '2026-12-24T10:05:00.000Z';
  test.each([
    ['jita', true],
    ['hek', true],
    ['amarr', false],
  ] as const)('after new ones for %s, a trip from Jita to Hek says %s', async (hub, isNewer) => {
    const shown = await service.load('jita', 'hek', 'list');
    expect(await service.isNewer(shown)).toBe(false);
    prices.publish(hub, LATER);
    prices.requests = [];
    expect(await service.isNewer(shown)).toBe(isNewer);
    expect(prices.requests).toEqual(['index.json']);
  });
  test('older ones are not newer', async () => {
    const shown = await service.load('jita', 'hek', 'list');
    prices.publish('jita', '2026-12-24T09:00:00.000Z');
    expect(await service.isNewer(shown)).toBe(false);
  });
  test('a look that fails finds nothing', async () => {
    const shown = await service.load('jita', 'hek', 'list');
    prices.publish('jita', LATER);
    prices.missing.add('index.json');
    expect(await service.isNewer(shown)).toBe(false);
    prices.missing.clear();
    prices.down = true;
    expect(await service.isNewer(shown)).toBe(false);
    prices.down = false;
    delete prices.index.hubs.jita;
    expect(await service.isNewer(shown)).toBe(false);
    prices.index = { formatVersion: 2 } as unknown as typeof prices.index;
    expect(await service.isNewer(shown)).toBe(false);
  });
  test('changes neither the age nor the prices that other parts of the page get', async () => {
    const shown = await service.load('jita', 'hek', 'list');
    service.show(shown);
    const { file, dataTime } = prices.index.hubs.amarr!;
    const old = prices.files.get(file);
    for (const hub of ['jita', 'hek', 'amarr'] as const) prices.publish(hub, LATER);
    prices.files.set(file, old); // the last version stays for about an hour
    expect(await service.isNewer(shown)).toBe(true);
    expect((await service.hub('amarr')).dataTime).toBe(dataTime);
    expect(service.dataTime()).toBe('2026-12-24T09:50:00.000Z');
  });
});

describe('a tab left open until its files are gone', () => {
  test('the index is reloaded and the new file is used', async () => {
    await service.load('jita', 'hek', 'list');
    prices.publish('amarr', '2026-12-24T15:00:00.000Z');
    prices.requests = [];
    expect((await service.hub('amarr')).dataTime).toBe('2026-12-24T15:00:00.000Z');
    expect(count('index.json')).toBe(1);
  });
  test('it tries only once more', async () => {
    prices.missing.add(prices.index.hubs.jita!.file);
    await expect(service.load('jita', 'hek', 'list')).rejects.toMatchObject({ kind: 'unavailable' });
    expect(count('index.json')).toBe(2);
    expect(count(prices.index.hubs.jita!.file)).toBe(2);
  });
});

describe('problems', () => {
  test('no connection', async () => {
    prices.down = true;
    await expect(service.load('jita', 'hek', 'list')).rejects.toMatchObject({ kind: 'unavailable' });
    prices.down = false;
    await expect(service.load('jita', 'hek', 'list')).resolves.toBeDefined();
  });
  test('a hub with no prices yet', async () => {
    delete prices.index.hubs.hek;
    await expect(service.load('jita', 'hek', 'list')).rejects.toMatchObject({ kind: 'unavailable' });
  });
  test('files from a newer version of the site ask for a reload', async () => {
    prices.files.set(prices.index.hubs.jita!.file, { formatVersion: 2 });
    await expect(service.load('jita', 'hek', 'list')).rejects.toMatchObject({ kind: 'reload' });
  });
  test('a damaged file is a problem with the prices, not the page', async () => {
    prices.files.set(prices.index.hubs.jita!.file, { formatVersion: 1 });
    await expect(service.load('jita', 'hek', 'list')).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
