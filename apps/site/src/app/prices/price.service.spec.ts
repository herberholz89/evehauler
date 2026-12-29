import { TestBed } from '@angular/core/testing';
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
  const { source, destination, statics } = await service.load('jita', 'hek');
  expect([source.hub, destination.hub, statics.items.length]).toEqual(['jita', 'hek', 4]);
  expect(prices.requests).toHaveLength(4);
});
test('the older of the two times is given', async () => {
  expect(service.dataTime()).toBeNull();
  service.show(await service.load('jita', 'hek'));
  expect(service.dataTime()).toBe('2026-12-24T09:50:00.000Z');
});
test('files already downloaded are used again, but the index is checked', async () => {
  await service.load('jita', 'hek');
  prices.requests = [];
  await service.load('hek', 'jita');
  expect(prices.requests).toEqual(['index.json']);
});
test('new prices are picked up by the next load', async () => {
  await service.load('jita', 'hek');
  prices.publish('jita', '2026-12-24T10:05:00.000Z');
  expect((await service.load('jita', 'hek')).source.dataTime).toBe('2026-12-24T10:05:00.000Z');
});

describe('a tab left open until its files are gone', () => {
  test('the index is reloaded and the new file is used', async () => {
    await service.load('jita', 'hek');
    prices.publish('amarr', '2026-12-24T15:00:00.000Z');
    prices.requests = [];
    expect((await service.hub('amarr')).dataTime).toBe('2026-12-24T15:00:00.000Z');
    expect(count('index.json')).toBe(1);
  });
  test('it tries only once more', async () => {
    prices.missing.add(prices.index.hubs.jita!.file);
    await expect(service.load('jita', 'hek')).rejects.toMatchObject({ kind: 'unavailable' });
    expect(count('index.json')).toBe(2);
    expect(count(prices.index.hubs.jita!.file)).toBe(2);
  });
});

describe('problems', () => {
  test('no connection', async () => {
    prices.down = true;
    await expect(service.load('jita', 'hek')).rejects.toMatchObject({ kind: 'unavailable' });
    prices.down = false;
    await expect(service.load('jita', 'hek')).resolves.toBeDefined();
  });
  test('a hub with no prices yet', async () => {
    delete prices.index.hubs.hek;
    await expect(service.load('jita', 'hek')).rejects.toMatchObject({ kind: 'unavailable' });
  });
  test('files from a newer version of the site ask for a reload', async () => {
    prices.files.set(prices.index.hubs.jita!.file, { formatVersion: 2 });
    await expect(service.load('jita', 'hek')).rejects.toMatchObject({ kind: 'reload' });
  });
  test('a damaged file is a problem with the prices, not the page', async () => {
    prices.files.set(prices.index.hubs.jita!.file, { formatVersion: 1 });
    await expect(service.load('jita', 'hek')).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
