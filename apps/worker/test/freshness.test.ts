import { HUB_IDS } from '@evehauler/trading';
import type { HubId, PriceIndex } from '@evehauler/trading';
import { describe, expect, test } from 'vitest';
import { checkFreshness } from '../src/freshness.ts';

const now = new Date('2026-12-24T10:00:00Z');
function index(ages: Partial<Record<HubId, number>> = {}): PriceIndex {
  const hubs: PriceIndex['hubs'] = {};
  for (const hub of HUB_IDS) {
    const dataTime = new Date(now.getTime() - (ages[hub] ?? 3) * 60_000).toISOString();
    hubs[hub] = { file: `hubs/${hub}/a.json`, dataTime, publishedAt: dataTime };
  }
  return { formatVersion: 1, hubs };
}
const calm = { lateHubs: [] };

test('fresh prices are not worth a message', () => {
  expect(checkFreshness(index(), calm, now)).toEqual({ state: calm, messages: [] });
});
test('a hub 20 minutes old gives no alert, and 21 minutes gives one', () => {
  expect(checkFreshness(index({ rens: 20 }), calm, now).messages).toEqual([]);
  expect(checkFreshness(index({ rens: 21 }), calm, now)).toEqual({
    state: { lateHubs: ['rens'] },
    messages: ['Prices are late: Rens (21 min old).'],
  });
});
test('no second alert is sent while a hub stays late', () => {
  expect(checkFreshness(index({ rens: 26 }), { lateHubs: ['rens'] }, now)).toEqual({
    state: { lateHubs: ['rens'] },
    messages: [],
  });
});
test('one message is sent on recovery', () => {
  expect(checkFreshness(index(), { lateHubs: ['rens', 'hek'] }, now)).toEqual({
    state: calm,
    messages: ['Prices are up to date again: Rens, Hek.'],
  });
});
test('another hub becoming late is reported on its own', () => {
  const result = checkFreshness(index({ rens: 30, hek: 25 }), { lateHubs: ['rens'] }, now);
  expect(result.messages).toEqual(['Prices are late: Hek (25 min old).']);
  expect(result.state.lateHubs).toEqual(['rens', 'hek']);
});
describe('with no usable prices', () => {
  test('a missing index gives one message for all five hubs', () => {
    const { messages, state } = checkFreshness(null, calm, now);
    expect(messages).toEqual(['Prices are late: Jita, Amarr, Dodixie, Rens, Hek (no prices found).']);
    expect(state.lateHubs).toEqual(HUB_IDS);
  });
  test('a hub missing from the index is late', () => {
    const missing = index({ jita: 30 });
    delete missing.hubs.hek;
    expect(checkFreshness(missing, calm, now).messages).toEqual([
      'Prices are late: Jita (30 min old), Hek (no prices found).',
    ]);
  });
});
