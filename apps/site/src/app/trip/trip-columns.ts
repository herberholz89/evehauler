/** The columns of a table of trades. */

import type { Competition, HubFile, Line, TripSettings } from '@evehauler/trading';

export type ColumnId = 'name' | 'quantity' | 'buy' | 'sell' | 'volume' | 'stock' | 'competition' | 'profit';

export interface Column {
  id: ColumnId;
  name: string;
  isNumber: boolean;
  /** What the column sorts by. */
  value(line: Line, destination: HubFile): number | string;
}

const COMPETITION: Record<Competition, number> = { Low: 0, Medium: 1, High: 2 };

export const COLUMNS: Column[] = [
  { id: 'name', name: 'Item', isNumber: false, value: (line) => line.item.name },
  { id: 'quantity', name: 'Quantity', isNumber: true, value: (line) => line.quantity },
  { id: 'buy', name: 'Buy at', isNumber: true, value: (line) => line.averageBuy },
  { id: 'sell', name: 'Sell at', isNumber: true, value: (line) => line.sellPrice },
  { id: 'volume', name: 'm³', isNumber: true, value: (line) => line.volume },
  {
    id: 'stock',
    name: 'Stock there',
    isNumber: true,
    value: (line, destination) => destination.items[line.item.typeId]?.fairStock ?? 0,
  },
  { id: 'competition', name: 'Competition', isNumber: false, value: (line) => COMPETITION[line.competition] },
  { id: 'profit', name: 'Profit', isNumber: true, value: (line) => line.profit },
];

/** Nobody can undercut a sale to a buy order, so competition is only for listing. */
export function columnsFor(sell: TripSettings['sell']): Column[] {
  return COLUMNS.filter(({ id }) => id !== 'competition' || sell === 'list');
}

/** The item and its profit always show. */
export function canHide(id: ColumnId): boolean {
  return id !== 'name' && id !== 'profit';
}
