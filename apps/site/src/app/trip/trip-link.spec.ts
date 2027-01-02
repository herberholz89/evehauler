import { DEFAULT_SETTINGS } from '../settings/settings.service';
import { ignoredText, readTripLink, tripLink } from './trip-link';

const read = (query: string) => readTripLink('jita', 'hek', new URLSearchParams(query));
const again = (change: Partial<typeof DEFAULT_SETTINGS>) => read(tripLink({ ...DEFAULT_SETTINGS, ...change }).query);

test('a link reads back as the same trip', () => {
  const { path, query } = tripLink(DEFAULT_SETTINGS);
  expect(`${path}?${query}`).toBe(
    '/haul/jita/dodixie?cargo=60000&budget=2000000000&sell=list&updates=rarely&items=10&return=10&route=safe',
  );
  const { values, ignored } = readTripLink('jita', 'dodixie', new URLSearchParams(query));
  expect(DEFAULT_SETTINGS).toMatchObject(values);
  expect(Object.keys(values)).toHaveLength(9);
  expect(ignored).toEqual([]);
});
test('bad values use the default and are named', () => {
  const query = new URLSearchParams('cargo=-5&budget=<script>&items=2.5&sell=now');
  expect(readTripLink('jita', 'hek', query)).toEqual({
    values: { from: 'jita', to: 'hek', cargoM3: 60_000, budgetIsk: 2e9, maxItems: 10, sell: 'now' },
    ignored: ['cargo space', 'budget', 'shopping list length'],
  });
});
test('the other choices read back too', () => {
  const change = { sell: 'now', updates: 'often', route: 'shortest', maxItems: 50, minReturn: 10 } as const;
  expect(again(change)).toMatchObject({ values: change, ignored: [] });
});
test('a 7% return survives exactly', () => expect(again({ minReturn: 0.07 }).values.minReturn).toBe(0.07));
test.each([0, 1e-7, 0.5, 12.3456789, 29, 110, 1_000])('a return entered as %d% survives exactly', (percent) => {
  const minReturn = percent / 100;
  expect(again({ minReturn })).toMatchObject({ values: { minReturn }, ignored: [] });
});
test.each([0.5, 1234.5678, 1e-7, 1e21, 1.5e300])('an amount of %d survives exactly', (amount) => {
  const change = { cargoM3: amount, budgetIsk: amount };
  expect(again(change)).toMatchObject({ values: change, ignored: [] });
});
test('amounts can be written as in the fields', () => {
  expect(read('cargo=60,000&budget=2B').values).toMatchObject({ cargoM3: 60_000, budgetIsk: 2e9 });
});
test('only what a link may hold is written or read', () => {
  expect(tripLink(DEFAULT_SETTINGS).query).not.toMatch(/skills|standings/);
  expect(read('accounting=5&skills=5&from=rens&utm_source=x')).toEqual({
    values: { from: 'jita', to: 'hek' },
    ignored: [],
  });
});
test.each([
  ['cargo', 'cargo space'],
  ['budget', 'budget'],
  ['sell', 'how to sell'],
  ['updates', 'how often you update orders'],
  ['items', 'shopping list length'],
  ['return', 'minimum profit'],
  ['route', 'route'],
])('a bad %s is named as %s', (param, name) => {
  for (const bad of ['', 'constructor', '-1', '1001']) {
    if (bad === '1001' && ['cargo', 'budget'].includes(param)) continue;
    expect(read(`${param}=${bad}`).ignored).toEqual([name]);
  }
});

test.each([
  [[], ''],
  [['budget'], "This link had a budget that can't be used, so the usual one is shown."],
  [
    ['cargo space', 'budget'],
    "This link had a cargo space and a budget that can't be used, so the usual ones are shown.",
  ],
  [
    ['cargo space', 'budget', 'route'],
    "This link had a cargo space, a budget and a route that can't be used, so the usual ones are shown.",
  ],
  [['how to sell'], "This link had a choice of how to sell that can't be used, so the usual one is shown."],
])('ignoring %j says "%s"', (ignored, text) => expect(ignoredText(ignored)).toBe(text));
