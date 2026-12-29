import { expect, test } from 'vitest';
import { checkSnapshot } from '../src/check.ts';
import { order } from './fake-esi.ts';

const snapshot = (count: number) => ({
  regionId: 10000002,
  orders: Array.from({ length: count }, (_, i) => order(i)),
  lastModified: new Date('2026-12-24T09:58:00Z'),
  expires: new Date('2026-12-24T10:03:00Z'),
});

test('a sudden drop in orders is refused', () => {
  expect(checkSnapshot(snapshot(69), [90, 100, 5_000])).toEqual({
    ok: false,
    reason: '69 orders is under 70% of the usual 100',
  });
  expect(checkSnapshot(snapshot(70), [90, 100, 5_000])).toEqual({ ok: true });
});
test('with no history any orders are accepted', () => {
  expect(checkSnapshot(snapshot(1), [])).toEqual({ ok: true });
});
test('an empty market is refused', () => {
  expect(checkSnapshot(snapshot(0), [])).toEqual({ ok: false, reason: 'no orders' });
});
