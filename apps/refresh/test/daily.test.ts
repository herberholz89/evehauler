import type { StaticFile } from '@evehauler/trading';
import { expect, test } from 'vitest';
import { dailyData } from '../src/daily.ts';

const HOUR = 3_600_000;
function setup() {
  const world = {
    now: Date.parse('2026-12-24T10:00:00Z'),
    loads: [] as string[],
    salesFail: false,
    warnings: [] as string[],
  };
  const data = dailyData({
    now: () => new Date(world.now),
    warn: (message) => world.warnings.push(message),
    loadStaticData: () => Promise.resolve({ file: {} as StaticFile, distance: () => 0 }),
    loadSales: (today) => {
      world.loads.push(today);
      return world.salesFail ? Promise.reject(new Error('no sales')) : Promise.resolve(new Map());
    },
  });
  return { world, data };
}

test('game data and sales are looked at again every 6 hours', async () => {
  const { world, data } = setup();
  const first = await data();
  world.now += 5 * HOUR;
  expect(await data()).toBe(first);
  world.now += 14 * HOUR;
  await data();
  expect(world.loads).toEqual(['2026-12-24', '2026-12-25']);
});
test('the last good data is kept when a reload fails, and it is tried again within the hour', async () => {
  const { world, data } = setup();
  const first = await data();
  world.now += 7 * HOUR;
  world.salesFail = true;
  expect(await data()).toBe(first);
  expect(await data()).toBe(first);
  expect(world.loads).toHaveLength(2);
  expect(world.warnings).toEqual(['Daily data was not updated: no sales']);
  world.now += HOUR;
  world.salesFail = false;
  expect(await data()).not.toBe(first);
});
test('with nothing to fall back on, the problem is reported', async () => {
  const { world, data } = setup();
  world.salesFail = true;
  await expect(data()).rejects.toThrow('no sales');
});
