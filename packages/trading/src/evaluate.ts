/** Whether one item is worth hauling, and why not. Sections 5.3 to 5.7 of the design. */

import { brokerFee, brokerFeeRate, salesTaxRate } from './fees.ts';
import type { Skills, Standings } from './fees.ts';
import type { ItemInfo, ItemPrices, SellLevel } from './files.ts';
import type { HubId } from './hubs.ts';

export interface TripSettings {
  from: HubId;
  to: HubId;
  cargoM3: number;
  budgetIsk: number;
  maxItems: number;
  /** Smallest acceptable profit as a fraction of cost, so 5% is 0.05. */
  minReturn: number;
  updates: 'rarely' | 'daily' | 'often';
  skills: Skills;
  /** At the destination, where the goods are listed. */
  standings: Standings;
}

export type HiddenReason =
  'rarely-sells' | 'stock-ahead' | 'high-price-only' | 'unclear-price' | 'too-slow' | 'low-return';

export type Competition = 'Low' | 'Medium' | 'High';

export interface Candidate {
  item: ItemInfo;
  /** What the source hub has on sale, cheapest first. */
  levels: SellLevel[];
  /** Most units worth bringing. */
  limit: number;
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
  sellPrice: number;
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
  return updated24h >= 5 ? 'Medium' : 'Low';
}

export function evaluate(
  item: ItemInfo,
  source: ItemPrices,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): Verdict {
  const cheapest = source.sell[0]?.[0];
  if (cheapest === undefined) return { kind: 'no-profit' };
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
    sellPrice,
    competition: competitionOf(destination.updated24h),
    stockAhead,
    soldPerDay,
  };
  const limit = largestGoodQuantity(candidate, settings);
  return limit === 0 ? hidden('low-return') : { kind: 'candidate', candidate: { ...candidate, limit } };
}

export function priceLine(candidate: Candidate, quantity: number, settings: TripSettings): Line {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new RangeError(`Quantities are whole numbers from 1, not ${quantity}`);
  }
  const { item, sellPrice, competition, stockAhead, soldPerDay } = candidate;
  const levels: SellLevel[] = [];
  let cost = 0;
  let left = quantity;
  for (const [price, available] of candidate.levels) {
    if (left === 0) break;
    const bought = Math.min(left, available);
    levels.push([price, bought]);
    cost += price * bought;
    left -= bought;
  }
  if (left > 0) throw new RangeError(`Only ${quantity - left} of ${quantity} ${item.name} are listed`);

  const sales = sellPrice * quantity;
  const salesTax = sales * salesTaxRate(settings.skills.accounting);
  const fee = brokerFee(sales, brokerFeeRate(settings.skills.brokerRelations, settings.standings));
  return {
    item,
    quantity,
    levels,
    cost,
    averageBuy: cost / quantity,
    sellPrice,
    sales,
    salesTax,
    brokerFee: fee,
    profit: sales - salesTax - fee - cost,
    volume: item.volume * quantity,
    daysToSell: (stockAhead + quantity) / soldPerDay,
    competition,
  };
}

export function meetsReturn(line: Line, settings: TripSettings): boolean {
  return line.profit > 0 && line.profit >= settings.minReturn * line.cost;
}

/**
 * The largest quantity up to the limit that still gives the visitor's minimum return, or 0.
 *
 * How far a line is above the minimum return rises and then falls with quantity: the 100 ISK
 * minimum fee hurts small orders and dearer levels hurt large ones. So it is enough to look where
 * the slope can change, then search between the last good point and the next bad one.
 */
function largestGoodQuantity(candidate: Candidate, settings: TripSettings): number {
  const good = (quantity: number) => meetsReturn(priceLine(candidate, quantity, settings), settings);
  const { limit, levels, sellPrice } = candidate;
  if (good(limit)) return limit;

  const turns = [1];
  const rate = brokerFeeRate(settings.skills.brokerRelations, settings.standings);
  const minimumFeeEnds = Math.floor(100 / (sellPrice * rate));
  turns.push(minimumFeeEnds, minimumFeeEnds + 1);
  let units = 0;
  for (const [, available] of levels) {
    units += available;
    turns.push(units);
  }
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

/** The share of a sale left after tax and broker fee, before the fee's minimum. */
export function keptAfterFees({ skills, standings }: TripSettings): number {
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
