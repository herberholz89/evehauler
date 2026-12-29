import type { HubFile, HubId, ItemInfo, ItemPrices } from '../src/index.ts';
import { dest, source } from './samples.ts';

export interface Goods {
  typeId: number;
  volume?: number;
  from?: Partial<ItemPrices>;
  to?: Partial<ItemPrices>;
}

export const hubFile = (hub: HubId, items: Record<string, ItemPrices>): HubFile => ({
  formatVersion: 1,
  hub,
  dataTime: '2026-12-24T10:00:00.000Z',
  items,
});

/** Two hubs selling the sample item under different IDs, each with its own changes. */
export function market(goods: Goods[]): { items: ItemInfo[]; from: HubFile; to: HubFile } {
  return {
    items: goods.map(({ typeId, volume = 2 }) => ({ typeId, name: `Item ${typeId}`, volume, buildable: false })),
    from: hubFile('jita', Object.fromEntries(goods.map((g) => [g.typeId, { ...source, ...g.from }]))),
    to: hubFile('dodixie', Object.fromEntries(goods.map((g) => [g.typeId, { ...dest, ...g.to }]))),
  };
}
