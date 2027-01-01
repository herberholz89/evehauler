import { TestBed } from '@angular/core/testing';
import { DEFAULT_SETTINGS, SettingsService, STORAGE_KEY } from './settings.service';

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
    route: 'highSec',
  });
});
test('settings and skills survive a reload', () => {
  const service = open();
  service.change({
    from: 'hek',
    budgetIsk: 5e8,
    sell: 'now',
    route: 'shortest',
    skills: { accounting: 5, brokerRelations: 4, advancedBrokerRelations: 3 },
  });
  service.changeStandings('rens', { faction: 2.5, corporation: -1 });
  const reopened = open().settings();
  expect(reopened).toMatchObject({
    from: 'hek',
    budgetIsk: 5e8,
    sell: 'now',
    route: 'shortest',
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
test('settings saved before selling and route choices get the defaults for both', () => {
  const { sell, route, ...older } = { ...DEFAULT_SETTINGS, from: 'hek' as const, budgetIsk: 5e8 };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(older));
  expect(open().settings()).toEqual({ ...older, sell, route });
  expect([sell, route]).toEqual(['list', 'highSec']);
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
      route: 'longest',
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
