import { TestBed } from '@angular/core/testing';
import { HUB_IDS } from '@evehauler/trading';
import { DEFAULT_SETTINGS, SettingsService, STORAGE_KEY } from './settings.service';
import type { Settings } from './settings.service';

beforeEach(() => localStorage.clear());
const open = () => {
  TestBed.resetTestingModule();
  return TestBed.inject(SettingsService);
};

test('the first visit starts with the defaults from the design', () => {
  expect(open().settings()).toEqual(DEFAULT_SETTINGS);
  expect(DEFAULT_SETTINGS).toMatchObject({
    cargoM3: 60_000,
    budgetIsk: 2e9,
    maxItems: 10,
    minReturn: 0.1,
    sell: 'list',
    updates: 'rarely',
  });
});
test('every skill starts untrained and every standing at 0, so that fees are never set too low', () => {
  // The first is used when what was saved can't be read.
  for (const { skills, standings } of [DEFAULT_SETTINGS, open().settings()]) {
    expect(skills).toEqual({ accounting: 0, brokerRelations: 0, advancedBrokerRelations: 0 });
    for (const hub of HUB_IDS) expect(standings[hub]).toEqual({ faction: 0, corporation: 0 });
  }
});
test('settings and skills survive a reload', () => {
  const service = open();
  service.change({
    from: 'hek',
    budgetIsk: 5e8,
    sell: 'now',
    skills: { accounting: 5, brokerRelations: 4, advancedBrokerRelations: 3 },
  });
  service.changeStandings('rens', { faction: 2.5, corporation: -1 });
  const reopened = open().settings();
  expect(reopened).toMatchObject({
    from: 'hek',
    budgetIsk: 5e8,
    sell: 'now',
    skills: { accounting: 5 },
  });
  expect(reopened.standings.rens).toEqual({ faction: 2.5, corporation: -1 });
  expect(reopened.standings.jita).toEqual({ faction: 0, corporation: 0 });
});
test.each(['', 'null', '[]', '"text"', '{"settings', '7'])(
  'damaged saved settings %s fall back to defaults',
  (text) => {
    localStorage.setItem(STORAGE_KEY, text);
    expect(open().settings()).toEqual(DEFAULT_SETTINGS);
  },
);
test('settings saved before the choice of how to sell get its default', () => {
  const { sell, ...older } = { ...DEFAULT_SETTINGS, from: 'hek' as const, budgetIsk: 5e8 };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(older));
  expect(open().settings()).toEqual({ ...older, sell });
  expect(sell).toBe('list');
});

test('a route saved when there was a choice of routes is dropped, and the rest is kept', () => {
  const settings = { ...DEFAULT_SETTINGS, budgetIsk: 5e8 };
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, route: 'shortest' }));
  expect(open().settings()).toEqual(settings);
});
test('one damaged value does not lose the others', () => {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      from: 'perimeter',
      cargoM3: -1,
      budgetIsk: 5e8,
      maxItems: 2.5,
      minReturn: '5',
      sell: 'never',
      updates: 'always',
      skills: { accounting: 9, brokerRelations: 4 },
      standings: { jita: { faction: 11, corporation: 3 }, hek: 'good' },
    }),
  );
  expect(open().settings()).toEqual({
    ...DEFAULT_SETTINGS,
    budgetIsk: 5e8,
    skills: { ...DEFAULT_SETTINGS.skills, brokerRelations: 4 },
    standings: { ...DEFAULT_SETTINGS.standings, jita: { faction: 0, corporation: 3 } },
  });
});
test.each([
  ['stock', []],
  [{ 0: 'stock' }, []],
  [null, []],
  [
    ['stock', 'name', 'profit', 'weight', 7, null, ['buy'], 'stock', 'buy'],
    ['buy', 'stock'],
  ],
])('saved hidden columns %j are checked', (hiddenColumns, good) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, budgetIsk: 5e8, hiddenColumns }));
  expect(open().settings()).toEqual({ ...DEFAULT_SETTINGS, budgetIsk: 5e8, hiddenColumns: good });
});
test('hidden columns survive a reload, and can be shown again', () => {
  const service = open();
  service.showColumn('stock', false);
  service.showColumn('buy', false);
  service.showColumn('buy', false);
  expect([...open().settings().hiddenColumns].sort()).toEqual(['buy', 'stock']);
  service.showColumn('stock', true);
  expect(service.settings().hiddenColumns).toEqual(['buy']);
  expect(open().settings().hiddenColumns).toEqual(['buy']);
});
test('the same hub saved twice falls back to the default route', () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ from: 'hek', to: 'hek' }));
  expect(open().settings()).toMatchObject({ from: DEFAULT_SETTINGS.from, to: DEFAULT_SETTINGS.to });
});
test('a browser that refuses storage still works', () => {
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  const service = open();
  service.change({ maxItems: 3 });
  expect(service.settings().maxItems).toBe(3);
  spy.mockRestore();
});

describe('a link', () => {
  const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!) as Settings;

  test('changes what is on screen without saving it', () => {
    const service = open();
    service.change({ cargoM3: 5_000, skills: { ...DEFAULT_SETTINGS.skills, accounting: 5 } });
    service.showLink({ from: 'hek', to: 'rens', budgetIsk: 1e6 });
    expect(service.settings()).toMatchObject({
      from: 'hek',
      to: 'rens',
      budgetIsk: 1e6,
      cargoM3: 5_000,
      skills: { accounting: 5 },
    });
    expect(saved()).toMatchObject({ from: 'jita', to: 'dodixie', budgetIsk: 2e9, cargoM3: 5_000 });
    expect(open().settings()).toEqual(saved());
  });
  test('leaves nothing behind for the next one', () => {
    const service = open();
    service.showLink({ budgetIsk: 1e6 });
    service.showLink({ cargoM3: 5 });
    expect(service.settings()).toEqual({ ...DEFAULT_SETTINGS, cargoM3: 5 });
    service.showLink({});
    expect(service.settings()).toEqual(DEFAULT_SETTINGS);
  });
  test('keeps its other values on screen when one is changed, and only that one is saved', () => {
    const service = open();
    service.showLink({ from: 'hek', budgetIsk: 1e6 });
    service.change({ cargoM3: 5_000 });
    service.changeStandings('rens', { faction: 3 });
    expect(service.settings()).toMatchObject({ from: 'hek', budgetIsk: 1e6, cargoM3: 5_000 });
    expect(saved()).toEqual({
      ...DEFAULT_SETTINGS,
      cargoM3: 5_000,
      standings: { ...DEFAULT_SETTINGS.standings, rens: { faction: 3, corporation: 0 } },
    });
  });
  test('does not undo what was saved in another tab since', () => {
    const service = open();
    service.showLink({ from: 'hek' });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, budgetIsk: 5e8 }));
    service.change({ cargoM3: 5_000 });
    expect(saved()).toEqual({ ...DEFAULT_SETTINGS, budgetIsk: 5e8, cargoM3: 5_000 });
  });
  test('does not undo skills saved in another tab since', () => {
    const service = open();
    const skills = { ...DEFAULT_SETTINGS.skills, accounting: 5 };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, skills }));
    service.changeSkill('brokerRelations', 3);
    expect(saved().skills).toEqual({ ...skills, brokerRelations: 3 });
    // The screen changes only where the visitor changed it.
    expect(service.settings().skills).toEqual({ ...DEFAULT_SETTINGS.skills, brokerRelations: 3 });
  });
  test('does not undo standings saved in another tab since, even with the same hub', () => {
    const service = open();
    const standings = {
      ...DEFAULT_SETTINGS.standings,
      rens: { faction: 4, corporation: 4 },
      dodixie: { faction: 1, corporation: 2 },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, standings }));
    service.changeStandings('dodixie', { faction: 3 });
    expect(saved().standings).toEqual({ ...standings, dodixie: { faction: 3, corporation: 2 } });
    expect(service.settings().standings).toEqual({
      ...DEFAULT_SETTINGS.standings,
      dodixie: { faction: 3, corporation: 0 },
    });
  });
  test('does not undo columns hidden in another tab since', () => {
    const service = open();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, hiddenColumns: ['stock'] }));
    service.showColumn('buy', false);
    expect([...saved().hiddenColumns].sort()).toEqual(['buy', 'stock']);
    expect(service.settings().hiddenColumns).toEqual(['buy']);
  });
  test('does not lose earlier changes in a browser that refuses storage', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const service = open();
    service.change({ maxItems: 3 });
    service.change({ cargoM3: 5_000 });
    service.showLink({ maxItems: 7 });
    service.showLink({});
    expect(service.settings()).toEqual({ ...DEFAULT_SETTINGS, maxItems: 3, cargoM3: 5_000 });
    spy.mockRestore();
  });
});
