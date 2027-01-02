/** Warns about loads that lean on one thing or could sell slowly. Section 5.8 of the design. */

import { isCrowded } from './evaluate.ts';
import type { Line } from './evaluate.ts';
import type { Trip } from './plan.ts';

/** Shares are fractions of the money spent, or of the load's profit. */
export type TripWarning =
  | { kind: 'one-item'; name: string; share: number }
  | { kind: 'few-buyers'; orders: 1 | 2; share: number }
  /** How many items have a lot of stock listed already, and the one with the most days of sales. */
  | { kind: 'stock-listed'; items: number; name: string; days: number };

const LARGEST_SHARE = 0.4;

export function tripWarnings(trip: Trip): TripWarning[] {
  const warnings: TripWarning[] = [];

  const dearest = [...trip.load].sort((a, b) => b.cost - a.cost)[0];
  if (dearest && isTooLarge(dearest.cost / trip.cost)) {
    warnings.push({ kind: 'one-item', name: dearest.item.name, share: dearest.cost / trip.cost });
  }

  // A load that is listed has no buy orders, so both are 0.
  const [best = 0, next = 0] = trip.load.flatMap(orderProfits).sort((a, b) => b - a);
  if (isTooLarge(best / trip.profit)) {
    warnings.push({ kind: 'few-buyers', orders: 1, share: best / trip.profit });
  } else if (isTooLarge((best + next) / trip.profit)) {
    warnings.push({ kind: 'few-buyers', orders: 2, share: (best + next) / trip.profit });
  }

  const crowded = trip.load.filter(({ listedDays }) => isCrowded(listedDays));
  const [most] = [...crowded].sort((a, b) => b.listedDays - a.listedDays);
  if (most) {
    warnings.push({ kind: 'stock-listed', items: crowded.length, name: most.item.name, days: most.listedDays });
  }

  return warnings;
}

/** What each buy order earns over the line's average buy price. */
function orderProfits({ soldTo, sales, salesTax, averageBuy }: Line): number[] {
  const kept = 1 - salesTax / sales;
  return soldTo.map(([price, units]) => units * (price * kept - averageBuy));
}

/** Ignores rounding noise, so exactly 40% is not over it. */
function isTooLarge(share: number): boolean {
  return share > LARGEST_SHARE + 1e-9;
}
