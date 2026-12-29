/**
 * Refreshes prices until told to stop, or once with `--once`. Logs one JSON line per cycle.
 * Settings are described in docs/runbook.md.
 */

import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import packageJson from '../package.json' with { type: 'json' };
import { readConfig } from './config.ts';
import { newState, runCycle } from './cycle.ts';
import type { CycleState } from './cycle.ts';
import { dailyData } from './daily.ts';
import { EsiClient } from './esi.ts';
import type { Fetch } from './esi.ts';
import { writeWhole } from './file.ts';
import { loadSales } from './sales.ts';
import { loadStaticData } from './static-data.ts';
import { FolderStore, R2Store } from './store.ts';

const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

const config = readConfig(process.env);
const once = process.argv.includes('--once');
const { dataDir } = config;
await mkdir(dataDir, { recursive: true });

const stopping = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stopping.abort());

const now = () => new Date();
// Stopping cuts waits short, but a write that has begun is always finished.
const sleep = (ms: number) => wait(ms, undefined, { signal: stopping.signal });
const userAgent = `EVEHauler/${packageJson.version} (+${config.siteUrl})`;
const download: Fetch = (url) =>
  fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });

const warn = (message: string) => console.log(JSON.stringify({ level: 'warn', message }));

const statePath = join(dataDir, 'state.json');
const deps = {
  esi: new EsiClient({ fetch, sleep, now, userAgent }),
  store: config.store === 'folder' ? new FolderStore(join(dataDir, 'public')) : new R2Store({ ...config.r2, fetch }),
  data: dailyData({
    now,
    warn,
    loadStaticData: () => loadStaticData(dataDir, download, warn),
    loadSales: (today) => loadSales(dataDir, today, download, warn),
  }),
  state: await readState(),
  now,
  sleep,
  stop: stopping.signal,
};

do {
  const start = Date.now();
  const report = await stoppable(runCycle(deps));
  if (!report) break;
  await writeWhole(statePath, JSON.stringify(deps.state));
  const failed = Object.values(report.hubs).some((hub) => hub.result === 'failed');
  const seconds = Math.round((Date.now() - start) / 1000);
  const peakMemoryMb = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(JSON.stringify({ level: failed ? 'error' : 'info', ...report, seconds, peakMemoryMb }));
  if (once && failed) process.exitCode = 1;
} while (!once && !stopping.signal.aborted);

/** Order counts and wait times survive a restart. Anything unreadable starts again. */
async function readState(): Promise<CycleState> {
  try {
    return { ...newState(), ...(JSON.parse(await readFile(statePath, 'utf8')) as Partial<CycleState>) };
  } catch {
    return newState();
  }
}

/** Null when the wait inside was cut short by stopping. */
async function stoppable<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    if (stopping.signal.aborted) return null;
    throw error;
  }
}
