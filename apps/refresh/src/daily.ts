/** Keeps game data and sales history fresh enough. Both change about once a day. */

import { messageOf } from './file.ts';
import type { Warn } from './file.ts';
import type { Sales } from './sales.ts';
import type { StaticData } from './static-data.ts';

const RELOAD_MS = 6 * 3_600_000;
const RETRY_MS = 30 * 60_000;

export interface DailyData extends StaticData {
  sales: Sales;
}

export function dailyData(options: {
  now: () => Date;
  warn: Warn;
  loadStaticData: () => Promise<StaticData>;
  loadSales: (today: string) => Promise<Sales>;
}): () => Promise<DailyData> {
  let data: DailyData | null = null;
  let nextLoad = 0;
  return async () => {
    const now = options.now();
    if (data && now.getTime() < nextLoad) return data;
    try {
      const { file, distance } = await options.loadStaticData();
      data = { file, distance, sales: await options.loadSales(now.toISOString().slice(0, 10)) };
      nextLoad = now.getTime() + RELOAD_MS;
    } catch (error) {
      if (!data) throw error;
      options.warn(`Daily data was not updated: ${messageOf(error)}`);
      nextLoad = now.getTime() + RETRY_MS;
    }
    return data;
  };
}
