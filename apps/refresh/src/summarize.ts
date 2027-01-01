/** Turns a region's orders into the price file and buy file for its hub. Section 6.4 of the design. */

import { HUBS, MAX_BUY_ORDERS, MAX_SELL_LEVELS } from '@evehauler/trading';
import type { BuyFile, BuyOrder, HubFile, HubId, ItemPrices, SalesSummary, SellLevel } from '@evehauler/trading';
import type { Order, Snapshot } from './esi.ts';
import type { Sales } from './sales.ts';
import type { StaticData } from './static-data.ts';

const NEAR_CHEAPEST = 1.02;
const FAIR_PRICE = 1.2;
const DAYS_SOLD_TO_LIST = 10;
const HOUR_MS = 3_600_000;
const NO_SALES: SalesSummary = { usualPrice: 0, medianAverage: 0, soldPerDay: 0, daysSold14: 0, daysSold30: 0 };

interface HubOrders {
  sell: Order[];
  buy: Order[];
}

export function summarizeHub(input: {
  hub: HubId;
  snapshot: Snapshot;
  /** For the hub's region. */
  sales: Map<number, SalesSummary>;
  /** The items to list, with the most units a trip would bring of each. */
  include: Map<number, number>;
  distance: StaticData['distance'];
  /** Order ages are measured from here. */
  now: Date;
}): { prices: HubFile; buy: BuyFile } {
  const { hub, snapshot, sales, include, distance, now } = input;
  const orders = new Map<number, HubOrders>();
  for (const order of snapshot.orders) {
    if (order.volume_remain <= 0) continue; // ESI can still list an order that has just sold out
    if (!include.has(order.type_id)) continue;
    // A buy order left with less than its minimum is not offered.
    if (order.is_buy_order && order.min_volume > order.volume_remain) continue;
    const counts = order.is_buy_order ? reachesHub(order, hub, distance) : order.location_id === HUBS[hub].stationId;
    if (!counts) continue;
    let item = orders.get(order.type_id);
    if (!item) orders.set(order.type_id, (item = { sell: [], buy: [] }));
    (order.is_buy_order ? item.buy : item.sell).push(order);
  }

  const items: HubFile['items'] = {};
  const buy: BuyFile['items'] = {};
  for (const [typeId, mostUnits] of [...include].sort((a, b) => a[0] - b[0])) {
    const itemOrders = orders.get(typeId);
    const summary = sales.get(typeId);
    if (!itemOrders && !summary) continue;
    items[typeId] = prices(itemOrders?.sell ?? [], summary ?? NO_SALES, mostUnits, now);
    if (itemOrders?.buy.length) buy[typeId] = bestBuyOrders(itemOrders.buy);
  }
  const dataTime = snapshot.lastModified.toISOString();
  return {
    prices: { formatVersion: 1, hub, dataTime, items },
    buy: { formatVersion: 1, hub, dataTime, items: buy },
  };
}

/**
 * Items that sold on at least 10 of the last 30 days in one of the regions, with the most units a
 * trip would bring: half of three days of sales (section 5.5) in the region that sells most.
 */
export function itemsWorthListing(sales: Sales): Map<number, number> {
  const listed = new Set<number>();
  const mostSold = new Map<number, number>();
  for (const region of sales.values()) {
    for (const [item, { daysSold30, soldPerDay }] of region) {
      if (daysSold30 >= DAYS_SOLD_TO_LIST) listed.add(item);
      mostSold.set(item, Math.max(mostSold.get(item) ?? 0, soldPerDay));
    }
  }
  return new Map([...listed].map((item) => [item, Math.max(1, Math.ceil(1.5 * (mostSold.get(item) ?? 0)))]));
}

function prices(sell: Order[], summary: SalesSummary, mostUnits: number, now: Date): ItemPrices {
  const sellLevels = sellPrices(sell);
  const cheapest = sellLevels[0]?.[0] ?? 0;
  const unitsUpTo = (price: number) =>
    sellLevels.reduce((total, [level, quantity]) => (level <= price ? total + quantity : total), 0);
  const updatedWithin = (hours: number) =>
    sell.filter((order) => now.getTime() - Date.parse(order.issued) <= hours * HOUR_MS).length;
  return {
    sell: levelsCovering(sellLevels, mostUnits),
    // Buy orders go in their own file, but the site refuses a hub file without this.
    buy: [],
    ...summary,
    medianAverage: fourDigits(summary.medianAverage),
    soldPerDay: fourDigits(summary.soldPerDay),
    nearStock: unitsUpTo(cheapest * NEAR_CHEAPEST),
    fairStock: unitsUpTo(summary.usualPrice * FAIR_PRICE),
    usualStock: null,
    updated3h: updatedWithin(3),
    updated24h: updatedWithin(24),
  };
}

/** The cheapest prices, up to the one that completes the quantity. */
function levelsCovering(levels: SellLevel[], units: number): SellLevel[] {
  let total = 0;
  const last = levels.findIndex(([, quantity]) => (total += quantity) >= units);
  return levels.slice(0, last === -1 ? MAX_SELL_LEVELS : Math.min(last + 1, MAX_SELL_LEVELS));
}

/** Estimates don't need more, and shorter numbers make smaller files. */
function fourDigits(value: number): number {
  return Number(value.toPrecision(4));
}

function sellPrices(orders: Order[]): SellLevel[] {
  const levels = new Map<number, number>();
  for (const { price, volume_remain } of orders) levels.set(price, (levels.get(price) ?? 0) + volume_remain);
  return [...levels].sort((a, b) => a[0] - b[0]);
}

/** At one price, the lower minimum comes first, being easier to sell to, then the larger quantity. */
function bestBuyOrders(orders: Order[]): BuyOrder[] {
  return orders
    .map(({ price, volume_remain, min_volume }): BuyOrder => [price, volume_remain, min_volume])
    .sort((a, b) => b[0] - a[0] || a[2] - b[2] || b[1] - a[1])
    .slice(0, MAX_BUY_ORDERS);
}

function reachesHub(order: Order, hub: HubId, distance: StaticData['distance']): boolean {
  const { stationId, systemId } = HUBS[hub];
  if (order.location_id === stationId || order.range === 'region') return true;
  if (order.range === 'station') return false;
  if (order.range === 'solarsystem') return order.system_id === systemId;
  return distance(systemId, order.system_id) <= Number(order.range);
}
