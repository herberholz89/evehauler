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
  /** For each of those orders, how many listed units cost less than it pays after tax. */
  worthSelling: number[];
  /** The planned price, or the highest buy order. */
  sellPrice: number;
  competition: Competition;
  /** Units already on sale at or below our price. */
  stockAhead: number;
  /** Days of sales listed near the cheapest price, or 0 when selling to buy orders. */
  listedDays: number;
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
  /** As for a candidate. */
  listedDays: number;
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

/** So much is listed that an undercut item could wait a long time. */
export function isCrowded(listedDays: number): boolean {
  return listedDays > LONGEST_DAYS_TO_SELL;
}

export function evaluate(
  item: ItemInfo,
  source: ItemPrices,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): Verdict {
  const cheapest = source.sell[0]?.[0];
  if (cheapest === undefined) return { kind: 'no-profit' };
  if (settings.sell === 'now') return evaluateNow(item, source, cheapest, destination, settings);
  if (!destination || destination.daysSold14 < 8) return hidden('rarely-sells');

  const { soldPerDay, usualPrice } = destination;
  const competition = competitionOf(destination.updated24h);
  // With low competition, these are undercut no more often than the Medium items that are shown.
  if (competition !== 'Low' && destination.nearStock > LONGEST_DAYS_TO_SELL * soldPerDay) return hidden('stock-ahead');

  const currentPrice = destination.sell[0]?.[0] ?? usualPrice;
  const sellPrice = plannedPrice(destination);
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
    worthSelling: [],
    sellPrice,
    competition,
    stockAhead,
    listedDays: destination.nearStock / soldPerDay,
    soldPerDay,
  };
  return withMinimumReturn(candidate, settings);
}

/** The same for selling to buy orders on arrival, where how well the item sells doesn't matter. */
function evaluateNow(
  item: ItemInfo,
  source: ItemPrices,
  cheapest: number,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): Verdict {
  const levels = source.sell;
  const kept = keptAfterFees(settings);
  const buyers = payingOrders(source, destination, settings);
  const highest = buyers[0]?.[0];
  if (!destination || highest === undefined) return { kind: 'no-profit' };

  const listed = unitsUpTo(levels, Infinity);
  // When not even one unit can be brought, the minimums aren't to blame.
  const bringsOne = item.volume <= settings.cargoM3 && cheapest <= settings.budgetIsk;
  const canBring = (units: number) =>
    units <= listed &&
    (!bringsOne || (item.volume * units <= settings.cargoM3 && purchase(levels, units).cost <= settings.budgetIsk));
  if (!buyers.some(([, , minimum]) => canBring(minimum))) return hidden('minimum-too-high');

  const worthSelling = buyers.map(([price]) => unitsBelow(levels, price * kept));
  const limit = unitsSoldAtProfit(buyers, worthSelling, listed);
  if (limit === 0) return hidden('minimum-too-high');
  const candidate: Candidate = {
    item,
    levels,
    limit,
    buyers,
    worthSelling,
    sellPrice: highest,
    competition: competitionOf(destination.updated24h),
    stockAhead: 0,
    listedDays: 0,
    soldPerDay: destination.soldPerDay,
  };
  return withMinimumReturn(candidate, settings);
}

/** What goods are listed at: never more than usual, however high today's price is. */
export function plannedPrice({ sell, usualPrice }: ItemPrices): number {
  return Math.min(sell[0]?.[0] ?? usualPrice, usualPrice);
}

/** The buy orders that pay more than the cheapest unit costs, highest price first. */
export function payingOrders(
  source: ItemPrices,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): BuyOrder[] {
  const cheapest = source.sell[0]?.[0] ?? Infinity;
  const kept = keptAfterFees(settings);
  return destination?.buy.filter(([price]) => price * kept > cheapest) ?? [];
}

/** The highest buy order that enough units can be sold to without losing money on any. */
export function bestSale(
  source: ItemPrices,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): BuyOrder | undefined {
  const kept = keptAfterFees(settings);
  return payingOrders(source, destination, settings).find(
    (order) => unitsSoldAtProfit([order], [unitsBelow(source.sell, order[0] * kept)], Infinity) > 0,
  );
}

/** How many of the units on hand the orders take before the next one would lose money. */
function unitsSoldAtProfit(buyers: BuyOrder[], worthSelling: number[], onHand: number): number {
  let units = 0;
  for (const [i, [, wanted, minimum]] of buyers.entries()) {
    if (units === onHand) break;
    const taken = Math.min((worthSelling[i] ?? 0) - units, wanted, onHand - units);
    if (taken >= minimum) units += taken;
  }
  return units;
}

function withMinimumReturn(candidate: Candidate, settings: TripSettings): Verdict {
  const limit = largestGoodQuantity(candidate, settings);
  return limit === 0 ? hidden('low-return') : { kind: 'candidate', candidate: { ...candidate, limit } };
}

/**
 * The most units up to the quantity that can really be sold without losing money on any. With fewer
 * units than the limit, an order's minimum can be out of reach, and cheaper orders may not pay
 * enough for the units it would have taken.
 */
export function sellable({ buyers, worthSelling }: Candidate, quantity: number): number {
  return buyers.length === 0 ? quantity : unitsSoldAtProfit(buyers, worthSelling, quantity);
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
  const { item, buyers, competition, stockAhead, listedDays, soldPerDay } = candidate;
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
    listedDays,
    competition,
  };
}

export function meetsReturn(line: Line, settings: TripSettings): boolean {
  return line.profit > 0 && line.profit >= settings.minReturn * line.cost;
}

/** The largest quantity up to the limit that still gives the visitor's minimum return, or 0. */
export function largestGoodQuantity(candidate: Candidate, settings: TripSettings): number {
  const good = (quantity: number) =>
    sellable(candidate, quantity) === quantity && meetsReturn(priceLine(candidate, quantity, settings), settings);
  if (good(candidate.limit)) return candidate.limit;
  return candidate.buyers.length > 0 ? largestGoodSale(candidate, good) : largestGoodListing(candidate, settings, good);
}

/**
 * How far a line is above the minimum return rises and then falls with quantity: the 100 ISK
 * minimum fee hurts small orders and dearer levels hurt large ones. So it is enough to look where
 * the slope can change, then search between the last good point and the next bad one.
 */
function largestGoodListing(
  { limit, levels, sellPrice }: Candidate,
  { skills, standings }: TripSettings,
  good: (quantity: number) => boolean,
): number {
  const minimumFeeEnds = Math.floor(100 / (sellPrice * brokerFeeRate(skills.brokerRelations, standings)));
  const turns = [1, minimumFeeEnds, minimumFeeEnds + 1];
  let units = 0;
  for (const [, available] of levels) {
    units += available;
    turns.push(units);
  }
  const points = [...new Set(turns)].filter((n) => n >= 1 && n < limit).sort((a, b) => a - b);
  const last = points.findLastIndex(good);
  return last === -1 ? 0 : lastGood(points[last] ?? 0, points[last + 1] ?? limit, good);
}

/** How many sets of buy orders are tried, so that a strange market can't keep the visitor waiting. */
const MOST_ORDER_SETS = 200;

/**
 * While the same orders are sold to, the return only falls with quantity. So this takes the largest
 * quantity, lowers it until the last order is at its minimum, and goes on to the next set of orders
 * if even that isn't good.
 */
function largestGoodSale(candidate: Candidate, good: (quantity: number) => boolean): number {
  // If any quantity is good, so is the minimum of the highest order it fills.
  const { buyers, limit } = candidate;
  const minimums = buyers.map(([, , minimum]) => minimum).filter((minimum) => minimum <= limit);
  const fallback = Math.max(0, ...minimums.filter(good));
  let quantity = limit;
  for (let sets = 0; sets < MOST_ORDER_SETS && quantity > fallback; sets++) {
    if (good(quantity)) return quantity;
    const least = leastFromSameOrders(buyers, quantity);
    if (good(least)) return lastGood(least, quantity, good);
    quantity = sellable(candidate, least - 1);
  }
  return fallback;
}

/** The smallest quantity that is sold to the same orders as this one. */
function leastFromSameOrders(buyers: BuyOrder[], quantity: number): number {
  let units = 0;
  let least = 0;
  for (const [, wanted, minimum] of buyers) {
    const taken = Math.min(quantity - units, wanted);
    if (taken < minimum) continue;
    least = units + minimum;
    units += taken;
  }
  return least;
}

/** Searches between a good quantity and a larger bad one. */
function lastGood(low: number, high: number, good: (quantity: number) => boolean): number {
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (good(middle)) low = middle;
    else high = middle;
  }
  return low;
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
