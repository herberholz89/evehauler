import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { HubFile, HubId, StaticFile } from '@evehauler/trading';
import { FakePrices } from '../../testing/market';
import { App } from '../app';
import { provideSiteRouter } from '../app.routes';
import { PRICE_FETCH } from '../prices/price.service';
import { STORAGE_KEY } from '../settings/settings.service';
import type { Settings } from '../settings/settings.service';
import { Clock } from '../shell/clock';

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
  const headings = () => all('.load thead button').map(text);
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
  test('changing back before the buy orders arrive keeps the trip as listed', async () => {
    await plan();
    const release = prices.holdNext(buyFile());
    const isBusy = () => page.querySelector('.results')!.getAttribute('aria-busy');
    await enter("How I'll sell", 'now');
    expect(isBusy()).toBe('true');
    await enter("How I'll sell", 'list');
    expect([isBusy(), total('Selling')]).toEqual(['false', 'Listed for sale']);
    release();
    await settle();
    expect([isBusy(), total('Selling')]).toEqual(['false', 'Listed for sale']);
    expect(items()).toEqual(['Widget', 'Gadget', 'Sprocket']);
    expect(TestBed.inject(Location).path()).toContain('sell=list');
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
    expect(all('.panel .breakdown .note').map(text)).toEqual([
      '60 at 200.00',
      '60 at 100.00 on average',
      '7.5% of the sale',
      '3% of the sale',
      '79% return on cost',
    ]);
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
  describe('when newer prices replace the ones shown', () => {
    const hubs = () => all('.panel .hubs li').map(text);
    /** Publishes prices for a hub where Widget has this many days of stock. */
    function publish(hub: HubId, days: number, dataTime = '2026-12-24T10:05:00.000Z') {
      prices.publish(hub, dataTime);
      (prices.files.get(prices.index.hubs[hub]!.file) as HubFile).items['1']!.fairStock = days * 100;
    }

    test.each(['jita', 'dodixie'] as const)(
      'at %s, the other three hubs follow without a flash, and the focus stays',
      async (changed) => {
        await click('Widget');
        const panel = page.querySelector('.panel');
        for (const hub of [changed, 'amarr', 'rens'] as const) publish(hub, 4);
        const release = prices.holdNext(prices.index.hubs.amarr!.file);
        const button = all('button').find((element) => text(element) === 'Plan trip')!;
        button.focus();
        await plan();
        expect([hubs()[1], hubs()[3], hubs()[4]]).toEqual(['Amarr 0.5 days', 'Rens 4.0 days', 'Hek 0.5 days']);
        release();
        await settle();
        expect(hubs()[1]).toBe('Amarr 4.0 days');
        expect(page.querySelector('.panel')).toBe(panel);
        expect(document.activeElement).toBe(button);
      },
    );
    test('a hub that could not be loaded is tried again', async () => {
      prices.missing.add(prices.index.hubs.amarr!.file);
      await click('Widget');
      expect(hubs()[1]).toContain("couldn't be loaded");
      prices.missing.clear();
      publish('jita', 4);
      await plan();
      expect(hubs()[1]).toBe('Amarr 0.5 days');
    });
    test('a hub that cannot be loaded this time says so, rather than showing older prices', async () => {
      await click('Widget');
      publish('jita', 4);
      publish('amarr', 4);
      prices.missing.add(prices.index.hubs.amarr!.file);
      await plan();
      expect(hubs()[1]).toContain("couldn't be loaded");
      expect(hubs()[3]).toBe('Rens 0.5 days');
    });
    test('a late answer with the older ones is ignored', async () => {
      const release = prices.holdNext(prices.index.hubs.amarr!.file);
      await click('Widget');
      expect(hubs()[1]).toBe('Amarr Loading…');
      publish('jita', 4);
      publish('amarr', 4);
      await plan();
      expect(hubs()[1]).toBe('Amarr 4.0 days');
      release();
      await settle();
      expect(hubs()[1]).toBe('Amarr 4.0 days');
    });
    test('changing a field asks for nothing', async () => {
      await click('Widget');
      prices.requests = [];
      await enter('Cargo space', '120');
      expect(prices.requests).toEqual([]);
    });
  });
  test('open items close when the route changes', async () => {
    await click('Widget');
    await click('Gadget');
    prices.requests = [];
    await enter('To', 'hek');
    expect(all('.load [aria-expanded="true"], .panel')).toEqual([]);
    expect(prices.requests).toEqual(['index.json']); // the open item had downloaded Hek
    await enter('To', 'dodixie');
    expect(all('.load [aria-expanded="true"], .panel')).toEqual([]);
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
    expect(reasons()).toEqual({ Sprocket: 'Other items are a better fit' });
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
  await enter('Cargo space', '2,000'); // small enough for the box to show its name
  await plan();
  await toggle('Other trades');
  await toggle('2 rarely sells');
  expect(items()).toContain(name);
  expect(otherItems()).toEqual([name]);
  expect(text(page.querySelector('.hidden-trades'))).toContain(name);
  expect(text(page.querySelector('.warning > p'))).toContain(name);
  expect(all('.hold .box-name').map(text)).toContain(name);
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
  expect(all('.warning > p').map(text)).toEqual([
    "Widget is 66% of what you'll spend. If its price drops, much of your money is at risk.",
    "One buy order brings 48% of the profit. If it's filled before you arrive, you'll earn much less.",
  ]);
});

test('an item with a lot of stock listed is loaded, with a warning and the days of sales', async () => {
  prices.add(5, 'Crowded', { nearStock: 1_200 });
  await plan();
  expect(items()).toContain('Crowded');
  expect(all('.warning > p').map(text)).toEqual([
    "Crowded already has 12 days of sales listed near the cheapest price. If you're undercut, it could sell slowly.",
  ]);
  await click('Crowded');
  const panel = text(page.querySelector('.panel'));
  expect(panel).toContain('Listed near the cheapest price12 days of sales');
  // 50 listed at our price and our 60, at 100 a day.
  expect(panel).toContain('Expected time to sell1.1 days if you stay the cheapest');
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

describe('closing warnings', () => {
  const warnings = () => all('.warning > p').map(text);
  async function close(place = 0) {
    const button = all('.warning .close')[place] as HTMLElement;
    button.focus();
    button.click();
    await settle();
  }

  test('closes one at a time, leaves the plan alone and moves the focus', async () => {
    await plan();
    await enter("How I'll sell", 'now');
    const before = items();
    expect(warnings()).toHaveLength(2);
    await close();
    expect(warnings()).toEqual([expect.stringContaining('One buy order')]);
    expect(document.activeElement).toBe(page.querySelector('.results h2'));
    await close();
    expect(warnings()).toEqual([]);
    expect(items()).toEqual(before);
  });
  test('stays closed while it says nothing new, and comes back for another item', async () => {
    prices.add(5, 'Crowded', { nearStock: 1_200 });
    prices.add(6, 'Packed', { nearStock: 3_000 });
    await plan();
    await close();
    await enter('Cargo space', '50,000');
    expect(items()).toContain('Packed');
    expect(warnings()).toEqual([]);
    // One of the two is left.
    all('.leave-out button')
      .find((button) => button.getAttribute('aria-label') === 'Leave out Packed')!
      .click();
    await settle();
    expect(items()).toContain('Crowded');
    expect(warnings()).toEqual([]);
  });
  test('an item that joins a closed warning brings it back', async () => {
    prices.add(5, 'Crowded', { nearStock: 1_200 });
    prices.add(6, 'Packed', { nearStock: 3_000 });
    await plan();
    const label = (name: string) =>
      all('.load .leave-out button').find((button) => button.getAttribute('aria-label') === `Leave out ${name}`)!;
    label('Packed').click();
    await settle();
    expect(warnings()).toEqual([expect.stringContaining('Crowded already')]);
    await close();
    expect(warnings()).toEqual([]);
    await click('Put back');
    expect(warnings()).toEqual([expect.stringContaining('2 items already')]);
  });
  test('belongs to the route, is never saved, and is back after a reload', async () => {
    prices.add(5, 'Crowded', { nearStock: 1_200 });
    await plan();
    await close();
    await enter('To', 'hek');
    expect(warnings()).toHaveLength(1);
    await enter('To', 'dodixie');
    expect(warnings()).toEqual([]);
    expect(JSON.stringify(localStorage)).not.toContain('stock-listed');
    const fake = new FakePrices();
    fake.add(5, 'Crowded', { nearStock: 1_200 });
    await open(fake);
    await plan();
    expect(warnings()).toHaveLength(1);
  });
});

describe('leaving items out', () => {
  const leftOut = () => all('.left-out li strong').map(text);
  const bar = () => text(page.querySelector('.left-out-message p'));
  const named = (label: string) => all('button').filter((button) => button.getAttribute('aria-label') === label);
  async function press(label: string, place = 0) {
    const button = named(label)[place];
    if (!button) throw new Error(`No button for ${label}`);
    button.focus();
    button.click();
    await settle();
  }
  const status = () => text(page.querySelector('[role=status]'));

  test('plans again without the item, downloads nothing and says what changed', async () => {
    await plan();
    const downloads = prices.requests.length;
    expect(leftOut()).toEqual([]);
    await press('Leave out Widget');
    expect(items()).toEqual(['Gadget', 'Sprocket']);
    expect(total('Expected profit')).toBe('2.88k ISK');
    expect(bar()).toBe('Left out Widget. Expected profit went from 7.62k ISK to 2.88k ISK.');
    expect(status()).toBe(bar());
    expect(leftOut()).toEqual(['Widget']);
    expect(prices.requests).toHaveLength(downloads);
  });
  test('the space and budget go to another trade', async () => {
    await plan();
    await enter('Shopping list length', '1');
    expect(items()).toEqual(['Widget']);
    await press('Leave out Widget');
    expect(items()).toEqual(['Gadget']);
    await toggle('Other trades');
    expect(all('.others .item-name').map(text)).toEqual(['Sprocket']);
    expect(named('Leave out Sprocket')).toEqual([]);
  });
  test('can be undone from the message, one at a time, or all at once', async () => {
    await plan();
    await press('Leave out Widget');
    await click('Undo');
    expect(items()).toEqual(['Widget', 'Gadget', 'Sprocket']);
    expect(bar()).toBe('Put back Widget. Expected profit went from 2.88k ISK to 7.62k ISK.');
    expect(all('.left-out')).toEqual([]);

    await press('Leave out Widget');
    await press('Leave out Gadget');
    expect(leftOut()).toEqual(['Widget', 'Gadget']);
    await press('Put back Widget');
    expect(leftOut()).toEqual(['Gadget']);
    expect(items()).toEqual(['Widget', 'Sprocket']);
    await press('Leave out Sprocket');
    await click('Put all back');
    expect(items()).toEqual(['Widget', 'Gadget', 'Sprocket']);
    expect(bar()).toBe('Put back 2 items. Expected profit went from 4.74k ISK to 7.62k ISK.');
  });
  test('the message goes when it is closed or the plan changes, and the items stay out', async () => {
    await plan();
    await press('Leave out Widget');
    all('.left-out-message button').at(-1)!.click();
    await settle();
    expect(bar()).toBe('');
    expect(leftOut()).toEqual(['Widget']);
    await press('Leave out Gadget');
    await enter('Cargo space', '5000');
    expect(bar()).toBe('');
    expect(items()).toEqual(['Sprocket']);
  });
  test('the focus goes to the next item, and to the heading when its place is gone', async () => {
    await plan();
    const inTable = (name: string) => named(`Leave out ${name}`).findIndex((button) => button.closest('.load'));
    await press('Leave out Widget');
    expect(document.activeElement).toBe(named('Leave out Gadget')[inTable('Gadget')]);
    await press('Leave out Sprocket', inTable('Sprocket'));
    expect(document.activeElement).toBe(named('Leave out Gadget')[inTable('Gadget')]);
    await press('Put back Widget');
    expect(document.activeElement).toBe(named('Put back Sprocket')[0]);
    await press('Put back Sprocket');
    expect(document.activeElement).toBe(page.querySelector('.results h2'));
  });
  test('with everything left out, the page says so', async () => {
    await plan();
    for (const name of ['Widget', 'Gadget', 'Sprocket']) await press(`Leave out ${name}`);
    expect(text(page.querySelector('.empty'))).toBe(
      'No realistic trades fit these settings. 3 items are left out. Put some back, or change your settings.',
    );
    expect(leftOut()).toHaveLength(3);
    await click('Put all back');
    expect(items()).toHaveLength(3);
  });
  test('a warning about one item offers to leave it out', async () => {
    prices.add(5, 'Crowded', { nearStock: 1_200 });
    await plan();
    await press('Leave out Crowded');
    expect(items()).not.toContain('Crowded');
    expect(all('.warning')).toEqual([]);
    expect(document.activeElement).toBe(page.querySelector('.results h2'));
  });
  test('a warning about several lists each one', async () => {
    prices.add(5, 'Crowded', { nearStock: 1_200 });
    prices.add(6, 'Packed', { nearStock: 3_000 });
    prices.add(7, 'Stuffed', { nearStock: 2_000 });
    await plan();
    expect(all('.warning li').map((item) => text(item.querySelector('span')))).toEqual([
      'Packed, 30 days of sales',
      'Stuffed, 20 days of sales',
      'Crowded, 12 days of sales',
    ]);
    await press('Leave out Packed');
    expect(document.activeElement).toBe(all('.warning li button')[0]);
    await press('Leave out Stuffed');
    expect(leftOut()).toEqual(['Packed', 'Stuffed']);
    expect(text(page.querySelector('.warning > p'))).toContain('Crowded already has 12 days');
  });
  test('belongs to the route, and lasts through new prices and a visit to another page', async () => {
    await plan();
    await press('Leave out Widget');
    await enter('To', 'hek');
    expect(items()).toContain('Widget');
    expect(all('.left-out')).toEqual([]);
    await enter('To', 'dodixie');
    expect(items()).toEqual(['Gadget', 'Sprocket']);
    await enter("How I'll sell", 'now');
    expect(items()).not.toContain('Widget');
    await enter("How I'll sell", 'list');
    await visit('/about');
    await visit('/haul/jita/dodixie');
    expect(leftOut()).toEqual(['Widget']);
  });
  test('is gone after a reload, and is never saved', async () => {
    await plan();
    await press('Leave out Widget');
    await enter('Cargo space', '5000');
    expect(JSON.stringify(localStorage)).not.toMatch(/left|without/i);
    await open();
    await plan();
    expect(items()).toContain('Widget');
  });
  test('the copied link has the items, the address does not, and opening the link leaves them out', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value: string) => void copied.push(value) },
      configurable: true,
    });
    await plan();
    await press('Leave out Widget');
    await click('Copy link');
    Reflect.deleteProperty(navigator, 'clipboard');
    expect(copied[0]).toMatch(/&without=1$/);
    expect(TestBed.inject(Location).path()).not.toContain('without');

    await open(new FakePrices(), copied[0]!.replace(location.origin, ''));
    expect(items()).toEqual(['Gadget', 'Sprocket']);
    expect(leftOut()).toEqual(['Widget']);
    expect(TestBed.inject(Location).path()).not.toContain('without');
  });
  test('a link with a bad list says so until something changes, and unknown items are skipped', async () => {
    await open(new FakePrices(), '/haul/jita/dodixie?without=abc');
    const problem = () => text(page.querySelector('.link-problem'));
    expect(problem()).toBe("This link's list of items to leave out can't be used, so nothing was left out.");
    await press('Leave out Widget');
    expect(problem()).toBe('');
    await open(new FakePrices(), '/haul/jita/dodixie?without=1-999999');
    expect(leftOut()).toEqual(['Widget']);
  });
});

describe('taking the plan away', () => {
  const LINK =
    '/haul/jita/dodixie?cargo=60000&budget=2000000000&sell=list&updates=rarely&items=10&return=10&route=safe';
  const actions = () => page.querySelector<HTMLElement>('app-trip-actions')!;
  const status = () => actions().querySelector('[aria-live]')!;
  const box = () => page.querySelector<HTMLTextAreaElement>('textarea');
  const button = (name: string) => all('app-trip-actions button').find((element) => text(element) === name)!;
  let copied: string[];
  let refuses: boolean;
  /** What a slow clipboard waits for. */
  let wait: Promise<void>;

  beforeEach(() => {
    copied = [];
    refuses = false;
    wait = Promise.resolve();
    const writeText = async (value: string) => {
      await wait;
      if (refuses) throw new DOMException('no', 'NotAllowedError');
      copied.push(value);
    };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => void Reflect.deleteProperty(navigator, 'clipboard'));

  test('comes between the load and the other trades, and not with an empty load', async () => {
    const fake = new FakePrices();
    fake.add(101, 'Contested', { updated24h: 10 });
    await open(fake);
    expect(actions()).toBeNull();
    await plan();
    const parts = all('app-trip-table, app-trip-actions, .others, app-hidden-trades');
    expect(parts.map((part) => part.localName)).toEqual([
      'app-trip-table',
      'app-trip-actions',
      'details',
      'app-hidden-trades',
    ]);
    await enter('Budget', '1');
    expect(page.querySelector('.others')).not.toBeNull();
    expect(actions()).toBeNull();
  });
  test('the shopping list is copied in the usual order, whatever the table is sorted by', async () => {
    await plan();
    await click('Item');
    expect(items()[0]).toBe('Gadget');
    button('Copy shopping list').focus();
    await click('Copy shopping list');
    expect(copied).toEqual(['Widget\t60\nGadget\t60\nSprocket\t60']);
    expect(text(status())).toBe('Shopping list copied');
    expect(document.activeElement).toBe(button('Copy shopping list'));
    expect(box()).toBeNull();
  });
  test('the link starts with the address of the site, and has nothing personal', async () => {
    await enter('Accounting', '5');
    await enter('Faction standing', '7');
    await plan();
    await click('Copy link');
    expect(copied).toEqual([location.origin + LINK]);
    expect(text(status())).toBe('Link copied');
  });
  test('each copy changes the text of the same status, so that it is read out again', async () => {
    await plan();
    const element = status();
    expect(element.textContent).toBe('');
    const said = [];
    for (let i = 0; i < 3; i++) {
      await click('Copy link');
      said.push(element.textContent);
      expect(text(element)).toBe('Link copied');
    }
    expect(said[1]).not.toBe(said[0]);
    expect(said[2]).not.toBe(said[1]);
    expect(status()).toBe(element);
  });
  test('the status does not outlive the plan that was copied', async () => {
    await plan();
    await click('Copy link');
    await enter('Cargo space', '120');
    expect(text(status())).toBe('');
  });
  test('a plan whose prices did not load changes nothing that is copied', async () => {
    await plan();
    prices.down = true;
    await enter('To', 'hek');
    await enter("How I'll sell", 'now');
    await click('Copy link');
    await click('Copy shopping list');
    expect(copied).toEqual([location.origin + LINK, 'Widget\t60\nGadget\t60\nSprocket\t60']);
  });

  test.each(['refuses', 'is missing'])('when the clipboard %s, the text is in a box, selected', async (how) => {
    refuses = true;
    if (how === 'is missing') Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await plan();
    await click('Copy shopping list');
    expect(field('Copy this text')).toBe(box());
    expect(box()!.value).toBe('Widget\t60\nGadget\t60\nSprocket\t60');
    expect(box()!.readOnly).toBe(true);
    expect(document.activeElement).toBe(box());
    expect([box()!.selectionStart, box()!.selectionEnd]).toEqual([0, box()!.value.length]);
    expect(text(status())).toBe('');

    await click('Copy link');
    expect(all('textarea')).toHaveLength(1);
    expect(box()!.value).toBe(location.origin + LINK);
    expect([box()!.selectionStart, box()!.selectionEnd]).toEqual([0, box()!.value.length]);
  });
  test('the box follows the plan, without taking the focus, and goes away after a copy', async () => {
    refuses = true;
    await plan();
    await click('Copy link');
    field('Cargo space').focus();
    await enter('Cargo space', '120');
    expect(box()!.value).toContain('cargo=120&');
    expect(document.activeElement).toBe(field('Cargo space'));

    box()!.focus();
    await enter('Cargo space', '5000');
    expect(document.activeElement).toBe(box());
    expect([box()!.selectionStart, box()!.selectionEnd]).toEqual([0, box()!.value.length]);

    refuses = false;
    await click('Copy link');
    expect(box()).toBeNull();
    expect(text(status())).toBe('Link copied');
  });
  test('a late refusal shows the plan that is on screen by then', async () => {
    let answer = () => {};
    wait = new Promise((resolve) => (answer = resolve));
    refuses = true;
    await plan();
    await click('Copy link');
    await enter('Cargo space', '120');
    answer();
    await settle();
    expect(box()!.value).toContain('cargo=120&');
  });
  test('a late refusal does nothing once there is no load', async () => {
    let answer = () => {};
    wait = new Promise((resolve) => (answer = resolve));
    refuses = true;
    await plan();
    await click('Copy link');
    await enter('Budget', '1');
    answer();
    await settle();
    expect(box()).toBeNull();
  });

  test('the CSV has every column, a mark that tells spreadsheets it is UTF-8, and a name', async () => {
    const files: Blob[] = [];
    const clicked: { href: string; download: string }[] = [];
    const released: string[] = [];
    Object.assign(URL, {
      createObjectURL: (file: Blob) => `blob:${files.push(file)}`,
      revokeObjectURL: (address: string) => released.push(address),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
    await open(new FakePrices({ dodixie: '2026-12-24T09:58:30.000Z' }));
    await plan();
    field('Stock there').click();
    await settle();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    button('Download CSV').click();
    expect(clicked).toEqual([{ href: 'blob:1', download: 'jita-to-dodixie-2026-12-24T09-58.csv' }]);
    expect(released).toEqual([]);
    vi.runAllTimers();
    expect(released).toEqual(['blob:1']);
    vi.useRealTimers();

    expect(files[0]!.type).toBe('text/csv;charset=utf-8');
    const bytes = new Uint8Array(await files[0]!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = new TextDecoder().decode(bytes).split('\r\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('Item,Quantity,Buy at,Sell at,m³,Stock there,Competition,Profit,Cost');
    expect(lines[1]).toBe('Widget,60,100,200,120,50,Low,4740,6000');
  });
});

describe('choosing columns', () => {
  const ALL = ['Item', 'Quantity', 'Buy at', 'Sell at', 'm³', 'Stock there', 'Competition', 'Profit'];
  const headings = (table = 0) => [...all('.load')[table]!.querySelectorAll('thead th:not(:has(.unseen))')].map(text);
  const choices = () => all('.column-choices label').map(text);
  const sorts = () => [...field('Sort by').options].map(text);
  const sortedBy = () => all('.load th[aria-sort]').map((th) => `${text(th)} ${th.getAttribute('aria-sort')}`);
  const without = (...names: string[]) => ALL.filter((name) => !names.includes(name));
  async function tick(name: string) {
    field(name).click();
    await settle();
  }

  test('offers all but the item and its profit, and hides one in both tables and the sort list', async () => {
    const fake = new FakePrices();
    fake.add(101, 'Contested', { updated24h: 10 });
    await open(fake);
    await plan();
    await toggle('Other trades');
    expect(choices()).toEqual(without('Item', 'Profit'));
    expect(field('Stock there').checked).toBe(true);
    await tick('Stock there');
    expect(headings(0)).toEqual(without('Stock there'));
    expect(headings(1)).toEqual([...without('Stock there'), 'Why not loaded']);
    expect(cells('Stock there')).toEqual([]);
    expect(all('.load')[0]!.querySelectorAll('tbody tr:first-child > *')).toHaveLength(8); // with "Leave out"
    for (const select of all('.sort-by select')) expect(text(select)).not.toContain('Stock there');

    await open(fake);
    await plan();
    expect(field('Stock there').checked).toBe(false);
    expect(headings()).toEqual(without('Stock there'));
    await tick('Stock there');
    expect(headings()).toEqual(ALL);
    expect(cells('Stock there')).toEqual(['50', '50', '400']);
  });
  test('stay for the other trades when nothing is loaded, and go when there is no table', async () => {
    const fake = new FakePrices();
    fake.add(101, 'Contested', { updated24h: 10 });
    await open(fake);
    await plan();
    const places = () => all('app-trip-actions, .empty, .column-choices, .others').map((one) => one.classList[0] ?? '');
    expect(places()).toEqual(['', 'column-choices', 'others']);
    await toggle('Columns');
    await enter('Budget', '1');
    expect(places()).toEqual(['empty', 'column-choices', 'others']);
    expect(page.querySelector<HTMLDetailsElement>('.column-choices')!.open).toBe(true);
    await toggle('Other trades');
    await tick('Stock there');
    expect(headings()).toEqual([...without('Stock there'), 'Why not loaded']);

    fake.index.hubs.hek = { ...fake.index.hubs.hek!, file: 'hubs/hek/empty.json' };
    fake.files.set('hubs/hek/empty.json', {
      formatVersion: 1,
      hub: 'hek',
      dataTime: '2026-12-24T10:00:00Z',
      items: {},
    });
    await enter('To', 'hek');
    expect(places()).toEqual(['empty']);
  });
  test('every one of them can be hidden, and an open item still fits the table', async () => {
    await plan();
    await click('Widget');
    for (const name of choices()) await tick(name);
    expect(headings()).toEqual(['Item', 'Profit']);
    expect(page.querySelector('.panel-row td')!.getAttribute('colspan')).toBe('3'); // with "Leave out"
  });
  test('hiding the sorted one sorts by profit again', async () => {
    await plan();
    await click('Stock there');
    expect(items()[0]).toBe('Sprocket');
    await tick('Stock there');
    expect(sortedBy()).toEqual(['Profit descending']);
    expect(field('Sort by').value).toBe('profit-down');
    expect(items()).toEqual(['Widget', 'Gadget', 'Sprocket']);
  });
  test('works together with selling right away, which has no competition', async () => {
    await plan();
    await tick('Competition');
    await enter("How I'll sell", 'now');
    expect(choices()).toEqual(without('Item', 'Profit', 'Competition'));
    await tick('Buy at');
    expect(headings()).toEqual(without('Competition', 'Buy at'));
    await enter("How I'll sell", 'list');
    expect(headings()).toEqual(without('Competition', 'Buy at'));
    await tick('Competition');
    expect(headings()).toEqual(without('Buy at'));
    await enter("How I'll sell", 'now');
    expect(headings()).toEqual(without('Competition', 'Buy at'));
    expect(sorts().some((sort) => sort.startsWith('Competition'))).toBe(false);
    await enter("How I'll sell", 'list');
    expect(headings()).toEqual(without('Buy at'));
  });
  test.each(['"stock"', '{"stock":true}', '["weight","name","profit",null]'])(
    'a damaged saved list %s shows them all',
    async (damaged) => {
      localStorage.setItem(STORAGE_KEY, `{"hiddenColumns":${damaged}}`);
      await open();
      await plan();
      expect(headings()).toEqual(ALL);
    },
  );
  test('changes nothing about a linked plan or its notes, and saves nothing else', async () => {
    await open(new FakePrices(), '/haul/jita/hek?budget=lots&cargo=120');
    const address = TestBed.inject(Location).path();
    await tick('Stock there');
    expect(headings()).toEqual(without('Stock there'));
    expect(page.querySelector('.link-note')).not.toBeNull();
    expect(text(page.querySelector('.link-problem'))).toContain('budget');
    expect(TestBed.inject(Location).path()).toBe(address);
    expect(address).not.toContain('stock');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({
      to: 'dodixie',
      cargoM3: 60_000,
      hiddenColumns: ['stock'],
    });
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

describe('newer prices', () => {
  const header = () => text(page.querySelector('header .age'));
  const notice = () => page.querySelector<HTMLElement>('.newer');
  const update = () => notice()!.querySelector('button')!;
  const heading = () => page.querySelector<HTMLElement>('.results h2')!;
  const indexes = () => prices.requests.filter((key) => key === 'index.json').length;
  const shown = () => [heading(), ...all('.totals dd, .load tbody td, .load .item-name')].map(text);
  async function tickAt(time: string) {
    vi.setSystemTime(new Date(`2026-12-24T${time}Z`));
    TestBed.inject(Clock).tick();
    await settle();
  }
  /** Publishes prices for a hub where Widget costs 10 ISK less to buy. */
  function publish(hub: HubId = 'jita') {
    prices.publish(hub, '2026-12-24T10:05:00.000Z');
    (prices.files.get(prices.index.hubs[hub]!.file) as HubFile).items['1']!.sell = [[hub === 'jita' ? 90 : 200, 500]];
  }
  async function find() {
    await plan();
    publish();
    await tickAt('10:06:00');
  }

  test('nothing is looked for before there is a plan', async () => {
    await tickAt('10:30:00');
    expect(prices.requests).toEqual([]);
  });
  test('are offered, and the plan stays exactly as it was', async () => {
    await plan();
    const before = shown();
    expect(notice()).toBeNull();
    publish();
    await tickAt('10:06:00');
    expect(text(notice()!.querySelector('p'))).toBe('Newer prices available');
    expect(text(update())).toBe('Update');
    expect(shown()).toEqual(before);
    expect(header()).toBe('Prices 6 min old');
    await tickAt('10:12:00');
    expect(shown()).toEqual(before);
  });
  test('replace the plan and its age when asked, and the notice goes', async () => {
    await find();
    await click('Widget');
    await click('Update');
    expect(notice()).toBeNull();
    expect(cells('Buy at')[0]).toBe('90 ISK');
    expect(total('Expected profit')).toBe('8.22k ISK');
    expect(header()).toBe('Prices 6 min old'); // Dodixie is still the older one
    expect(all('.panel')).toHaveLength(1);
    publish('dodixie');
    await tickAt('10:08:00');
    await click('Update');
    expect(header()).toBe('Prices 3 min old');
    expect(notice()).toBeNull();
  });
  test('use the settings on the screen', async () => {
    await find();
    await enter('Cargo space', '120');
    expect(notice()).not.toBeNull();
    await click('Update');
    expect(total('Space used')).toContain('of 120 m³');
    expect(cells('Buy at')[0]).toBe('90 ISK');
  });
  test('that fail to load leave the plan, the notice and the focus, with the usual message', async () => {
    await find();
    const before = shown();
    prices.down = true;
    update().focus();
    await click('Update');
    expect(text(page.querySelector('[role=alert]'))).toContain("Prices can't be loaded");
    expect(shown()).toEqual(before);
    expect(document.activeElement).toBe(update());
    prices.down = false;
    await click('Try again');
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(notice()).toBeNull();
    expect(cells('Buy at')[0]).toBe('90 ISK');
  });
  test('move the focus from the button to the heading of the plan', async () => {
    await find();
    update().focus();
    await click('Update');
    expect(document.activeElement).toBe(heading());
  });
  test('leave the focus alone when it has moved on', async () => {
    await find();
    update().focus();
    const release = prices.holdNext('index.json');
    await click('Update');
    field('Budget').focus();
    release();
    await settle();
    expect(notice()).toBeNull();
    expect(document.activeElement).toBe(field('Budget'));
  });
  test('are read out once', async () => {
    await plan();
    const region = page.querySelector('.results > [aria-live="polite"]')!;
    expect(region.childElementCount).toBe(0); // it has to be there before its words are
    let changes = 0;
    const observer = new MutationObserver(() => changes++);
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    publish();
    await tickAt('10:06:00');
    expect(changes).toBe(1);
    const spoken = all('[aria-live], [role=status], [role=alert]').filter((element) =>
      text(element).includes('Newer prices available'),
    );
    expect(spoken).toEqual([region]);
    await tickAt('10:08:00');
    await tickAt('10:10:00');
    await enter('Cargo space', '120');
    expect(changes).toBe(1);
    observer.disconnect();
  });
  test('found too late, for a route no longer shown, are not offered', async () => {
    await plan();
    publish('dodixie');
    const release = prices.holdNext('index.json');
    await tickAt('10:06:00');
    await enter('To', 'hek');
    release();
    await settle();
    expect(text(heading())).toBe('Jita to Hek');
    expect(notice()).toBeNull();
  });
  test('are not looked for after the page is left', async () => {
    await plan();
    await tickAt('10:06:00');
    await visit('/about');
    const before = indexes();
    await tickAt('10:20:00');
    await visit('/');
    await tickAt('10:30:00');
    expect(indexes()).toBe(before);
    expect(before).toBe(2);
  });
  test('found by a look do not reach an item that is opened before the plan is updated', async () => {
    await plan();
    const { file } = prices.index.hubs.amarr!;
    const old = prices.files.get(file);
    publish();
    publish('amarr');
    prices.files.set(file, old); // the last version stays for about an hour
    await tickAt('10:06:00');
    prices.requests = [];
    await click('Widget');
    expect(notice()).not.toBeNull();
    expect(prices.requests).toContain(file);
    expect(prices.requests).not.toContain(prices.index.hubs.amarr!.file);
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
    const NOTE = 'This plan uses current prices and your own skills, so it may have changed since the link was made.';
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
