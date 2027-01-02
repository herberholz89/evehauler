import { describe, expect, test } from 'vitest';
import {
  FileFormatError,
  HUB_IDS,
  parseBuyFile,
  parseHubFile,
  parsePriceIndex,
  parseStaticFile,
  withBuyOrders,
} from '../src/index.ts';
import { dest, item } from './samples.ts';

const hubFile = { formatVersion: 1, hub: 'jita', dataTime: '2026-12-24T10:00:00.000Z', items: { '34': dest } };
const buyFile = {
  formatVersion: 1,
  hub: 'jita',
  dataTime: hubFile.dataTime,
  items: {
    '34': [
      [95, 5, 1],
      [90, 10, 4],
    ],
  },
};
const index = {
  formatVersion: 1,
  hubs: { jita: { file: 'hubs/jita/a.json', dataTime: hubFile.dataTime, publishedAt: hubFile.dataTime } },
};
const route = { highSec: { jumps: 34, lowestSecurity: 0.5 }, shortest: { jumps: 11, lowestSecurity: 0 } };
const routes = Object.fromEntries(
  HUB_IDS.flatMap((from) => HUB_IDS.filter((to) => to !== from).map((to) => [`${from}-${to}`, route])),
);
const statics = { formatVersion: 1, items: [item], routes };

test('good files are returned unchanged', () => {
  expect(parseHubFile(hubFile)).toEqual(hubFile);
  expect(parsePriceIndex(index)).toEqual(index);
  expect(parseStaticFile(statics)).toEqual(statics);
});

test('a good buy file is returned unchanged', () => {
  expect(parseBuyFile(buyFile)).toEqual(buyFile);
});

test('buy orders are added to a copy of the hub file', () => {
  const joined = withBuyOrders(parseHubFile(hubFile), parseBuyFile(buyFile));
  expect(joined.items['34']!.buy).toEqual([
    [95, 5, 1],
    [90, 10, 4],
  ]);
  expect(hubFile.items['34'].buy).toEqual([]);
});

test('an item with no buy orders has none in the copy', () => {
  const joined = withBuyOrders(parseHubFile(hubFile), parseBuyFile({ ...buyFile, items: {} }));
  expect(joined.items['34']!.buy).toEqual([]);
});

test('an index may name a buy file, or none', () => {
  const withBuyFile = { ...index, hubs: { jita: { ...index.hubs.jita, buyFile: 'hubs/jita/a-buy.json' } } };
  expect(parsePriceIndex(withBuyFile)).toEqual(withBuyFile);
  expect(parsePriceIndex(index).hubs.jita).not.toHaveProperty('buyFile');
});

test('another file version is refused, and says so', () => {
  for (const parse of [
    () => parseHubFile({ ...hubFile, formatVersion: 2 }),
    () => parsePriceIndex({ ...index, formatVersion: 2 }),
    () => parseStaticFile({ ...statics, formatVersion: 2 }),
    () => parseBuyFile({ ...buyFile, formatVersion: 2 }),
  ]) {
    expect(parse).toThrow(FileFormatError);
    expect(parse).toThrow(expect.objectContaining({ wrongVersion: true }));
  }
});

describe('damaged files are refused', () => {
  test.each([null, 'text', [], {}, { ...hubFile, hub: 'perimeter' }, { ...hubFile, dataTime: 'yesterday' }])(
    'hub file %#',
    (value) => {
      expect(() => parseHubFile(value)).toThrow(FileFormatError);
    },
  );
  test.each([
    { sell: [['100', 5]] },
    { sell: [[100, 0]] },
    { sell: [[-1, 5]] },
    { sell: 'none' },
    { buy: [[100, 5]] },
    { usualPrice: null },
    { soldPerDay: -1 },
    { usualStock: 'many' },
  ])('item prices %#', (change) => {
    expect(() => parseHubFile({ ...hubFile, items: { '34': { ...dest, ...change } } })).toThrow(FileFormatError);
  });
  test.each([
    null,
    {},
    { ...buyFile, hub: 'perimeter' },
    { ...buyFile, dataTime: 'yesterday' },
    { ...buyFile, items: { '34': [[95, 5]] } },
    { ...buyFile, items: { '34': [[95, 0, 1]] } },
    { ...buyFile, items: { '34': 'none' } },
  ])('buy file %#', (value) => {
    expect(() => parseBuyFile(value)).toThrow(FileFormatError);
  });
  test.each(['file', 'buyFile'])('index whose %s points outside the price files', (name) => {
    const hubs = { jita: { ...index.hubs.jita, [name]: '../secrets.json' } };
    expect(() => parsePriceIndex({ ...index, hubs })).toThrow(FileFormatError);
  });
  test('static file with a missing route', () => {
    expect(() => parseStaticFile({ ...statics, routes: {} })).toThrow(FileFormatError);
  });
  test('static file with an item that has no volume', () => {
    expect(() => parseStaticFile({ ...statics, items: [{ ...item, volume: undefined }] })).toThrow(FileFormatError);
  });
});
