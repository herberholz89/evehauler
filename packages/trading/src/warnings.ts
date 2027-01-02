/** Warns about loads that lean on one thing or could sell slowly. Section 5.8 of the design. */

import { isCrowded } from './evaluate.ts';
import type { Line } from './evaluate.ts';
import type { Trip } from './plan.ts';

/** Shares are fractions of the money spent, or of the load's profit. */
export type TripWarning =
  | { kind: 'one-item'; typeId: number; name: string; share: number }
  | { kind: 'few-buyers'; orders: 1 | 2; typeIds: number[]; share: number }
  /** The items with a lot of stock listed already, those with the most days of sales first. */
  | { kind: 'stock-listed'; items: { typeId: number; name: string; days: number }[] };

const LARGEST_SHARE = 0.4;

export function tripWarnings(trip: Trip): TripWarning[] {
  const warnings: TripWarning[] = [];

  const dearest = [...trip.load].sort((a, b) => b.cost - a.cost)[0];
  if (dearest && isTooLarge(dearest.cost / trip.cost)) {
    const { typeId, name } = dearest.item;
    warnings.push({ kind: 'one-item', typeId, name, share: dearest.cost / trip.cost });
  }

  // A load that is listed has no buy orders, so there are none.
  const orders = trip.load.flatMap(orderProfits).sort((a, b) => b.profit - a.profit);
  for (const count of [1, 2] as const) {
    const biggest = orders.slice(0, count);
    const share = biggest.reduce((sum, { profit }) => sum + profit, 0) / trip.profit;
    if (!isTooLarge(share)) continue;
    warnings.push({ kind: 'few-buyers', orders: count, typeIds: biggest.map(({ typeId }) => typeId), share });
    break;
  }

  const crowded = trip.load
    .filter(({ listedDays }) => isCrowded(listedDays))
    .sort((a, b) => b.listedDays - a.listedDays)
    .map(({ item: { typeId, name }, listedDays }) => ({ typeId, name, days: listedDays }));
  if (crowded.length > 0) warnings.push({ kind: 'stock-listed', items: crowded });

  return warnings;
}

/** What each buy order earns over the line's average buy price. */
function orderProfits({ item, soldTo, sales, salesTax, averageBuy }: Line): { typeId: number; profit: number }[] {
  const kept = 1 - salesTax / sales;
  return soldTo.map(([price, units]) => ({
    typeId: item.typeId,
    profit: units * (price * kept - averageBuy),
  }));
}

/** Ignores rounding noise, so exactly 40% is not over it. */
function isTooLarge(share: number): boolean {
  return share > LARGEST_SHARE + 1e-9;
}
