export type HubId = 'jita' | 'amarr' | 'dodixie' | 'rens' | 'hek';

export interface Hub {
  name: string;
  regionId: number;
  systemId: number;
  stationId: number;
}

export const HUBS: Record<HubId, Hub> = {
  jita: { name: 'Jita', regionId: 10000002, systemId: 30000142, stationId: 60003760 },
  amarr: { name: 'Amarr', regionId: 10000043, systemId: 30002187, stationId: 60008494 },
  dodixie: { name: 'Dodixie', regionId: 10000032, systemId: 30002659, stationId: 60011866 },
  rens: { name: 'Rens', regionId: 10000030, systemId: 30002510, stationId: 60004588 },
  hek: { name: 'Hek', regionId: 10000042, systemId: 30002053, stationId: 60005686 },
};

export const HUB_IDS: HubId[] = ['jita', 'amarr', 'dodixie', 'rens', 'hek'];
