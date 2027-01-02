import { Component, computed, inject, input } from '@angular/core';
import type { TripSettings } from '@evehauler/trading';
import { SettingsService } from '../settings/settings.service';
import { canHide, columnsFor } from './trip-columns';
import type { ColumnId } from './trip-columns';

/** Chooses the columns of every table of trades on the page. */
@Component({
  selector: 'app-column-choices',
  template: `
    <details class="column-choices">
      <summary>Columns</summary>
      <fieldset>
        <legend class="unseen">Columns to show</legend>
        @for (column of choices(); track column.id) {
          <label>
            <input type="checkbox" [checked]="!hidden().includes(column.id)" (change)="show(column.id, $event)" />
            {{ column.name }}
          </label>
        }
      </fieldset>
    </details>
  `,
})
export class ColumnChoices {
  readonly sell = input.required<TripSettings['sell']>();

  readonly #service = inject(SettingsService);
  protected readonly choices = computed(() => columnsFor(this.sell()).filter(({ id }) => canHide(id)));
  protected readonly hidden = computed(() => this.#service.settings().hiddenColumns);

  protected show(column: ColumnId, event: Event): void {
    this.#service.showColumn(column, (event.target as HTMLInputElement).checked);
  }
}
