/** Daily sales history from EVE Ref, summarized for each hub region. Sections 5.1 and 6.3 of the design. */

import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { HUB_IDS, HUBS, median, summarizeSales } from '@evehauler/trading';
import type { DailySale, SalesSummary } from '@evehauler/trading';
import type { Fetch } from './esi.ts';
import { messageOf, writeWhole } from './file.ts';
import type { Warn } from './file.ts';

/** Summaries by region, then item. */
export type Sales = Map<number, Map<number, SalesSummary>>;

const SOURCE = 'https://data.everef.net/market-history';
const WINDOW_DAYS = 30;
const MOST_MISSING_DAYS = 5;
/** Files this new are fetched again, because EVE Ref may still be adding to them. */
const UNSETTLED_DAYS = 2;
/** With nothing full in this many days, the previous summary is better than an old window. */
const OLDEST_END_DAYS = 10;
/** The newest file can hold only a handful of rows. */
const FULL_SHARE = 0.1;
const DOWNLOADS_AT_ONCE = 4;
const DAY_MS = 86_400_000;
const REGIONS = new Set(HUB_IDS.map((id) => HUBS[id].regionId));

interface Day {
  rows: number;
  sales: { region: number; item: number; sale: DailySale }[];
}

/** `today` is a UTC date such as 2026-12-24. */
export async function loadSales(dataDir: string, today: string, fetch: Fetch, warn: Warn = () => {}): Promise<Sales> {
  const folder = join(dataDir, 'sales');
  await mkdir(folder, { recursive: true });
  const summaryPath = join(folder, 'summary.json');

  const days = new Map<string, Day>();
  const tried = new Set<number>();
  const load = async (ages: number[]): Promise<void> => {
    const waiting = ages.filter((age) => !tried.has(age));
    const worker = async (): Promise<void> => {
      for (let age = waiting.shift(); age !== undefined; age = waiting.shift()) {
        tried.add(age);
        const date = dateBefore(today, age);
        const day = await loadDay(folder, date, age <= UNSETTLED_DAYS, fetch, warn);
        if (day) days.set(date, day);
      }
    };
    await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, worker));
  };
  await load(Array.from({ length: WINDOW_DAYS }, (_, age) => age));

  const usualRows = median([...days.values()].map((day) => day.rows));
  const isFull = (age: number) => (days.get(dateBefore(today, age))?.rows ?? 0) >= FULL_SHARE * usualRows;
  let end = 0;
  while (end <= OLDEST_END_DAYS && !isFull(end)) end += 1;
  if (end > OLDEST_END_DAYS) return previous(summaryPath, `no full day in the last ${OLDEST_END_DAYS}`);

  const ages = Array.from({ length: WINDOW_DAYS }, (_, i) => end + WINDOW_DAYS - 1 - i);
  await load(ages);
  const present = ages.filter(isFull).map((age) => dateBefore(today, age));
  const missing = WINDOW_DAYS - present.length;
  if (missing > MOST_MISSING_DAYS) return previous(summaryPath, `${missing} of ${WINDOW_DAYS} days are missing`);

  const sales = summarize(days, present);
  await writeWhole(summaryPath, JSON.stringify([...sales].map(([region, items]) => [region, [...items]])));
  await removeOldDays(folder, dateBefore(today, 2 * WINDOW_DAYS));
  return sales;
}

function summarize(days: Map<string, Day>, dates: string[]): Sales {
  const grouped = new Map<number, Map<number, DailySale[]>>();
  for (const date of dates) {
    for (const { region, item, sale } of days.get(date)?.sales ?? []) {
      const items = grouped.get(region) ?? new Map<number, DailySale[]>();
      grouped.set(region, items);
      const list = items.get(item);
      if (list) list.push(sale);
      else items.set(item, [sale]);
    }
  }
  const sales: Sales = new Map();
  for (const [region, items] of grouped) {
    const summaries = new Map<number, SalesSummary>();
    for (const [item, list] of items) {
      const summary = summarizeSales(list, dates);
      if (summary) summaries.set(item, summary);
    }
    sales.set(region, summaries);
  }
  return sales;
}

async function previous(path: string, problem: string): Promise<Sales> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new Error(`Sales history is unusable: ${problem}`);
  }
  const saved = JSON.parse(text) as [number, [number, SalesSummary][]][];
  return new Map(saved.map(([region, items]) => [region, new Map(items)]));
}

async function loadDay(
  folder: string,
  date: string,
  unsettled: boolean,
  fetch: Fetch,
  warn: Warn,
): Promise<Day | null> {
  const path = join(folder, `${date}.csv.bz2`);
  const saved = async () => readDay(path).catch(() => null);
  if (!unsettled) {
    const day = await saved();
    if (day) return day;
  }
  try {
    const response = await fetch(`${SOURCE}/${date.slice(0, 4)}/market-history-${date}.csv.bz2`);
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status !== 404) throw new Error(`EVE Ref answered ${response.status}`);
      return await saved();
    }
    const download = `${path}.new`;
    await writeWhole(download, new Uint8Array(await response.arrayBuffer()));
    const day = await readDay(download);
    await writeWhole(path, await readFile(download));
    await rm(download);
    return day;
  } catch (error) {
    warn(`Sales history for ${date}: ${messageOf(error)}`);
    await rm(`${path}.new`, { force: true });
    return saved();
  }
}

async function readDay(path: string): Promise<Day> {
  const { stdout } = await promisify(execFile)('bzip2', ['-dc', path], { maxBuffer: 256 * 1024 * 1024 });
  const lines = stdout.trimEnd().split(/\r?\n/);
  const columns = (lines[0] ?? '').split(',');
  const at = (name: string) => {
    const index = columns.indexOf(name);
    if (index === -1) throw new Error(`there is no ${name} column`);
    return index;
  };
  const [date, average, highest, lowest] = [at('date'), at('average'), at('highest'), at('lowest')];
  const [volume, region, item] = [at('volume'), at('region_id'), at('type_id')];

  const day: Day = { rows: lines.length - 1, sales: [] };
  for (const line of lines.slice(1)) {
    const cells = line.split(',');
    const number = (index: number) => Number(cells[index]);
    if (!REGIONS.has(number(region))) continue;
    const sale: DailySale = {
      date: cells[date] ?? '',
      average: number(average),
      highest: number(highest),
      lowest: number(lowest),
      volume: number(volume),
    };
    day.sales.push({ region: number(region), item: number(item), sale });
  }
  return day;
}

async function removeOldDays(folder: string, before: string): Promise<void> {
  for (const name of await readdir(folder)) {
    if (/^\d{4}-\d\d-\d\d\.csv\.bz2$/.test(name) && name < before) await rm(join(folder, name));
  }
}

function dateBefore(date: string, days: number): string {
  return new Date(Date.parse(date) - days * DAY_MS).toISOString().slice(0, 10);
}
