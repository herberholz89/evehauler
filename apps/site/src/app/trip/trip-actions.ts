import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import type { HubFile, Line, TripSettings } from '@evehauler/trading';
import { SettingsService } from '../settings/settings.service';
import { canHide, columnsFor } from './trip-columns';
import type { ColumnId } from './trip-columns';
import { csvName, shoppingList, tripCsv } from './trip-export';

type Copy = 'list' | 'link';

const COPIED: Record<Copy, string> = { list: 'Shopping list copied', link: 'Link copied' };
/** Tells spreadsheet programs that a file is UTF-8. Without it, some show m³ as mÂ³. */
const BYTE_ORDER_MARK = '\uFEFF';
/** Some browsers still read the file for a moment after the click. */
const RELEASE_AFTER_MS = 10_000;

@Component({
  selector: 'app-trip-actions',
  template: `
    <div class="actions">
      <button type="button" (click)="copy('list')">Copy shopping list</button>
      <button type="button" (click)="copy('link')">Copy link</button>
      <button type="button" (click)="download()">Download CSV</button>
      <!-- Always here, because screen readers only read out changes to what they already know. -->
      <p aria-live="polite" aria-atomic="true">{{ message() }}</p>
    </div>

    @if (refusedText(); as text) {
      <div class="field refused">
        <label for="copy-text">Copy this text</label>
        <textarea #box id="copy-text" readonly rows="5" [value]="text" (focus)="box.select()"></textarea>
      </div>
    }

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
export class TripActions {
  readonly lines = input.required<Line[]>();
  /** The full address of this plan. */
  readonly link = input.required<string>();
  readonly source = input.required<HubFile>();
  readonly destination = input.required<HubFile>();
  readonly settings = input.required<TripSettings>();

  readonly #service = inject(SettingsService);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');

  protected readonly choices = computed(() => columnsFor(this.settings().sell).filter(({ id }) => canHide(id)));
  protected readonly hidden = computed(() => this.#service.settings().hiddenColumns);

  protected readonly texts = computed<Record<Copy, string>>(() => ({
    list: shoppingList(this.lines()),
    link: this.link(),
  }));
  /** What was copied last. It goes away with the plan it was about. */
  protected readonly message = linkedSignal({
    source: computed(() => Object.values(this.texts()).join('\n')),
    computation: () => '',
  });
  /** What the browser refused to copy. Its text is always for the plan on screen. */
  readonly #refused = signal<Copy | null>(null);
  protected readonly refusedText = computed(() => {
    const copy = this.#refused();
    return copy && this.texts()[copy];
  });

  constructor() {
    // New text in the box loses the selection, so a visitor who is about to copy it gets it back.
    afterRenderEffect(() => {
      this.refusedText();
      const box = this.box()?.nativeElement;
      if (box && box === document.activeElement) box.select();
    });
  }

  protected async copy(copy: Copy): Promise<void> {
    try {
      // Missing altogether on pages without HTTPS, which ends up below as well.
      await navigator.clipboard.writeText(this.texts()[copy]);
      this.#refused.set(null);
      // Screen readers ignore the same text twice, so every other time it ends in a space that can't be seen.
      this.message.update((old) => (old === COPIED[copy] ? `${old}\u00A0` : COPIED[copy]));
    } catch {
      if (this.#destroyRef.destroyed) return;
      this.message.set('');
      this.#refused.set(copy);
      // The keys for copying work only from inside the box.
      afterNextRender(() => this.box()?.nativeElement.focus(), { injector: this.#injector });
    }
  }

  protected download(): void {
    const csv = tripCsv(this.lines(), this.destination());
    const address = URL.createObjectURL(new Blob([BYTE_ORDER_MARK, csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = address;
    link.download = csvName(this.source(), this.destination());
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), RELEASE_AFTER_MS);
  }

  protected show(column: ColumnId, event: Event): void {
    this.#service.showColumn(column, (event.target as HTMLInputElement).checked);
  }
}
