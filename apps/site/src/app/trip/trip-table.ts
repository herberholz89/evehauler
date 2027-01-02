import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import type { HubFile, Line, TripSettings } from '@evehauler/trading';
import { formatIsk, formatNumber } from '../settings/amount';
import { ItemPanel } from './item-panel';
import { focusNear } from './left-out-list';
import { COLUMNS, columnsFor } from './trip-columns';
import type { Column, ColumnId } from './trip-columns';

interface Sort {
  column: ColumnId;
  up: boolean;
}

const BY_PROFIT: Sort = { column: 'profit', up: false };
/** How many of the trades left out are shown until the visitor asks for the rest. */
const FIRST_ROWS = 20;

@Component({
  selector: 'app-trip-table',
  imports: [ItemPanel],
  template: `
    <div class="field sort-by">
      <label [attr.for]="id() + '-sort'">Sort by</label>
      <select [id]="id() + '-sort'" (change)="choose($event)">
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
      <caption class="unseen" [textContent]="name()"></caption>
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
          @if (hasReasons()) {
            <th scope="col" role="columnheader">Why not loaded</th>
          }
          @if (canLeaveOut()) {
            <th scope="col" role="columnheader"><span class="unseen">Leave out</span></th>
          }
        </tr>
      </thead>
      <tbody role="rowgroup">
        @for (line of shown(); track line.item.typeId) {
          @let id = line.item.typeId;
          @let panelId = this.id() + '-' + id;
          <tr role="row" class="item" [class.open]="open().has(id)">
            <th scope="row" role="rowheader">
              <button
                type="button"
                class="item-name"
                [attr.aria-expanded]="open().has(id)"
                [attr.aria-controls]="open().has(id) ? panelId : null"
                (click)="toggle(id)"
              >
                @if (colours().size > 0) {
                  <span [class]="'square hold-' + (colours().get(id) ?? 'small')" aria-hidden="true"></span>
                }
                {{ line.item.name }}
              </button>
            </th>
            @for (column of amounts(); track column.id) {
              <td
                role="cell"
                [class.number]="column.isNumber"
                [class.profit]="column.id === 'profit'"
                [attr.data-label]="column.name"
              >
                {{ cell(column, line) }}
              </td>
            }
            @if (hasReasons()) {
              <td role="cell" class="reason" data-label="Why not loaded">{{ reasons().get(id) }}</td>
            }
            @if (canLeaveOut()) {
              <td role="cell" class="leave-out">
                <button
                  type="button"
                  class="link-button"
                  [attr.aria-label]="'Leave out ' + line.item.name"
                  (click)="leave(id)"
                >
                  Leave out
                </button>
              </td>
            }
          </tr>
          @if (open().has(id)) {
            <tr role="row" class="panel-row" [id]="panelId">
              <td role="cell" [attr.colspan]="columns().length + (hasReasons() ? 1 : 0) + (canLeaveOut() ? 1 : 0)">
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
    @if (shown().length < rows().length) {
      <button type="button" class="show-all" (click)="showAll()">Show all {{ number(rows().length) }}</button>
    }
  `,
})
export class TripTable {
  /** The table's caption. Two tables on a page need different names. */
  readonly name = input.required<string>();
  readonly lines = input.required<Line[]>();
  /** Why each item was left out, by type ID. Empty for the load. */
  readonly reasons = input.required<Map<number, string>>();
  /** The colour of each item's box in the cargo hold, by type ID. Empty for other trades. */
  readonly colours = input.required<Map<number, number>>();
  readonly source = input.required<HubFile>();
  readonly destination = input.required<HubFile>();
  readonly settings = input.required<TripSettings>();
  readonly hiddenColumns = input.required<ColumnId[]>();
  /** Only for the load, as the other trades aren't in the plan. */
  readonly canLeaveOut = input(false);
  /** Gives the type ID. */
  readonly leaveOut = output<number>();

  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #injector = inject(Injector);

  protected readonly id = computed(() => this.name().toLowerCase().replaceAll(' ', '-'));
  protected readonly hasReasons = computed(() => this.reasons().size > 0);

  protected readonly columns = computed(() =>
    columnsFor(this.settings().sell).filter(({ id }) => !this.hiddenColumns().includes(id)),
  );
  /** Every column after the item's name, which has a button. */
  protected readonly amounts = computed(() => this.columns().filter(({ id }) => id !== 'name'));
  readonly #chosenSort = signal<Sort>(BY_PROFIT);
  /** A choice by a column that isn't shown is kept until the column is back. */
  protected readonly sort = computed(() => {
    const chosen = this.#chosenSort();
    return this.columns().some(({ id }) => id === chosen.column) ? chosen : BY_PROFIT;
  });

  protected readonly rows = computed(() => {
    const destination = this.destination();
    const { column, up } = this.sort();
    const value = COLUMNS.find(({ id }) => id === column)?.value ?? (() => 0);
    return [...this.lines()].sort(
      (a, b) => (up ? 1 : -1) * compare(value(a, destination), value(b, destination)) || a.item.typeId - b.item.typeId,
    );
  });
  readonly #showsAll = signal(false);
  /** A load is always shown whole. */
  protected readonly shown = computed(() =>
    this.hasReasons() && !this.#showsAll() ? this.rows().slice(0, FIRST_ROWS) : this.rows(),
  );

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

  protected leave(typeId: number): void {
    const place = this.shown().findIndex(({ item }) => item.typeId === typeId);
    this.leaveOut.emit(typeId);
    focusNear(this.#element, '.leave-out button', place, this.#injector);
  }

  /** Opens an item, or keeps it open, and takes the visitor to it. */
  reveal(typeId: number): void {
    this.open.update((open) => new Set(open).add(typeId));
    afterNextRender(
      () => {
        const row = this.shown().findIndex(({ item }) => item.typeId === typeId);
        const button = this.#element.querySelectorAll<HTMLElement>('.item-name')[row];
        const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
        button?.focus({ preventScroll: true });
        button?.scrollIntoView({ block: 'start', behavior });
      },
      { injector: this.#injector },
    );
  }

  /** The button goes away, so the focus moves to the first row it added. */
  protected showAll(): void {
    this.#showsAll.set(true);
    afterNextRender(() => this.#element.querySelectorAll<HTMLElement>('.item-name')[FIRST_ROWS]?.focus(), {
      injector: this.#injector,
    });
  }

  protected cell(column: Column, line: Line): string {
    if (column.id === 'competition') return line.competition;
    const value = Number(column.value(line, this.destination()));
    return column.id === 'buy' || column.id === 'sell' || column.id === 'profit'
      ? formatIsk(value)
      : formatNumber(value);
  }

  /** Names start from A and numbers from the highest. Choosing the same column again turns it round. */
  protected sortBy(column: ColumnId): void {
    const sort = this.sort();
    this.#chosenSort.set({ column, up: sort.column === column ? !sort.up : column === 'name' });
  }

  protected choose(event: Event): void {
    const [column, direction] = (event.target as HTMLSelectElement).value.split('-');
    this.#chosenSort.set({ column: column as ColumnId, up: direction === 'up' });
  }

  protected isSorted(column: ColumnId, up: boolean): boolean {
    return this.sort().column === column && this.sort().up === up;
  }

  protected readonly number = formatNumber;
}

function compare(a: number | string, b: number | string): number {
  return typeof a === 'string' ? a.localeCompare(String(b), 'en') : a - Number(b);
}
