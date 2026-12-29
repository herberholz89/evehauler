import { HUB_IDS, HUBS } from '@evehauler/trading';

/** Small rows in the shape of EVE's static data files. */
export const type = (typeID: number, change: object = {}) => ({
  typeID,
  name: { en: `Type ${typeID}`, de: `Typ ${typeID}` },
  published: true,
  marketGroupID: 1,
  volume: 5,
  ...change,
});
export const system = (solarSystemID: number, securityStatus: number) => ({ solarSystemID, securityStatus });
/** Gates come in pairs, one in each system. */
export const link = (a: number, b: number) => [
  { solarSystemID: a, destination: { solarSystemID: b } },
  { solarSystemID: b, destination: { solarSystemID: a } },
];

/** The five hubs in a ring, one jump apart. */
export const hubSystems = HUB_IDS.map((id) => system(HUBS[id].systemId, 0.9));
export const hubRing = HUB_IDS.flatMap((id, i) =>
  link(HUBS[id].systemId, HUBS[HUB_IDS[(i + 1) % HUB_IDS.length]!].systemId),
);
