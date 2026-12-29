import { expect, test } from 'vitest';
import { HUB_IDS, HUBS } from '../src/index.ts';

test('hubs use the main trading stations', () => {
  expect(HUBS.jita).toEqual({ name: 'Jita', regionId: 10000002, systemId: 30000142, stationId: 60003760 });
  expect(HUBS.amarr).toEqual({ name: 'Amarr', regionId: 10000043, systemId: 30002187, stationId: 60008494 });
  expect(HUBS.dodixie).toEqual({ name: 'Dodixie', regionId: 10000032, systemId: 30002659, stationId: 60011866 });
  expect(HUBS.rens).toEqual({ name: 'Rens', regionId: 10000030, systemId: 30002510, stationId: 60004588 });
  expect(HUBS.hek).toEqual({ name: 'Hek', regionId: 10000042, systemId: 30002053, stationId: 60005686 });
});

test('every hub is listed once', () => {
  expect(HUB_IDS).toEqual(['jita', 'amarr', 'dodixie', 'rens', 'hek']);
});
