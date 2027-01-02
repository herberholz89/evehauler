/** The load as text to take elsewhere: a shopping list for the game, and a CSV for a spreadsheet. */

import type { HubFile, Line } from '@evehauler/trading';
import { formatPlain } from '../settings/amount';
import { COLUMNS } from './trip-columns';
import type { Column } from './trip-columns';

/** The game's multibuy window reads a name, a tab and a quantity from each line. */
export function shoppingList(lines: Line[]): string {
  return lines.map(({ item, quantity }) => `${item.name}\t${quantity}`).join('\n');
}

/** Every column, whatever is hidden on screen. */
export function tripCsv(lines: Line[], destination: HubFile): string {
  const rows = [
    [...COLUMNS.map(({ name }) => name), 'Cost'],
    ...lines.map((line) => [...COLUMNS.map((column) => cell(column, line, destination)), csvNumber(line.cost)]),
  ];
  return rows.map((row) => `${row.map(quoted).join(',')}\r\n`).join('');
}

/** Named after the older prices, in UTC and without colons, which file names can't have everywhere. */
export function csvName(source: HubFile, destination: HubFile): string {
  const older = Math.min(Date.parse(source.dataTime), Date.parse(destination.dataTime));
  const time = new Date(older).toISOString().slice(0, 16).replace(':', '-');
  return `${source.hub}-to-${destination.hub}-${time}.csv`;
}

function cell(column: Column, line: Line, destination: HubFile): string {
  // Its value is only for sorting. Empty for a sale to buy orders, which nobody can undercut.
  if (column.id === 'competition') return line.soldTo.length > 0 ? '' : line.competition;
  const value = column.value(line, destination);
  return typeof value === 'number' ? csvNumber(value) : value;
}

/** Adding and multiplying decimals leaves tiny errors, such as 52.730000000000004. 14 digits are enough to drop them. */
function csvNumber(value: number): string {
  return formatPlain(Number(value.toPrecision(14)));
}

function quoted(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
