import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { planTrip } from '@evehauler/trading';
import type { HubFile, ItemInfo, ItemPrices, StaticFile, TripSettings } from '@evehauler/trading';
import { FakePrices } from '../../testing/market';
import { DEFAULT_SETTINGS } from '../settings/settings.service';
import { HiddenTrades } from './hidden-trades';

const settings: TripSettings = { ...DEFAULT_SETTINGS, standings: DEFAULT_SETTINGS.standings.dodixie };
let fixture: ComponentFixture<HiddenTrades>;
let page: HTMLElement;

async function show(goods: [name: string, there: Partial<ItemPrices>][]) {
  const prices = new FakePrices();
  goods.forEach(([name, there], i) => prices.add(101 + i, name, there));
  const items = (prices.files.get('static.json') as StaticFile).items.filter(({ typeId }) => typeId > 100);
  await display(
    items,
    prices.files.get(prices.index.hubs.jita!.file) as HubFile,
    prices.files.get(prices.index.hubs.dodixie!.file) as HubFile,
  );
}
async function display(items: ItemInfo[], source: HubFile, destination: HubFile) {
  fixture ??= TestBed.createComponent(HiddenTrades);
  page = fixture.nativeElement as HTMLElement;
  fixture.componentRef.setInput('trip', planTrip(items, source, destination, settings));
  fixture.componentRef.setInput('source', source);
  fixture.componentRef.setInput('destination', destination);
  fixture.componentRef.setInput('settings', settings);
  await settle();
}
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
}
async function toggle(name: string) {
  const summary = [...page.querySelectorAll('summary')].find((element) => text(element).startsWith(name));
  summary!.click();
  await settle();
}
const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const headings = () => [...page.querySelectorAll('summary')].map(text);
const listed = () => [...page.querySelectorAll('details li')].map(text);

beforeEach(() => (fixture = undefined!));

const rare = { daysSold14: 3 };
const slow = { nearStock: 1_200, updated24h: 3 };

test('each reason opens its own list', async () => {
  await show([
    ['Rare', rare],
    ['Crowded', slow],
    ['Also rare', { ...rare, soldPerDay: 200 }],
  ]);
  expect(text(page.querySelector('h3'))).toBe('3 hidden');
  expect(headings()).toEqual(['2 rarely sells', '1 too much stock and competition']);
  expect(listed()).toEqual([]);
  await toggle('1 too much');
  expect(listed()).toEqual(['Crowded 12 days of sales listed near the cheapest price, 3 orders updated in 24 hours']);
  await toggle('2 rarely');
  expect(listed()).toEqual([
    'Also rare sold on 3 of the last 14 days',
    'Rare sold on 3 of the last 14 days',
    'Crowded 12 days of sales listed near the cheapest price, 3 orders updated in 24 hours',
  ]);
  await toggle('1 too much');
  expect(listed()).toHaveLength(2);
});

test('the 50 that sell for the most ISK a day come first, and the rest are counted', async () => {
  // Every other item sells fewer units at a much higher price.
  await show(
    Array.from({ length: 1_060 }, (_, i) => [
      `Item ${i}`,
      i % 2 ? { ...rare, soldPerDay: 10 + i, usualPrice: 100 } : { ...rare, soldPerDay: 1 + i / 100, usualPrice: 1e6 },
    ]),
  );
  await toggle('1,060 rarely');
  expect(listed()).toHaveLength(50);
  expect(listed()[0]).toMatch(/^Item 1058 /);
  expect(listed()[49]).toMatch(/^Item 960 /);
  expect(text(page.querySelector('details'))).toMatch(/and 1,010 more$/);
});

test('an item with no sales there at all comes last', async () => {
  const prices = new FakePrices();
  prices.add(101, 'Never sold');
  prices.add(102, 'Rare', rare);
  const source = prices.files.get(prices.index.hubs.jita!.file) as HubFile;
  const destination = prices.files.get(prices.index.hubs.dodixie!.file) as HubFile;
  delete destination.items['101'];
  const { items } = prices.files.get('static.json') as StaticFile;
  await display(items.slice(-2), source, destination);
  await toggle('2 rarely');
  expect(listed()).toEqual(['Rare sold on 3 of the last 14 days', 'Never sold sold on 0 of the last 14 days']);
});

test('a list stays open through a plan that hides nothing', async () => {
  await show([['Rare', rare]]);
  await toggle('1 rarely');
  await show([['Fine', {}]]);
  expect(text(page)).toBe('');
  await show([['Rare', rare]]);
  expect(page.querySelector('details')!.open).toBe(true);
  expect(listed()).toHaveLength(1);
});
