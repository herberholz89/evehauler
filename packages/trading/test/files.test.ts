import { describe, expect, test } from 'vitest';
import { FileFormatError, HUB_IDS, parseHubFile, parsePriceIndex, parseStaticFile } from '../src/index.ts';
import { dest, item } from './samples.ts';

const hubFile = { formatVersion: 1, hub: 'jita', dataTime: '2026-12-24T10:00:00.000Z', items: { '34': dest } };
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

test('another file version is refused, and says so', () => {
  for (const parse of [
    () => parseHubFile({ ...hubFile, formatVersion: 2 }),
    () => parsePriceIndex({ ...index, formatVersion: 2 }),
    () => parseStaticFile({ ...statics, formatVersion: 2 }),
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
  test('index that points outside the price files', () => {
    const hubs = { jita: { ...index.hubs.jita, file: '../secrets.json' } };
    expect(() => parsePriceIndex({ ...index, hubs })).toThrow(FileFormatError);
  });
  test('static file with a missing route', () => {
    expect(() => parseStaticFile({ ...statics, routes: {} })).toThrow(FileFormatError);
  });
  test('static file with an item that has no volume', () => {
    expect(() => parseStaticFile({ ...statics, items: [{ ...item, volume: undefined }] })).toThrow(FileFormatError);
  });
});
