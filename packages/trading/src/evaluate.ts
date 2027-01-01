/** Whether one item is worth hauling, and why not. Sections 5.3 to 5.7 of the design. */

import { brokerFee, brokerFeeRate, salesTaxRate } from './fees.ts';
import type { Skills, Standings } from './fees.ts';
import type { BuyOrder, ItemInfo, ItemPrices, SellLevel } from './files.ts';
import type { HubId } from './hubs.ts';
import { sellToOrders } from './sell-now.ts';

export interface TripSettings {
  from: HubId;
  to: HubId;
  cargoM3: number;
  budgetIsk: number;
  maxItems: number;
  /** Smallest acceptable profit as a fraction of cost, so 10% is 0.1. */
  minReturn: number;
  /** List the goods and wait, or sell to buy orders on arrival. */
  sell: 'list' | 'now';
  updates: 'rarely' | 'daily' | 'often';
  skills: Skills;
  /** At the destination, where the goods are listed. */
  standings: Standings;
}

export type HiddenReason =
  'rarely-sells' | 'stock-ahead' | 'high-price-only' | 'unclear-price' | 'too-slow' | 'low-return' | 'minimum-too-high';

export type Competition = 'Low' | 'Medium' | 'High';

export interface Candidate {
  item: ItemInfo;
  /** What the source hub has on sale, cheapest first. */
  levels: SellLevel[];
  /** Most units worth bringing. */
  limit: number;
  /** Buy orders worth selling to, highest price first. Empty when listing. */
  buyers: BuyOrder[];
  /** The planned price, or the highest buy order. */
  sellPrice: number;
  competition: Competition;
  /** Units already on sale at or below our price. */
  stockAhead: number;
  soldPerDay: number;
}

export type Verdict =
  { kind: 'candidate'; candidate: Candidate } | { kind: 'hidden'; reason: HiddenReason } | { kind: 'no-profit' };

export interface Line {
  item: ItemInfo;
  quantity: number;
  /** The orders bought from. */
  levels: SellLevel[];
  cost: number;
  averageBuy: number;
  /** The average when selling to buy orders. */
  sellPrice: number;
  /** The buy orders sold to. Empty when listing. */
  soldTo: [price: number, quantity: number][];
  sales: number;
  salesTax: number;
  brokerFee: number;
  profit: number;
  volume: number;
  daysToSell: number;
  competition: Competition;
}

const LONGEST_DAYS_TO_SELL = 5;
const SALES_DAYS = 3;
const SHARE_OF_SALES = 0.2;
const UNCLEAR_PRICE_RATIO = 1.5;

export function competitionOf(updated24h: number): Competition {
  if (updated24h >= 10) return 'High';
  return updated24h >= 3 ? 'Medium' : 'Low';
}

export function evaluate(
  item: ItemInfo,
  source: ItemPrices,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): Verdict {
  const cheapest = source.sell[0]?.[0];
  if (cheapest === undefined) return { kind: 'no-profit' };
  if (settings.sell === 'now') return evaluateNow(item, source.sell, cheapest, destination, settings);
  if (!destination || destination.daysSold14 < 8) return hidden('rarely-sells');

  const { soldPerDay, usualPrice } = destination;
  if (destination.nearStock > LONGEST_DAYS_TO_SELL * soldPerDay) return hidden('stock-ahead');

  const currentPrice = destination.sell[0]?.[0] ?? usualPrice;
  const sellPrice = Math.min(currentPrice, usualPrice);
  const kept = keptAfterFees(settings);
  if (sellPrice * kept <= cheapest) {
    return currentPrice * kept > cheapest ? hidden('high-price-only') : { kind: 'no-profit' };
  }
  if (usualPrice > UNCLEAR_PRICE_RATIO * destination.medianAverage) return hidden('unclear-price');

  const stockAhead = unitsUpTo(destination.sell, sellPrice);
  if (!(stockAhead + 1 <= LONGEST_DAYS_TO_SELL * soldPerDay)) return hidden('too-slow');

  // One unit is allowed even when the share of sales is smaller, because it was just shown to sell in time.
  const salesLimit = Math.max(1, Math.floor(SHARE_OF_SALES * SALES_DAYS * soldPerDay + 1e-9));
  const candidate: Candidate = {
    item,
    levels: source.sell,
    limit: Math.min(salesLimit, unitsBelow(source.sell, sellPrice * kept)),
    buyers: [],
    sellPrice,
    competition: competitionOf(destination.updated24h),
    stockAhead,
    soldPerDay,
  };
  return withMinimumReturn(candidate, settings);
}

/** The same for selling to buy orders on arrival, where how well the item sells doesn't matter. */
function evaluateNow(
  item: ItemInfo,
  levels: SellLevel[],
  cheapest: number,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): Verdict {
  const kept = keptAfterFees(settings);
  const buyers = destination?.buy.filter(([price]) => price * kept > cheapest) ?? [];
  const highest = buyers[0]?.[0];
  if (!destination || highest === undefined) return { kind: 'no-profit' };

  const listed = unitsUpTo(levels, Infinity);
  // When not even one unit can be brought, the minimums aren't to blame.
  const bringsOne = item.volume <= settings.cargoM3 && cheapest <= settings.budgetIsk;
  const canBring = (units: number) =>
    units <= listed &&
    (!bringsOne || (item.volume * units <= settings.cargoM3 && purchase(levels, units).cost <= settings.budgetIsk));
  if (!buyers.some(([, , minimum]) => canBring(minimum))) return hidden('minimum-too-high');

  const limit = unitsWorthSelling(buyers, levels, kept);
  if (limit === 0) return hidden('minimum-too-high');
  const candidate: Candidate = {
    item,
    levels,
    limit,
    buyers,
    sellPrice: highest,
    competition: competitionOf(destination.updated24h),
    stockAhead: 0,
    soldPerDay: destination.soldPerDay,
  };
  return withMinimumReturn(candidate, settings);
}

/** How many units the orders take before the next one would lose money. */
function unitsWorthSelling(buyers: BuyOrder[], levels: SellLevel[], kept: number): number {
  let units = 0;
  for (const [price, wanted, minimum] of buyers) {
    const taken = Math.min(unitsBelow(levels, price * kept) - units, wanted);
    if (taken >= minimum) units += taken;
  }
  return units;
}

function withMinimumReturn(candidate: Candidate, settings: TripSettings): Verdict {
  const limit = largestGoodQuantity(candidate, settings);
  return limit === 0 ? hidden('low-return') : { kind: 'candidate', candidate: { ...candidate, limit } };
}

/** The most units up to the quantity that can really be sold. */
export function sellable({ buyers }: Candidate, quantity: number): number {
  return buyers.length === 0 ? quantity : sellToOrders(buyers, quantity).units;
}

/** Buys from the cheapest orders up. `units` is less than the quantity when too few are listed. */
export function purchase(from: SellLevel[], quantity: number): { levels: SellLevel[]; units: number; cost: number } {
  const levels: SellLevel[] = [];
  let cost = 0;
  let left = quantity;
  for (const [price, available] of from) {
    if (left === 0) break;
    const bought = Math.min(left, available);
    levels.push([price, bought]);
    cost += price * bought;
    left -= bought;
  }
  return { levels, units: quantity - left, cost };
}

export function priceLine(candidate: Candidate, quantity: number, settings: TripSettings): Line {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new RangeError(`Quantities are whole numbers from 1, not ${quantity}`);
  }
  const { item, buyers, competition, stockAhead, soldPerDay } = candidate;
  const { levels, units, cost } = purchase(candidate.levels, quantity);
  if (units < quantity) throw new RangeError(`Only ${units} of ${quantity} ${item.name} are listed`);

  const sold = buyers.length > 0 ? sellToOrders(buyers, quantity) : null;
  if (sold && sold.units < quantity) {
    throw new RangeError(`Only ${sold.units} of ${quantity} ${item.name} can be sold`);
  }
  const sales = sold ? sold.sales : candidate.sellPrice * quantity;
  const salesTax = sales * salesTaxRate(settings.skills.accounting);
  const fee = sold ? 0 : brokerFee(sales, brokerFeeRate(settings.skills.brokerRelations, settings.standings));
  return {
    item,
    quantity,
    levels,
    cost,
    averageBuy: cost / quantity,
    sellPrice: sold ? sales / quantity : candidate.sellPrice,
    soldTo: sold ? sold.orders : [],
    sales,
    salesTax,
    brokerFee: fee,
    profit: sales - salesTax - fee - cost,
    volume: item.volume * quantity,
    daysToSell: sold ? 0 : (stockAhead + quantity) / soldPerDay,
    competition,
  };
}

export function meetsReturn(line: Line, settings: TripSettings): boolean {
  return line.profit > 0 && line.profit >= settings.minReturn * line.cost;
}

/**
 * The largest quantity up to the limit that still gives the visitor's minimum return, or 0.
 *
 * It is enough to look where the return can start to rise or fall, then search between the last
 * good point and the next bad one. Where the minimums of buy orders overlap, the answer can be a
 * little small, but it always gives the minimum return.
 */
export function largestGoodQuantity(candidate: Candidate, settings: TripSettings): number {
  const good = (quantity: number) =>
    sellable(candidate, quantity) === quantity && meetsReturn(priceLine(candidate, quantity, settings), settings);
  const { limit, buyers } = candidate;
  if (good(limit)) return limit;

  const turns = buyers.length > 0 ? buyerTurns(candidate) : listingTurns(candidate, settings);
  const points = [...new Set(turns)].filter((n) => n >= 1 && n < limit).sort((a, b) => a - b);
  const last = points.findLastIndex(good);
  if (last === -1) return 0;

  let low = points[last] ?? 0;
  let high = points[last + 1] ?? limit;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (good(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/**
 * The return rises and then falls with quantity: the 100 ISK minimum fee hurts small orders and
 * dearer levels hurt large ones.
 */
function listingTurns({ levels, sellPrice }: Candidate, { skills, standings }: TripSettings): number[] {
  const minimumFeeEnds = Math.floor(100 / (sellPrice * brokerFeeRate(skills.brokerRelations, standings)));
  const turns = [1, minimumFeeEnds, minimumFeeEnds + 1];
  let units = 0;
  for (const [, available] of levels) {
    units += available;
    turns.push(units);
  }
  return turns;
}

/**
 * The return only rises where an order's minimum is reached, and falls until the next one. If any
 * quantity is good, so is the minimum of the highest order it fills, so those are looked at too.
 */
export function buyerTurns({ buyers, limit }: Candidate): number[] {
  const turns: number[] = [];
  let units = 0;
  for (const [, wanted, minimum] of buyers) {
    turns.push(minimum);
    const taken = Math.min(limit - units, wanted);
    if (taken < minimum) continue;
    turns.push(units + minimum, units + taken);
    units += taken;
  }
  return turns;
}

/** The share of a sale left after tax and any broker fee, before the fee's minimum. */
export function keptAfterFees({ sell, skills, standings }: TripSettings): number {
  if (sell === 'now') return 1 - salesTaxRate(skills.accounting);
  return 1 - salesTaxRate(skills.accounting) - brokerFeeRate(skills.brokerRelations, standings);
}

function unitsUpTo(levels: SellLevel[], price: number): number {
  return levels.reduce((total, [level, quantity]) => (level <= price ? total + quantity : total), 0);
}

function unitsBelow(levels: SellLevel[], price: number): number {
  return levels.reduce((total, [level, quantity]) => (level < price ? total + quantity : total), 0);
}

function hidden(reason: HiddenReason): Verdict {
  return { kind: 'hidden', reason };
}
