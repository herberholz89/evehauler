/** Selling straight into buy orders. Section 5.4 of the design. */

import type { BuyOrder } from './files.ts';

export interface Sold {
  /** What each order takes, highest price first. */
  orders: [price: number, quantity: number][];
  /** Less than the quantity offered when no order will take the rest. */
  units: number;
  sales: number;
}

/** Fills orders from the highest price down, skipping any with too few units left for its minimum. */
export function sellToOrders(buy: BuyOrder[], quantity: number): Sold {
  const orders: Sold['orders'] = [];
  let units = 0;
  let sales = 0;
  for (const [price, wanted, minimum] of buy) {
    if (units === quantity) break;
    const taken = Math.min(quantity - units, wanted);
    if (taken < minimum) continue;
    orders.push([price, taken]);
    units += taken;
    sales += price * taken;
  }
  return { orders, units, sales };
}
