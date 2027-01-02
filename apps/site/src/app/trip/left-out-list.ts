import { afterNextRender, Component, ElementRef, inject, Injector, input, output } from '@angular/core';
import type { ItemInfo } from '@evehauler/trading';
import { formatNumber } from '../settings/amount';

/** The items left out of the plan, so that none of them is forgotten. */
@Component({
  selector: 'app-left-out-list',
  template: `
    <section class="left-out">
      <h3>Left out of this plan ({{ number(items().length) }})</h3>
      <ul>
        @for (item of items(); track item.typeId) {
          <li>
            <strong>{{ item.name }}</strong>
            <button
              type="button"
              class="link-button"
              [attr.aria-label]="'Put back ' + item.name"
              (click)="putOneBack(item.typeId)"
            >
              Put back
            </button>
          </li>
        }
      </ul>
      @if (items().length > 1) {
        <button type="button" class="show-all" (click)="putBack.emit(ids())">Put all back</button>
      }
    </section>
  `,
})
export class LeftOutList {
  readonly items = input.required<ItemInfo[]>();
  readonly putBack = output<number[]>();
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #injector = inject(Injector);
  protected readonly number = formatNumber;

  protected ids(): number[] {
    return this.items().map(({ typeId }) => typeId);
  }

  protected putOneBack(typeId: number): void {
    const place = this.ids().indexOf(typeId);
    this.putBack.emit([typeId]);
    focusNear(this.#element, 'li button', place, this.#injector);
  }
}

/** Once a row is gone, moves the focus to the button that took its place, or to the last one. */
export function focusNear(element: HTMLElement, selector: string, place: number, injector: Injector): void {
  afterNextRender(
    {
      // Before the page's own check, which reads where the focus is.
      write: () => {
        const buttons = element.querySelectorAll<HTMLElement>(selector);
        buttons[Math.min(place, buttons.length - 1)]?.focus({ preventScroll: true });
      },
    },
    { injector },
  );
}
