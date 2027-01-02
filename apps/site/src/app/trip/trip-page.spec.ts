import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { StaticFile } from '@evehauler/trading';
import { FakePrices } from '../../testing/market';
import { App } from '../app';
import { provideSiteRouter } from '../app.routes';
import { PRICE_FETCH } from '../prices/price.service';
import { STORAGE_KEY } from '../settings/settings.service';
import type { Settings } from '../settings/settings.service';

let prices: FakePrices;
let fixture: ComponentFixture<App>;
let page: HTMLElement;

async function open(fake = new FakePrices(), address = '/') {
  prices = fake;
  if (page) page.remove();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideSiteRouter(), { provide: PRICE_FETCH, useValue: prices.fetch }],
  });
  fixture = TestBed.createComponent(App);
  page = fixture.nativeElement as HTMLElement;
  document.body.append(page); // forms only submit from a page that is in the document
  TestBed.inject(Router).setUpLocationChangeListener(); // the site's own start does this, for the Back button
  await visit(address);
}
/** Opens an address inside the site, as a link does. */
async function visit(address: string) {
  await TestBed.inject(Router).navigateByUrl(address);
  await settle();
}
/** Lets downloads finish and the page catch up. */
async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
  }
}
beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:03:00Z') });
  await open();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const all = (selector: string) => [...page.querySelectorAll<HTMLElement>(selector)];
function field(label: string): HTMLInputElement & HTMLSelectElement {
  const found = all('label').find((element) => text(element).startsWith(label)) as HTMLLabelElement | undefined;
  if (!found?.control) throw new Error(`No field called ${label}`);
  return found.control as HTMLInputElement & HTMLSelectElement;
}
async function enter(label: string, value: string) {
  const input = field(label);
  input.value = value;
  input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  await settle();
}
async function click(name: string) {
  const button = all('button').find((element) => text(element).startsWith(name));
  if (!button) throw new Error(`No button called ${name}`);
  button.click();
  await settle();
}
const plan = () => click('Plan trip');
/** Opens or closes a list by the start of its heading. */
async function toggle(name: string) {
  const summary = all('summary').find((element) => text(element).startsWith(name));
  if (!summary) throw new Error(`No list called ${name}`);
  summary.click();
  await settle();
}
const errorFor = (label: string) => {
  const id = field(label).getAttribute('aria-describedby')?.split(' ') ?? [];
  return id.map((one) => text(page.querySelector(`#${one}`))).join(' ');
};
const items = () => all('.load tbody .item-name').map(text);
const cells = (column: string) => all(`.load tbody [data-label="${column}"]`).map(text);
const total = (name: string) =>
  text(
    all('.totals div')
      .find((div) => text(div).startsWith(name))
      ?.querySelector('dd'),
  );

test('nothing is downloaded until a trip is asked for', async () => {
  expect(prices.requests).toEqual([]);
  await plan();
  expect(items()).toEqual(['Widget', 'Gadget', 'Sprocket']);
});

test('totals match the table', async () => {
  await plan();
  // 60 of each, which is a fifth of three days of sales. Each sells at 200, less 10.5%.
  expect(cells('Quantity')).toEqual(['60', '60', '60']);
  expect(cells('Profit')).toEqual(['4.74k ISK', '1.74k ISK', '1.14k ISK']);
  expect(total('Expected profit')).toBe('7.62k ISK');
  expect(total('Cost')).toBe('24.6k ISK');
  expect(total('Space used')).toContain('480 of 60,000 m³');
  expect(total('Route')).toContain('15 jumps');
  expect(total('Route')).toContain('high-sec');
});

describe('fields', () => {
  test('a changed field updates the plan straight away', async () => {
    await plan();
    await enter('Cargo space', '120');
    expect(total('Space used')).toContain('of 120 m³');
    await enter('To', 'hek');
    expect(text(page.querySelector('.results h2'))).toContain('Jita to Hek');
  });
  test.each([
    ['Budget', 'abc', 'Enter an amount such as 2B, 500M or 750k'],
    ['Budget', '', 'Enter an amount such as 2B, 500M or 750k'],
    ['Cargo space', '-5', 'Enter a number above 0'],
    ['Shopping list length', '2.5', 'Enter a whole number from 1 to 50'],
    ['Minimum profit', '-1', 'Enter a percentage from 0 to 1,000'],
    ['Faction standing', '11', 'Enter a number from -10 to 10'],
  ])('%s of "%s" is explained beside the field and keeps the last good plan', async (label, value, message) => {
    await plan();
    const before = cells('Profit');
    await enter(label, value);
    expect(errorFor(label)).toContain(message);
    expect(field(label).getAttribute('aria-invalid')).toBe('true');
    expect(cells('Profit')).toEqual(before);
    await enter(label, label === 'Budget' ? '1B' : '5');
    expect(errorFor(label)).not.toContain(message);
    expect(field(label).getAttribute('aria-invalid')).not.toBe('true');
  });
  test('planning with a bad amount goes to that field instead', async () => {
    await enter('Budget', 'abc');
    await plan();
    expect(prices.requests).toEqual([]);
    expect(document.activeElement).toBe(field('Budget'));
  });
  test('planning with a bad amount among the closed options opens them', async () => {
    await enter('Shopping list length', '0');
    await plan();
    expect(page.querySelector('details')!.open).toBe(true);
    expect(document.activeElement).toBe(field('Shopping list length'));
  });
  test('the same hub twice asks for two different hubs', async () => {
    await plan();
    await enter('To', 'jita');
    expect(errorFor('To')).toContain('Choose two different hubs');
    expect(items()).toHaveLength(3);
    await enter('From', 'amarr');
    expect(errorFor('To')).not.toContain('Choose two different hubs');
    expect(text(page.querySelector('.results h2'))).toContain('Amarr to Jita');
  });
  test('better skills raise the profit', async () => {
    await plan();
    await enter('Accounting', '5');
    // Sales tax falls from 7.5% to 3.375%.
    expect(total('Expected profit')).toBe('9.11k ISK');
  });
  test('standings belong to the hub where goods are sold', async () => {
    await enter('Faction standing', '10');
    await enter('To', 'hek');
    expect(field('Faction standing').value).toBe('0');
    await enter('To', 'dodixie');
    expect(field('Faction standing').value).toBe('10');
  });
  test('settings and skills survive a reload', async () => {
    await enter('Budget', '500M');
    await enter('Accounting', '4');
    await enter('To', 'rens');
    await open();
    expect([field('Budget').value, field('Accounting').value, field('To').value]).toEqual(['500M', '4', 'rens']);
  });
});

describe('sorting', () => {
  beforeEach(plan);
  const sortedBy = () => all('.load th[aria-sort]').map((th) => `${text(th)} ${th.getAttribute('aria-sort')}`);
  test('columns sort both ways, and say so', async () => {
    expect(sortedBy()).toEqual(['Profit descending']);
    await click('Profit');
    expect(items()).toEqual(['Sprocket', 'Gadget', 'Widget']);
    expect(sortedBy()).toEqual(['Profit ascending']);
    await click('Item');
    expect(items()).toEqual(['Gadget', 'Sprocket', 'Widget']);
    await click('Item');
    expect(items()).toEqual(['Widget', 'Sprocket', 'Gadget']);
    await click('Stock there');
    expect(items()[0]).toBe('Sprocket');
  });
  test('phones, which have no column headings, get a list to sort by', async () => {
    await enter('Sort by', 'name-up');
    expect(items()).toEqual(['Gadget', 'Sprocket', 'Widget']);
    expect(sortedBy()).toEqual(['Item ascending']);
  });
});

describe('choosing how to sell', () => {
  const headings = () => all('.load thead th').map(text);
  const sorts = () => [...field('Sort by').options].map(text);
  const choices = (label: string) => [...field(label).options].map(text);
  const hasField = (label: string) => all('label').some((element) => text(element) === label);
  const buyFile = () => prices.index.hubs.dodixie!.buyFile!;

  test('both ways are offered, and listing is chosen at first', async () => {
    expect(choices("How I'll sell")).toEqual(['List and wait', 'Sell right away']);
    expect(field("How I'll sell").value).toBe('list');
    await enter("How I'll sell", 'now');
    expect(prices.requests).toEqual([]);
  });
  test('selling right away updates the plan, and back again', async () => {
    await plan();
    expect(total('Selling')).toBe('Listed for sale');
    expect(headings()).toContain('Competition');
    expect(sorts().some((sort) => sort.startsWith('Competition'))).toBe(true);
    expect(hasField('I can update orders')).toBe(true);

    await enter("How I'll sell", 'now');
    expect(total('Selling')).toBe('Sold to buy orders');
    expect(items()).toEqual(['Widget', 'Gadget', 'Dust collector']);
    // Widget: 30 at 160 and 30 at 150, less 7.5% tax and 6,000 to buy.
    expect(cells('Profit')).toEqual(['2.6k ISK', '330 ISK', '85 ISK']);
    expect(total('Expected profit')).toBe('3.02k ISK');
    expect(headings()).toHaveLength(7);
    expect(headings()).not.toContain('Competition');
    expect(cells('Competition')).toEqual([]);
    expect(sorts().filter((sort) => sort.startsWith('Competition'))).toEqual([]);
    expect(hasField('I can update orders')).toBe(false);

    await enter("How I'll sell", 'list');
    expect(total('Selling')).toBe('Listed for sale');
    expect(items()).toEqual(['Widget', 'Gadget', 'Sprocket']);
    expect(cells('Competition')).toHaveLength(3);
    expect(hasField('I can update orders')).toBe(true);
  });
  test('a sort by competition waits while there is none', async () => {
    const sortedBy = () => all('.load th[aria-sort]').map((th) => `${text(th)} ${th.getAttribute('aria-sort')}`);
    await plan();
    await click('Competition');
    await enter("How I'll sell", 'now');
    expect(sortedBy()).toEqual(['Profit descending']);
    expect(field('Sort by').value).toBe('profit-down');
    expect(items()[0]).toBe('Widget');
    await enter("How I'll sell", 'list');
    expect(sortedBy()).toEqual(['Competition descending']);
    expect(field('Sort by').value).toBe('competition-down');

    await enter("How I'll sell", 'now');
    await click('Profit');
    expect(sortedBy()).toEqual(['Profit ascending']);
    expect(items()[0]).toBe('Dust collector');
  });
  test('when buy orders cannot be loaded, the old results stay and say how they sell', async () => {
    await plan();
    await click('Widget');
    prices.missing.add(buyFile());
    await enter("How I'll sell", 'now');
    expect(text(page.querySelector('[role=alert]'))).toContain("Prices can't be loaded");
    expect(total('Selling')).toBe('Listed for sale');
    expect(total('Expected profit')).toBe('7.62k ISK');
    expect(headings()).toContain('Competition');
    expect(text(page.querySelector('.panel'))).toContain('Expected time to sell');
    // Other changes still use the prices that are loaded.
    await enter('Cargo space', '120');
    expect(total('Selling')).toBe('Listed for sale');

    prices.missing.clear();
    await click('Try again');
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(total('Selling')).toBe('Sold to buy orders');
  });
  test('the choice survives a reload', async () => {
    await enter("How I'll sell", 'now');
    await enter('Route', 'shortest');
    await open();
    expect([field("How I'll sell").value, field('Route').value]).toEqual(['now', 'shortest']);
  });
});

describe('choosing a route', () => {
  test('the shortest changes only the words, and downloads nothing', async () => {
    expect([...field('Route').options].map(text)).toEqual(['High-sec only', 'Shortest']);
    await plan();
    expect(total('Route')).toBe('15 jumps, all high-sec');
    const before = [cells('Quantity'), cells('Profit'), total('Expected profit')];
    prices.requests = [];
    await enter('Route', 'shortest');
    expect(total('Route')).toBe('12 jumps, through low-sec (lowest 0.3)');
    expect([cells('Quantity'), cells('Profit'), total('Expected profit')]).toEqual(before);
    expect(prices.requests).toEqual([]);
  });
  test('both choices can be the same route', async () => {
    const same = { jumps: 8, lowestSecurity: 0.5 };
    (prices.files.get('static.json') as StaticFile).routes['jita-dodixie'] = { highSec: same, shortest: same };
    await plan();
    expect(total('Route')).toBe('8 jumps, all high-sec');
    await enter('Route', 'shortest');
    expect(total('Route')).toBe('8 jumps, all high-sec');
  });
});

describe('opening an item', () => {
  beforeEach(async () => {
    await plan();
    prices.requests = [];
  });
  const amounts = () =>
    Object.fromEntries(
      all('.panel .breakdown div').map((row) => [
        text(row.querySelector('dt')),
        Number(text(row.querySelector('dd')).replace(/[^\d.-]/g, '')),
      ]),
    );
  test('the profit is worked out line by line, and adds up', async () => {
    await click('Widget');
    const { Sale, Purchase, 'Sales tax': tax, 'Broker fee': fee, Profit } = amounts();
    expect([Sale, Purchase, tax, fee, Profit]).toEqual([12_000, -6_000, -900, -360, 4_740]);
    expect(Sale! + Purchase! + tax! + fee!).toBeCloseTo(Profit!);
  });
  test('selling right away shows the buy orders used, and nothing about waiting', async () => {
    await click('Widget');
    expect(text(page.querySelector('.panel'))).toContain('Expected time to sell');
    expect(text(page.querySelector('.panel'))).not.toContain('Buy orders used');
    await enter("How I'll sell", 'now');
    const { Sale, Purchase, 'Sales tax': tax, 'Broker fee': fee, Profit } = amounts();
    expect([Sale, Purchase, tax, fee, Profit]).toEqual([9_300, -6_000, -697.5, 0, 2_602.5]);
    expect(Sale! + Purchase! + tax! + fee!).toBeCloseTo(Profit!);
    const rows = all('.panel .breakdown div').map((row) => [...row.children].map(text));
    expect(rows).toContainEqual(['Sale', '9,300.00 ISK', '60 at 155.00 on average']);
    expect(rows).toContainEqual(['Broker fee', '0.00 ISK', 'None when selling to buy orders']);
    const sold = all('.panel h3').find(
      (heading) => text(heading) === 'Buy orders used in Dodixie',
    )!.nextElementSibling!;
    expect([...sold.children].map(text)).toEqual(['30 at 160.00 ISK', '30 at 150.00 ISK']);
    expect(text(page.querySelector('.panel'))).not.toMatch(/time to sell|price change/);
  });
  test('stock at all five hubs is shown, with where to buy and sell in words', async () => {
    await click('Widget');
    const hubs = all('.panel .hubs li').map(text);
    expect(hubs).toHaveLength(5);
    expect(hubs[0]).toMatch(/^Jita.*0\.5 days.*Buy here/);
    expect(hubs[2]).toMatch(/^Dodixie.*0\.5 days.*Sell here/);
    expect(hubs[1]).toMatch(/^Amarr 0\.5 days$/);
  });
  test('the other three hubs load only when an item is first opened', async () => {
    expect(prices.requests).toEqual([]);
    await click('Widget');
    expect(prices.requests.filter((key) => key.startsWith('hubs/')).sort()).toEqual(
      ['amarr', 'hek', 'rens'].map((hub) => prices.index.hubs[hub as 'amarr']!.file),
    );
    prices.requests = [];
    await click('Gadget');
    expect(prices.requests).toEqual([]);
  });
  test('a hub whose prices cannot be loaded says so, and the rest still show', async () => {
    prices.down = true;
    await click('Widget');
    const hubs = all('.panel .hubs li').map(text);
    expect(hubs[1]).toContain("couldn't be loaded");
    expect(hubs[0]).toContain('0.5 days');
    expect(amounts()).toHaveProperty('Profit');
  });
  test('the button says whether the item is open', async () => {
    const button = () => all('.item-name').find((element) => text(element) === 'Widget')!;
    expect(button().getAttribute('aria-expanded')).toBe('false');
    await click('Widget');
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(page.querySelector(`#${button().getAttribute('aria-controls')}`)).toBeTruthy();
    await click('Widget');
    expect(all('.panel')).toEqual([]);
  });
});

test('hidden trades show a count for each reason in plain words', async () => {
  await plan();
  expect(text(page.querySelector('.hidden-trades'))).toContain('1 hidden');
  expect(all('.hidden-trades li').map(text)).toEqual(['1 rarely sells']);
});

test('with no realistic trades the page says so', async () => {
  await enter('Budget', '1');
  await plan();
  expect(text(page.querySelector('.results'))).toContain('No realistic trades fit these settings');
  expect(all('.load')).toEqual([]);
});

describe('when nothing fits', () => {
  test('the page says what to change, and still offers other and hidden trades', async () => {
    await enter('Budget', '1');
    await plan();
    expect(text(page.querySelector('.empty'))).toBe(
      'No realistic trades fit these settings. 3 trades cost more than your budget. The cheapest needs 100 ISK.',
    );
    await toggle('Other trades');
    expect(otherItems()).toEqual(['Widget', 'Gadget', 'Sprocket']);
    expect(otherCells('Why not loaded')).toEqual(Array(3).fill('One costs more than your budget'));
    await toggle('1 rarely sells');
    expect(text(page.querySelector('.hidden-trades'))).toContain('Dust collector');
  });
  test('trades that fit but pay only in larger amounts are not compared with a load', async () => {
    await enter('Cargo space', '2');
    await plan();
    expect(text(page.querySelector('.empty'))).toContain('2 trades need more units than you can bring.');
    await toggle('Other trades');
    const reasons = () => Object.fromEntries(otherItems().map((name, i) => [name, otherCells('Why not loaded')[i]]));
    expect(reasons()).toEqual({
      Widget: 'Needs more units than you can bring',
      Gadget: 'Bigger than your cargo space',
      Sprocket: 'Needs more units than you can bring',
    });
    // With room for a load, the one left out is compared with it again.
    await enter('Cargo space', '60,000');
    await enter('Shopping list length', '2');
    expect(reasons()).toEqual({ Sprocket: 'Other items earn more' });
  });
  test('the page still says how it is selling, as loaded', async () => {
    await enter('Budget', '1');
    await plan();
    expect(all('.totals dt').map(text)).toEqual(['Selling']);
    expect(total('Selling')).toBe('Listed for sale');
    prices.missing.add(prices.index.hubs.dodixie!.buyFile!);
    await enter("How I'll sell", 'now');
    expect(total('Selling')).toBe('Listed for sale');
    prices.missing.clear();
    await click('Try again');
    expect(total('Selling')).toBe('Sold to buy orders');
  });
});

const otherItems = () => all('.others .item-name').map(text);
const otherCells = (column: string) => all(`.others [data-label="${column}"]`).map(text);

describe('other trades', () => {
  /** Too many orders are updated for a visitor who rarely does. Later ones sell more, so they earn more. */
  const contested = (count: number) => {
    const fake = new FakePrices();
    for (let i = 1; i <= count; i++) {
      fake.add(100 + i, `Contested ${i}`, { updated24h: 10, soldPerDay: 100 + 3 * i });
    }
    return fake;
  };

  test('are closed at first, with their number, and show why each was left out', async () => {
    await open(contested(3));
    await plan();
    expect(text(page.querySelector('.others'))).toBe('Other trades (3)');
    await toggle('Other trades');
    expect(otherItems()).toEqual(['Contested 3', 'Contested 2', 'Contested 1']);
    expect(all('.others thead th').map(text).at(-1)).toBe('Why not loaded');
    expect(otherCells('Why not loaded')).toEqual(Array(3).fill('Too much competition if you rarely update orders'));
    expect(all('.load')[0]!.textContent).not.toContain('Why not loaded');
    expect(all('.others button').some((button) => text(button).startsWith('Show all'))).toBe(false);
    await toggle('Other trades');
    expect(text(page.querySelector('.others'))).toBe('Other trades (3)');
  });
  test('are not mentioned when there are none', async () => {
    await plan();
    expect(page.querySelector('.others')).toBeNull();
  });
  test('show 20 until all are asked for, whatever the order', async () => {
    await open(contested(180));
    await plan();
    await toggle('Other trades');
    expect(otherItems()).toHaveLength(20);
    expect(otherItems()[0]).toBe('Contested 180');
    const byProfit = all('.others thead button').find((button) => text(button) === 'Profit')!;
    byProfit.click();
    await settle();
    expect(otherItems()[0]).toBe('Contested 1');
    await click('Show all 180');
    expect(otherItems()).toHaveLength(180);
    expect(otherItems().at(-1)).toBe('Contested 180');
    expect(all('button').some((button) => text(button).startsWith('Show all'))).toBe(false);
    // The button is gone, so the focus moves on to the first row it added.
    expect(text(document.activeElement)).toBe('Contested 21');
  });
  test('a long load is never cut short', async () => {
    const fake = new FakePrices();
    for (let i = 1; i <= 27; i++) fake.add(100 + i, `Extra ${i}`);
    await open(fake);
    await enter('Shopping list length', '30');
    await plan();
    expect(items()).toHaveLength(30);
  });
  test('items open in both tables, and no ID is used twice', async () => {
    await open(contested(2));
    await plan();
    await toggle('Other trades');
    await click('Widget');
    await click('Contested 1');
    expect(all('.load .panel')).toHaveLength(2);
    expect(text(page.querySelector('.others .panel'))).toContain('How the profit is worked out');
    const ids = all('[id]').map(({ id }) => id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const button of all('[aria-expanded="true"]')) {
      expect(document.getElementById(button.getAttribute('aria-controls')!)).toBeTruthy();
    }
    for (const label of all('label') as HTMLLabelElement[]) expect(label.control).toBeTruthy();
    await enter('Cargo space', '5,000');
    expect(all('.load .panel')).toHaveLength(2);
  });
  test('stay open when a field changes', async () => {
    await open(contested(2));
    await plan();
    await toggle('Other trades');
    await toggle('1 rarely sells');
    await enter('Budget', '1B');
    expect(otherItems()).toEqual(['Contested 2', 'Contested 1']);
    expect(text(page.querySelector('.hidden-trades'))).toContain('sold on 2 of the last 14 days');
    // Even when a change leaves nothing to list for a while.
    await enter('I can update orders', 'often');
    expect(page.querySelector('.others')).toBeNull();
    await enter('I can update orders', 'rarely');
    expect(otherItems()).toEqual(['Contested 2', 'Contested 1']);
  });
});

test('names are shown as written, never as markup', async () => {
  const name = '<img src=x onerror=alert(1)>';
  const fake = new FakePrices();
  fake.add(101, name, { soldPerDay: 10_000 });
  fake.add(102, name, { updated24h: 10 });
  fake.add(103, name, { daysSold14: 1 });
  await open(fake);
  await plan();
  await toggle('Other trades');
  await toggle('2 rarely sells');
  expect(items()).toContain(name);
  expect(otherItems()).toEqual([name]);
  expect(text(page.querySelector('.hidden-trades'))).toContain(name);
  expect(text(page.querySelector('.warning'))).toContain(name);
  expect(all('img')).toEqual([]);
});

test('warnings come between the totals and the load', async () => {
  await plan();
  // Sprocket costs the most, at 39%.
  expect(all('.warning')).toEqual([]);
  await enter("How I'll sell", 'now');
  const parts = [...page.querySelectorAll('.totals, .warning, app-trip-table')];
  expect(parts.map((part) => part.className || 'load')).toEqual(['totals', 'notice warning', 'notice warning', 'load']);
  // 6,000 of 9,100 spent, and 1,440 of 3,017.50 earned.
  expect(all('.warning').map(text)).toEqual([
    "Widget is 66% of what you'll spend. If its price drops, much of your money is at risk.",
    "One buy order brings 48% of the profit. If it's filled before you arrive, you'll earn much less.",
  ]);
});

describe('cargo hold', () => {
  const boxes = () => all('.hold button');
  const box = (name: string) => boxes().find((button) => button.title.startsWith(name))!;
  const row = (name: string) => all('.item-name').find((button) => text(button) === name)!;
  const isOpen = (name: string) => row(name).getAttribute('aria-expanded') === 'true';
  const colourOf = (element: Element | null) => /\bhold-\w+/.exec(element?.className ?? '')?.[0];

  test('comes between the warnings and the load, with a named box for each item', async () => {
    await enter("How I'll sell", 'now');
    await plan();
    const parts = [...page.querySelectorAll('.warning, .hold, app-trip-table')];
    expect(parts.map((part) => part.className || 'load')).toEqual(['notice warning', 'notice warning', 'hold', 'load']);
    await enter("How I'll sell", 'list');
    expect(boxes().map((button) => button.getAttribute('aria-label'))).toEqual([
      'Gadget, 300 m³',
      'Widget, 120 m³',
      'Sprocket, 60 m³',
    ]);
    expect(text(page.querySelector('.hold .free'))).toBe('59,520 m³ free');
  });
  test('choosing a box opens its item, scrolls to it and moves the focus', async () => {
    await plan();
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    box('Gadget').click();
    await settle();
    expect(isOpen('Gadget')).toBe(true);
    expect(all('.panel')).toHaveLength(1);
    expect(document.activeElement).toBe(row('Gadget'));
    expect(scroll.mock.instances).toEqual([row('Gadget')]);
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  });
  test('choosing it again keeps it open', async () => {
    await plan();
    await click('Widget');
    await click('Profit');
    box('Widget').click();
    await settle();
    expect(isOpen('Widget')).toBe(true);
    expect(document.activeElement).toBe(row('Widget'));
    box('Widget').click();
    await settle();
    expect(isOpen('Widget')).toBe(true);
  });
  test('the page jumps instead of gliding for visitors who prefer less movement', async () => {
    await plan();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }) as MediaQueryList,
    );
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    box('Gadget').click();
    await settle();
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
  });
  test('each row of the load has the colour of its box, hidden from screen readers', async () => {
    const fake = new FakePrices();
    for (let i = 1; i <= 27; i++) fake.add(100 + i, `Extra ${i}`);
    fake.add(200, 'Contested', { updated24h: 10 });
    await open(fake);
    await enter('Shopping list length', '30');
    await plan();
    await toggle('Other trades');
    const squares = all('.item-name .square');
    expect(squares).toHaveLength(30);
    expect(squares.every((square) => square.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(boxes()).toHaveLength(19);
    for (const button of boxes()) {
      const name = button.title.split(',')[0]!;
      expect(colourOf(button)).toMatch(/^hold-\d+$/);
      expect(colourOf(row(name).querySelector('.square'))).toBe(colourOf(button));
    }
    const shared = squares.filter((square) => colourOf(square) === 'hold-small');
    expect(shared).toHaveLength(11);
    expect(colourOf(page.querySelector('.hold p'))).toBe('hold-small');
  });
  test('an empty load has no hold', async () => {
    await enter('Budget', '1');
    await plan();
    expect(text(page.querySelector('.empty'))).not.toBe('');
    expect(page.querySelector('.hold')).toBeNull();
  });
});

describe('age of the prices', () => {
  const header = () => text(page.querySelector('header .age'));
  test('the header shows the older of the two hubs', async () => {
    await open(new FakePrices({ dodixie: '2026-12-24T09:50:00.000Z' }));
    expect(header()).toBe('');
    await plan();
    expect(header()).toBe('Prices 13 min old');
  });
  test.each([
    ['2026-12-24T10:20:00Z', ''],
    ['2026-12-24T10:21:00Z', 'These prices are over 20 minutes old'],
    ['2026-12-24T12:00:00Z', 'These prices are over 20 minutes old'],
    ['2026-12-24T12:01:00Z', "These prices are over 2 hours old. Don't rely on these results"],
  ])('at %s the warning is "%s"', async (time, warning) => {
    vi.setSystemTime(new Date(time));
    await plan();
    expect(text(page.querySelector('.stale'))).toContain(warning);
    expect(!!page.querySelector('.stale')).toBe(warning !== '');
    expect(items()).toHaveLength(3);
  });
});

describe('when prices cannot be loaded', () => {
  test('a message and a retry button are shown', async () => {
    prices.down = true;
    await plan();
    expect(text(page.querySelector('[role=alert]'))).toContain("Prices can't be loaded");
    prices.down = false;
    await click('Try again');
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(items()).toHaveLength(3);
  });
  test('the previous results stay, still named for their own route', async () => {
    await plan();
    prices.down = true;
    await enter('To', 'hek');
    expect(page.querySelector('[role=alert]')).toBeTruthy();
    expect(items()).toHaveLength(3);
    expect(text(page.querySelector('.results h2'))).toContain('Jita to Dodixie');
  });
  test('a newer site version asks for a reload', async () => {
    prices.files.set('static.json', { formatVersion: 2 });
    await plan();
    expect(text(page.querySelector('[role=alert]'))).toContain('Reload the page');
  });
});

test('a slow answer for an old route never replaces the newer one', async () => {
  await plan();
  const inner = prices.fetch;
  let release = () => {};
  const slowHek = prices.index.hubs.hek!.file;
  const service = TestBed.inject(PRICE_FETCH);
  expect(service).toBe(inner);
  const original = prices.files.get(slowHek);
  const gate = new Promise<void>((resolve) => (release = resolve));
  vi.spyOn(Response.prototype, 'json').mockImplementation(async function (this: Response) {
    const value: unknown = JSON.parse(await this.text());
    if (JSON.stringify(value) === JSON.stringify(original)) await gate;
    return value;
  });
  await enter('To', 'hek');
  await enter('To', 'rens');
  release();
  await settle();
  expect(text(page.querySelector('.results h2'))).toContain('Jita to Rens');
  vi.restoreAllMocks();
});

test('the About page names the sources and says the site is unofficial', async () => {
  await TestBed.inject(Router).navigateByUrl('/about');
  await settle();
  const about = text(page);
  expect(about).toContain('unofficial');
  expect(about).toContain('EVE Ref');
  expect(about).toContain('ESI');
  expect(about).toContain('trademark');
  expect(about).toContain('sell right away');
  expect(about).toContain('in the address of each plan');
});

test('a screen reader hears one item as one item', async () => {
  await enter('Shopping list length', '1');
  await plan();
  expect(items()).toHaveLength(1);
  expect(text(page.querySelector('[role="status"]'))).toContain(': 1 item, ');
});

describe('links to a trip', () => {
  const LINK = '/haul/jita/hek?cargo=5000&budget=1000000000&sell=now&updates=daily&items=5&return=7&route=short';
  const PLAIN =
    '/haul/jita/dodixie?cargo=60000&budget=2000000000&sell=list&updates=rarely&items=10&return=10&route=safe';
  const address = () => TestBed.inject(Location).path();
  const heading = () => text(page.querySelector('.results h2'));
  const form = () =>
    ['From', 'To', 'Cargo space', 'Budget', "How I'll sell", 'Shopping list length', 'Minimum profit', 'Route'].map(
      (label) => field(label).value,
    );
  const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Settings | null;
  const message = () => text(page.querySelector('.link-problem'));
  const downloads = (file: string) => prices.requests.filter((key) => key === file).length;
  async function follow(label: string) {
    const link = all('a').find((element) => text(element) === label);
    if (!link) throw new Error(`No link called ${label}`);
    link.click();
    await settle();
  }
  async function goBack() {
    TestBed.inject(Location).back();
    await settle();
  }

  test('opening one fills in the form and plans the trip once, without a click', async () => {
    await open(new FakePrices(), LINK);
    expect(form()).toEqual(['jita', 'hek', '5,000', '1B', 'now', '5', '7', 'shortest']);
    expect(heading()).toBe('Jita to Hek');
    expect(total('Selling')).toBe('Sold to buy orders');
    expect(total('Route')).toContain('12 jumps');
    expect(downloads('index.json')).toBe(1);
    expect(message()).toBe('');
  });
  test('values it leaves out come from the visitor', async () => {
    await enter('Budget', '500M');
    await enter('Accounting', '5');
    await open(new FakePrices(), '/haul/jita/hek?cargo=120');
    expect([field('To').value, field('Cargo space').value, field('Budget').value]).toEqual(['hek', '120', '500M']);
    expect(field('Accounting').value).toBe('5');
    expect(total('Space used')).toContain('of 120 m³');
  });
  test('a bad value is named but never repeated, and the default is used instead', async () => {
    await enter('Budget', '500M');
    await open(new FakePrices(), `/haul/jita/hek?budget=${encodeURIComponent('<img src=x>')}`);
    expect(message()).toBe("This link had a budget that can't be used, so the usual one is shown.");
    expect(field('Budget').value).toBe('2B');
    expect(items()).toHaveLength(3);
    expect(page.innerHTML).not.toContain('src=x');
    expect(address()).toContain('budget=2000000000');
    // Once the visitor changes something, the usual one may no longer be what is shown.
    await enter('Budget', '1B');
    expect(message()).toBe('');
  });
  test('several bad values are named together', async () => {
    await open(new FakePrices(), '/haul/jita/hek?budget=lots&cargo=0&return=10%');
    expect(message()).toBe(
      "This link had a cargo space, a budget and a minimum profit that can't be used, so the usual ones are shown.",
    );
    expect(heading()).toBe('Jita to Hek');
  });
  test('the page says that a linked plan uses current prices, until something is changed', async () => {
    const NOTE = 'This plan uses current prices and your own skills, so it may differ from the one you were sent.';
    const note = () => text(page.querySelector('.link-note'));
    await plan();
    expect(note()).toBe('');

    const fake = new FakePrices();
    fake.down = true;
    await open(fake, `${LINK}&budget=`.replace('budget=1000000000&', ''));
    expect(message()).not.toBe('');
    expect(note()).toBe(''); // there is no plan yet
    prices.down = false;
    await click('Try again');
    expect(note()).toBe(NOTE);
    expect(page.querySelector('.link-note')!.closest('[role=alert]')).toBeNull();
    expect(page.querySelector('.link-problem')!.nextElementSibling).toBe(page.querySelector('.link-note'));

    await enter('Accounting', '5');
    expect([note(), message()]).toEqual(['', '']);
  });
  test('the first value counts when a name is repeated', async () => {
    await open(new FakePrices(), '/haul/jita/hek?budget=1000&budget=500&sell=now&sell=now&cargo=zero&cargo=120');
    expect([field('Budget').value, field("How I'll sell").value]).toEqual(['1k', 'now']);
    expect(message()).toBe("This link had a cargo space that can't be used, so the usual one is shown.");
    expect(address()).toContain('cargo=60000&budget=1000&sell=now&');
  });
  test('looking at one leaves the saved settings alone', async () => {
    await enter('Budget', '500M');
    const before = saved();
    await open(new FakePrices(), LINK);
    expect(saved()).toEqual(before);
    await follow('Trip planner');
    expect(form()).toEqual(['jita', 'dodixie', '60,000', '500M', 'list', '10', '10', 'highSec']);
    expect(heading()).toBe('');
    expect(address()).toBe('');
    await visit(LINK);
    await follow('About');
    await visit('/');
    expect(field('Budget').value).toBe('500M');
    expect(saved()).toEqual(before);
  });
  test('changing the cargo space there saves the cargo space only', async () => {
    await enter('Budget', '500M');
    const before = saved();
    await open(new FakePrices(), LINK);
    await enter('Cargo space', '120');
    expect(saved()).toEqual({ ...before, cargoM3: 120 });
    expect(field('Budget').value).toBe('1B');
  });
  test('the address follows the plan, and adds no steps to the Back button', async () => {
    const steps = vi.spyOn(TestBed.inject(Location), 'go');
    await enter('Cargo space', '120');
    expect(address()).toBe('');
    await enter('Cargo space', '60,000');
    await plan();
    expect(address()).toBe(PLAIN);
    expect(document.title).toBe('Jita to Dodixie trip planner – EVE Hauler');
    await enter('Cargo space', '120.5');
    await enter('Route', 'shortest');
    await enter('To', 'hek');
    expect(address()).toBe(
      '/haul/jita/hek?cargo=120.5&budget=2000000000&sell=list&updates=rarely&items=10&return=10&route=short',
    );
    expect(document.title).toBe('Jita to Hek trip planner – EVE Hauler');
    expect(steps).not.toHaveBeenCalled();
  });
  test('the address ignores half-typed and failed changes', async () => {
    await open(new FakePrices(), PLAIN);
    await enter('Budget', 'lots');
    await enter('To', 'jita');
    expect(address()).toBe(PLAIN);
    prices.down = true;
    await enter('To', 'hek');
    await enter("How I'll sell", 'now');
    expect(heading()).toBe('Jita to Dodixie');
    expect(address()).toBe(PLAIN);
    prices.down = false;
    await click('Try again');
    expect(address()).toBe(PLAIN.replace('dodixie', 'hek').replace('list', 'now'));
  });
  test('the address keeps only what a link may hold', async () => {
    await enter('Accounting', '5');
    await open(new FakePrices(), '/haul/jita/dodixie?skills=5&utm_source=x#there');
    expect(TestBed.inject(Location).path(true)).toBe(PLAIN);
  });
  test('when prices cannot be loaded, trying again plans the linked trip', async () => {
    const fake = new FakePrices();
    fake.down = true;
    await open(fake, LINK);
    expect(text(page.querySelector('[role=alert]'))).toContain("Prices can't be loaded");
    expect(address()).toBe(LINK);
    prices.down = false;
    await click('Try again');
    expect(heading()).toBe('Jita to Hek');
  });
  test('changing hubs there keeps the page, the focus and the open lists, and downloads one hub', async () => {
    await open(new FakePrices(), PLAIN);
    const shown = page.querySelector('app-trip-page');
    await toggle('Selling and route options');
    await toggle('1 rarely sells');
    field('To').focus();
    prices.requests = [];
    await enter('To', 'hek');
    expect(heading()).toBe('Jita to Hek');
    expect(page.querySelector('app-trip-page')).toBe(shown);
    expect(document.activeElement).toBe(field('To'));
    expect(page.querySelector('details')!.open).toBe(true);
    expect(text(page.querySelector('.hidden-trades'))).toContain('Dust collector');
    expect(prices.requests).toEqual(['index.json', prices.index.hubs.hek!.file]);
  });
  test('"Trip planner" starts again after a plan, and Back returns to it', async () => {
    await enter('Cargo space', '120');
    await plan();
    const planned = address();
    await follow('Trip planner');
    expect(address()).toBe('');
    expect(heading()).toBe('');
    expect(document.title).toBe('Trip planner – EVE Hauler');
    expect(field('Cargo space').value).toBe('120');
    await goBack();
    expect(address()).toBe(planned);
    expect(heading()).toBe('Jita to Dodixie');
  });
  test('going back from About shows the plan that was there', async () => {
    await open(new FakePrices(), LINK);
    await enter('Cargo space', '120');
    await enter('To', 'rens');
    const [planned, before] = [address(), form()];
    await follow('About');
    await goBack();
    expect(address()).toBe(planned);
    expect(form()).toEqual(before);
    expect(heading()).toBe('Jita to Rens');
  });
  test('a second link to the same hubs replaces the first, even the same one after a change', async () => {
    await open(new FakePrices(), PLAIN);
    await enter('Budget', 'lots');
    await visit(PLAIN.replace('60000', '120'));
    expect([field('Cargo space').value, field('Budget').value]).toEqual(['120', '2B']);
    expect(total('Space used')).toContain('of 120 m³');
    await enter('Cargo space', '5,000');
    await visit(PLAIN.replace('60000', '120'));
    expect(total('Space used')).toContain('of 120 m³');
    expect(address()).toContain('cargo=120&');
  });
  test('a slow answer for a page that was left changes nothing', async () => {
    const fake = new FakePrices({ hek: '2026-12-24T09:00:00.000Z' });
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { fetch } = fake;
    const slow = fake.index.hubs.hek!.file;
    Object.assign(fake, { fetch: async (key: string) => (key === slow && (await gate), fetch(key)) });
    await open(fake, '/haul/jita/hek');
    await visit(PLAIN);
    release();
    await settle();
    expect(address()).toBe(PLAIN);
    expect(text(page.querySelector('header .age'))).toBe('Prices 3 min old');
  });
  test('the same hub twice stays on screen while something else is changed', async () => {
    await enter('To', 'jita');
    await enter('Cargo space', '120');
    expect(field('To').value).toBe('jita');
    expect(errorFor('To')).toContain('Choose two different hubs');
  });
  test.each([
    '/haul/jita/jita',
    '/haul/jita/perimeter',
    '/haul/jita/hek;to=perimeter',
    '/haul/jita',
    '/haul/jita/hek/rens',
  ])('%s is not a page', async (wrong) => {
    await open(new FakePrices(), wrong);
    expect(text(page.querySelector('h1'))).toBe('Page not found');
    expect(document.title).toBe('Page not found – EVE Hauler');
    expect(page.querySelector('header [aria-current]')).toBeNull();
    expect(prices.requests).toEqual([]);
  });
  test('the title names the hubs, and "Trip planner" is the current page', async () => {
    const current = () => all('header [aria-current="page"]').map(text);
    expect(current()).toEqual(['Trip planner']);
    const fake = new FakePrices();
    fake.down = true;
    await open(fake, '/haul/jita/hek');
    expect(document.title).toBe('Jita to Hek trip planner – EVE Hauler');
    expect(current()).toEqual(['Trip planner']);
    await follow('About');
    expect(current()).toEqual(['About']);
  });
});
