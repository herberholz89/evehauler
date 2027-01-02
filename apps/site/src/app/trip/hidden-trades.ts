import { Component, computed, input, signal } from '@angular/core';
import type { HiddenReason, HubFile, ItemInfo, Trip, TripSettings } from '@evehauler/trading';
import { formatNumber } from '../settings/amount';
import { hiddenDetail, hiddenText } from './trip-advice';

const REASONS: HiddenReason[] = [
  'rarely-sells',
  'stock-ahead',
  'high-price-only',
  'unclear-price',
  'too-slow',
  'low-return',
  'minimum-too-high',
];
/** One reason can hide thousands of items. */
const MOST_SHOWN = 50;

/** Keep this on the page when nothing is hidden, so that it remembers which lists are open. */
@Component({
  selector: 'app-hidden-trades',
  template: `
    @if (total() > 0) {
      <section class="hidden-trades">
        <h3>{{ number(total()) }} hidden</h3>
        <ul>
          @for (group of groups(); track group.reason) {
            <li>
              <details [open]="open().has(group.reason)" (toggle)="toggle(group.reason, $event)">
                <summary>{{ number(group.count) }} {{ group.text }}</summary>
                @if (open().has(group.reason)) {
                  <ul class="hidden-items">
                    @for (item of group.items; track item.typeId) {
                      <li>
                        <strong>{{ item.name }}</strong>&ngsp;<span>{{ item.detail }}</span>
                      </li>
                    }
                  </ul>
                  @if (group.count > group.items.length) {
                    <p class="hint">and {{ number(group.count - group.items.length) }} more</p>
                  }
                }
              </details>
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class HiddenTrades {
  readonly trip = input.required<Trip>();
  readonly source = input.required<HubFile>();
  readonly destination = input.required<HubFile>();
  readonly settings = input.required<TripSettings>();

  protected readonly open = signal<ReadonlySet<HiddenReason>>(new Set());
  protected readonly number = formatNumber;

  protected readonly total = computed(() =>
    REASONS.reduce((total, reason) => total + this.trip().hidden[reason].length, 0),
  );

  protected readonly groups = computed(() => {
    const { hidden } = this.trip();
    return REASONS.filter((reason) => hidden[reason].length > 0).map((reason) => ({
      reason,
      text: hiddenText(reason),
      count: hidden[reason].length,
      items: this.open().has(reason) ? this.#biggestSellers(reason, hidden[reason]) : [],
    }));
  });

  protected toggle(reason: HiddenReason, event: Event): void {
    const isOpen = (event.target as HTMLDetailsElement).open;
    if (isOpen === this.open().has(reason)) return;
    this.open.update((open) => {
      const next = new Set(open);
      if (isOpen) next.add(reason);
      else next.delete(reason);
      return next;
    });
  }

  #biggestSellers(reason: HiddenReason, items: ItemInfo[]) {
    const source = this.source().items;
    const destination = this.destination().items;
    return items
      .map((item) => {
        const there = destination[item.typeId];
        return { item, iskPerDay: there ? there.soldPerDay * there.usualPrice : 0 };
      })
      .sort((a, b) => b.iskPerDay - a.iskPerDay || a.item.typeId - b.item.typeId)
      .slice(0, MOST_SHOWN)
      .flatMap(({ item: { typeId, name } }) => {
        const here = source[typeId];
        return here ? [{ typeId, name, detail: hiddenDetail(reason, here, destination[typeId], this.settings()) }] : [];
      });
  }
}
