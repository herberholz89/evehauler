import { expect, test } from 'vitest';
import { summarizeSales } from '../src/index.ts';

const dates = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const day = (date: string | undefined, average: number, lowest: number, highest: number, volume: number) => ({
  date: date!,
  average,
  lowest,
  highest,
  volume,
});

test('days without sales count as zero', () => {
  const s = summarizeSales([day(dates[29], 15, 10, 20, 600)], dates)!;
  expect(s.soldPerDay).toBeCloseTo(10); // half of 600, over 30 days
  expect(s).toMatchObject({ usualPrice: 20, medianAverage: 15, daysSold14: 1, daysSold30: 1 });
});
test('half the volume is used when high and low match', () => {
  expect(summarizeSales([day(dates[0], 10, 10, 10, 300)], dates)!.soldPerDay).toBeCloseTo(5);
});
test('usual price ignores one wild day', () => {
  const s = summarizeSales(
    [day(dates[0], 9, 8, 10, 1), day(dates[1], 9, 8, 11, 1), day(dates[2], 9, 8, 9000, 1)],
    dates,
  )!;
  expect(s.usualPrice).toBe(11);
});
test('an even number of days uses the middle of the two middle prices', () => {
  const s = summarizeSales([day(dates[0], 9, 8, 10, 1), day(dates[1], 9, 8, 20, 1)], dates)!;
  expect(s.usualPrice).toBe(15);
});
test('sales outside the window are ignored', () => {
  expect(summarizeSales([day('2026-10-01', 15, 10, 20, 600)], dates)).toBeNull();
});
test('only the last 14 dates count towards the recent days', () => {
  const s = summarizeSales([day(dates[15], 9, 8, 10, 1), day(dates[16], 9, 8, 10, 1)], dates)!;
  expect(s).toMatchObject({ daysSold14: 1, daysSold30: 2 });
});
test('an average outside the high and low never gives more than the volume or less than nothing', () => {
  expect(summarizeSales([day(dates[0], 30, 10, 20, 300)], dates)!.soldPerDay).toBeCloseTo(10);
  expect(summarizeSales([day(dates[0], 5, 10, 20, 300)], dates)!.soldPerDay).toBe(0);
});
test('a day with no volume is not a day with sales', () => {
  expect(summarizeSales([day(dates[0], 15, 10, 20, 0)], dates)).toBeNull();
});
