import { TestBed } from '@angular/core/testing';
import { FakePrices } from '../../testing/market';
import { NewerPrices } from './newer-prices';
import { PRICE_FETCH, PriceService } from './price.service';

const LATER = '2026-12-24T10:05:00.000Z';
let prices: FakePrices;
let newer: NewerPrices;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-12-24T10:05:00Z') });
  prices = new FakePrices();
  TestBed.configureTestingModule({ providers: [{ provide: PRICE_FETCH, useValue: prices.fetch }] });
  newer = TestBed.inject(NewerPrices);
});
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function show(from: 'jita' | 'rens' = 'jita', to: 'hek' | 'dodixie' = 'hek') {
  newer.watch(await TestBed.inject(PriceService).load(from, to, 'list'));
  prices.requests = [];
}
/** Lets time go by, a quarter of a minute at a time, as the clock does. */
async function pass(minutes: number) {
  for (let i = 0; i < minutes * 4; i++) {
    vi.advanceTimersByTime(15_000);
    await settle();
  }
}
async function settle() {
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
const see = (state: DocumentVisibilityState) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);

test('nothing is asked for before there are prices on screen', async () => {
  await pass(30);
  expect(prices.requests).toEqual([]);
});
test('prices are left alone until they are 6 minutes old', async () => {
  await show();
  await pass(0.75);
  expect(prices.requests).toEqual([]);
  await pass(0.25);
  expect(prices.requests).toEqual(['index.json']);
});
test('the age is that of the older hub', async () => {
  prices.publish('jita', LATER);
  await show();
  await pass(1);
  expect(prices.requests).toHaveLength(1);
});
test('there are at least 2 minutes between looks', async () => {
  await show();
  await pass(1);
  await pass(1.75);
  expect(prices.requests).toHaveLength(1);
  await pass(0.25);
  expect(prices.requests).toHaveLength(2);
  await pass(20);
  expect(prices.requests).toHaveLength(12);
});
test('the 2 minutes carry on when other prices are shown, or none for a while', async () => {
  await show();
  await pass(1);
  await show('rens', 'dodixie');
  await pass(1);
  newer.stop();
  await show();
  await pass(0.75);
  expect(prices.requests).toEqual([]);
  await pass(0.25);
  expect(prices.requests).toHaveLength(1);
});
test('a hidden tab asks for nothing, and looks at the next tick once it is visible', async () => {
  see('hidden');
  await show();
  await pass(30);
  expect(prices.requests).toEqual([]);
  see('visible');
  await pass(0.25);
  expect(prices.requests).toEqual(['index.json']);
});
test('it stops looking once newer prices are found', async () => {
  await show();
  await pass(1);
  expect(newer.available()).toBe(false);
  prices.publish('hek', LATER);
  await pass(2);
  expect(newer.available()).toBe(true);
  prices.requests = [];
  await pass(10);
  expect(prices.requests).toEqual([]);
  expect(newer.available()).toBe(true);
});
test('a failed look shows nothing, and is tried again 2 minutes later', async () => {
  prices.publish('amarr', LATER);
  await show();
  prices.publish('jita', LATER);
  prices.down = true;
  await pass(1);
  expect([prices.requests.length, newer.available()]).toEqual([1, false]);
  prices.down = false;
  await pass(1.75);
  expect([prices.requests.length, newer.available()]).toEqual([1, false]);
  await pass(0.25);
  expect([prices.requests.length, newer.available()]).toEqual([2, true]);
});
test('a newer hub that is not on the trip does not count', async () => {
  await show();
  prices.publish('amarr', LATER);
  await pass(5);
  expect(prices.requests).toHaveLength(3);
  expect(newer.available()).toBe(false);
});
test('showing other prices starts again from "not available"', async () => {
  await show();
  prices.publish('hek', LATER);
  await pass(1);
  expect(newer.available()).toBe(true);
  await show();
  expect(newer.available()).toBe(false);
});
test.each(['replaced', 'taken away'])('an answer about prices that have been %s is ignored', async (how) => {
  await show();
  prices.publish('hek', LATER);
  const release = prices.holdNext('index.json');
  await pass(1);
  expect(prices.requests).toEqual(['index.json']);
  if (how === 'replaced') await show('rens', 'dodixie');
  else newer.stop();
  release();
  await settle();
  expect(newer.available()).toBe(false);
});
test('nothing is asked for after the prices are taken away', async () => {
  await show();
  prices.publish('hek', LATER);
  await pass(1);
  newer.stop();
  prices.requests = [];
  expect(newer.available()).toBe(false);
  await pass(10);
  expect(prices.requests).toEqual([]);
});
