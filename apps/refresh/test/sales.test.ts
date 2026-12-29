import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { loadSales } from '../src/sales.ts';

const HEADER = 'average,date,highest,lowest,order_count,volume,http_last_modified,region_id,type_id\r\n';
const JITA_REGION = 10000002;
const dayBefore = (date: string, days: number) =>
  new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);

/** EVE Ref ends its lines the Windows way. Item 34 sells 60 a day from sell orders. The rest of the rows only make the file look full. */
function csv(date: string, rows = 20): string {
  const row = (region: number, item: number) => `15.0,${date},20.0,10.0,5,120,${date}T11:00:00Z,${region},${item}\r\n`;
  return HEADER + row(JITA_REGION, 34) + Array.from({ length: rows - 1 }, (_, i) => row(10000099, i)).join('');
}

let dataDir: string;
let missing: Set<string>;
let rows: Record<string, number>;
let requested: string[];
const fetch = (url: string) => {
  const date = /market-history\/(\d{4})\/market-history-(\1-\d\d-\d\d)\.csv\.bz2$/.exec(url)![2]!;
  requested.push(date);
  if (missing.has(date)) return Promise.resolve(new Response('', { status: 404 }));
  const body = execFileSync('bzip2', ['-c'], { input: csv(date, rows[date]) });
  return Promise.resolve(new Response(new Uint8Array(body)));
};
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'evehauler-'));
  missing = new Set(['2026-12-24']);
  rows = {};
  requested = [];
});
const jitaTritanium = async (today = '2026-12-24') =>
  (await loadSales(dataDir, today, fetch)).get(JITA_REGION)?.get(34);

test('30 days of sales are summarized by region and item, for hub regions only', async () => {
  const sales = await loadSales(dataDir, '2026-12-24', fetch);
  expect([...sales.keys()]).toEqual([JITA_REGION]);
  expect(sales.get(JITA_REGION)!.get(34)).toEqual({
    usualPrice: 20,
    medianAverage: 15,
    soldPerDay: 60,
    daysSold14: 14,
    daysSold30: 30,
  });
  expect(requested).toContain('2026-11-24');
  expect(requested).not.toContain('2026-11-23');
});

test('a nearly empty newest file does not end the window', async () => {
  missing.clear();
  rows = { '2026-12-24': 1, '2026-12-23': 1 };
  // One row is under 10% of the usual 20.
  expect(await jitaTritanium()).toMatchObject({ daysSold30: 30, soldPerDay: 60 });
  expect(requested).toContain('2026-11-23');
});

test('days already downloaded are reused, except the newest few which may still change', async () => {
  await jitaTritanium();
  requested = [];
  expect(await jitaTritanium()).toMatchObject({ daysSold30: 30 });
  expect(requested.length).toBeLessThanOrEqual(3);
  expect(requested).not.toContain('2026-12-01');
});

test('missing days are skipped, and are not counted as days without sales', async () => {
  for (const days of [3, 5, 8, 11, 20]) missing.add(dayBefore('2026-12-24', days));
  expect(await jitaTritanium()).toMatchObject({ daysSold30: 25, soldPerDay: 60 });
});

test('the previous summary is kept when more than 5 of 30 days are missing', async () => {
  const before = await jitaTritanium();
  for (const days of [2, 4, 6, 8, 10, 12]) missing.add(dayBefore('2027-01-10', days));
  expect(await jitaTritanium('2027-01-10')).toEqual(before);
});

test('the previous summary is kept when no recent day is available', async () => {
  const before = await jitaTritanium();
  for (let days = 0; days <= 11; days++) missing.add(dayBefore('2027-01-05', days));
  expect(await jitaTritanium('2027-01-05')).toEqual(before);
});

test('too many missing days with nothing to fall back on is an error', async () => {
  for (const days of [3, 5, 8, 11, 20, 21]) missing.add(dayBefore('2026-12-24', days));
  await expect(jitaTritanium()).rejects.toThrow('6 of 30 days');
});

test('a damaged download counts as missing and is asked for again next time', async () => {
  const damaged = (url: string) =>
    url.includes('2026-12-10') ? Promise.resolve(new Response('not bzip2')) : fetch(url);
  expect((await loadSales(dataDir, '2026-12-24', damaged)).get(JITA_REGION)!.get(34)!.daysSold30).toBe(29);
  expect((await jitaTritanium())!.daysSold30).toBe(30);
});

test('days that fail for an unexpected reason are reported, but missing ones are not', async () => {
  const warnings: string[] = [];
  const changed = (url: string) =>
    url.includes('2026-12-10')
      ? Promise.resolve(new Response(new Uint8Array(execFileSync('bzip2', ['-c'], { input: 'new,columns\n1,2\n' }))))
      : fetch(url);
  await loadSales(dataDir, '2026-12-24', changed, (message) => warnings.push(message));
  expect(warnings).toEqual(['Sales history for 2026-12-10: there is no date column']);
});

test('days are downloaded a few at a time', async () => {
  let open = 0;
  let most = 0;
  const counted = async (url: string) => {
    most = Math.max(most, ++open);
    await new Promise((resolve) => setTimeout(resolve, 25));
    open -= 1;
    return fetch(url);
  };
  await loadSales(dataDir, '2026-12-24', counted);
  expect(most).toBe(4);
});
