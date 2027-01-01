import { Component, computed, input, linkedSignal, signal } from '@angular/core';
import type { Competition, HubFile, Line, Trip, TripSettings } from '@evehauler/trading';
import { formatIsk, formatNumber } from '../settings/amount';
import { ItemPanel } from './item-panel';

type Column = 'name' | 'quantity' | 'buy' | 'sell' | 'volume' | 'stock' | 'competition' | 'profit';
interface Sort {
  column: Column;
  up: boolean;
}
interface Row {
  line: Line;
  stock: number;
}

const BY_PROFIT: Sort = { column: 'profit', up: false };
const COLUMNS: { id: Column; name: string; isNumber: boolean }[] = [
  { id: 'name', name: 'Item', isNumber: false },
  { id: 'quantity', name: 'Quantity', isNumber: true },
  { id: 'buy', name: 'Buy at', isNumber: true },
  { id: 'sell', name: 'Sell at', isNumber: true },
  { id: 'volume', name: 'm³', isNumber: true },
  { id: 'stock', name: 'Stock there', isNumber: true },
  { id: 'competition', name: 'Competition', isNumber: false },
  { id: 'profit', name: 'Profit', isNumber: true },
];
const COMPETITION: Record<Competition, number> = { Low: 0, Medium: 1, High: 2 };
const VALUE: Record<Column, (row: Row) => number | string> = {
  name: ({ line }) => line.item.name,
  quantity: ({ line }) => line.quantity,
  buy: ({ line }) => line.averageBuy,
  sell: ({ line }) => line.sellPrice,
  volume: ({ line }) => line.volume,
  stock: ({ stock }) => stock,
  competition: ({ line }) => COMPETITION[line.competition],
  profit: ({ line }) => line.profit,
};

@Component({
  selector: 'app-trip-table',
  imports: [ItemPanel],
  template: `
    <div class="field sort-by">
      <label for="sort-by">Sort by</label>
      <select id="sort-by" (change)="choose($event)">
        @for (column of columns(); track column.id) {
          <option [value]="column.id + '-down'" [selected]="isSorted(column.id, false)">
            {{ column.name }}, {{ column.id === 'name' ? 'Z to A' : 'highest first' }}
          </option>
          <option [value]="column.id + '-up'" [selected]="isSorted(column.id, true)">
            {{ column.name }}, {{ column.id === 'name' ? 'A to Z' : 'lowest first' }}
          </option>
        }
      </select>
    </div>

    <!-- The roles keep it a table for screen readers when phones show it as cards. -->
    <table class="load" role="table">
      <caption class="unseen">
        The load
      </caption>
      <thead role="rowgroup">
        <tr role="row">
          @for (column of columns(); track column.id) {
            <th
              scope="col"
              role="columnheader"
              [class.number]="column.isNumber"
              [attr.aria-sort]="sort().column === column.id ? (sort().up ? 'ascending' : 'descending') : null"
            >
              <button type="button" (click)="sortBy(column.id)">{{ column.name }}</button>
            </th>
          }
        </tr>
      </thead>
      <tbody role="rowgroup">
        @for (row of rows(); track row.line.item.typeId) {
          @let line = row.line;
          @let id = line.item.typeId;
          <tr role="row" class="item" [class.open]="open().has(id)">
            <th scope="row" role="rowheader">
              <button
                type="button"
                class="item-name"
                [attr.aria-expanded]="open().has(id)"
                [attr.aria-controls]="open().has(id) ? 'panel-' + id : null"
                (click)="toggle(id)"
              >
                {{ line.item.name }}
              </button>
            </th>
            <td role="cell" class="number" data-label="Quantity">{{ number(line.quantity) }}</td>
            <td role="cell" class="number" data-label="Buy at">{{ isk(line.averageBuy) }}</td>
            <td role="cell" class="number" data-label="Sell at">{{ isk(line.sellPrice) }}</td>
            <td role="cell" class="number" data-label="m³">{{ number(line.volume) }}</td>
            <td role="cell" class="number" data-label="Stock there">{{ number(row.stock) }}</td>
            @if (settings().sell === 'list') {
              <td role="cell" data-label="Competition">{{ line.competition }}</td>
            }
            <td role="cell" class="number profit" data-label="Profit">{{ isk(line.profit) }}</td>
          </tr>
          @if (open().has(id)) {
            <tr role="row" class="panel-row" [id]="'panel-' + id">
              <td role="cell" [attr.colspan]="columns().length">
                <app-item-panel
                  [line]="line"
                  [source]="source()"
                  [destination]="destination()"
                  [settings]="settings()"
                />
              </td>
            </tr>
          }
        }
      </tbody>
    </table>
  `,
})
export class TripTable {
  readonly trip = input.required<Trip>();
  readonly source = input.required<HubFile>();
  readonly destination = input.required<HubFile>();
  readonly settings = input.required<TripSettings>();

  /** Nobody can undercut a sale to a buy order, so competition is only for listing. */
  protected readonly columns = computed(() =>
    COLUMNS.filter(({ id }) => id !== 'competition' || this.settings().sell === 'list'),
  );
  readonly #chosenSort = signal<Sort>(BY_PROFIT);
  /** A choice by a column that isn't shown is kept until the column is back. */
  protected readonly sort = computed(() => {
    const chosen = this.#chosenSort();
    return this.columns().some(({ id }) => id === chosen.column) ? chosen : BY_PROFIT;
  });

  protected readonly rows = computed(() => {
    const items = this.destination().items;
    const rows = this.trip().load.map((line): Row => ({ line, stock: items[line.item.typeId]?.fairStock ?? 0 }));
    const { column, up } = this.sort();
    const value = VALUE[column];
    return rows.sort((a, b) => (up ? 1 : -1) * compare(value(a), value(b)) || a.line.item.typeId - b.line.item.typeId);
  });

  /** Items stay open while the plan changes around them, but not on a new route. */
  protected readonly open = linkedSignal<string, ReadonlySet<number>>({
    // Computed, so that new prices for the same route don't count as a change.
    source: computed(() => `${this.source().hub}-${this.destination().hub}`),
    computation: () => new Set(),
  });

  protected toggle(id: number): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Names start from A and numbers from the highest. Choosing the same column again turns it round. */
  protected sortBy(column: Column): void {
    const sort = this.sort();
    this.#chosenSort.set({ column, up: sort.column === column ? !sort.up : column === 'name' });
  }

  protected choose(event: Event): void {
    const [column, direction] = (event.target as HTMLSelectElement).value.split('-');
    this.#chosenSort.set({ column: column as Column, up: direction === 'up' });
  }

  protected isSorted(column: Column, up: boolean): boolean {
    return this.sort().column === column && this.sort().up === up;
  }

  protected readonly number = formatNumber;
  protected readonly isk = formatIsk;
}

function compare(a: number | string, b: number | string): number {
  return typeof a === 'string' ? a.localeCompare(String(b), 'en') : a - Number(b);
}
