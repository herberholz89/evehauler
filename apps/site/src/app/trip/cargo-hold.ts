import { Component, computed, input, output } from '@angular/core';
import type { Line } from '@evehauler/trading';
import { formatNumber } from '../settings/amount';

interface HoldLayout {
  boxes: { line: Line; colour: number }[];
  /** The items too many to have a box each. */
  small: { count: number; volume: number } | null;
  free: number;
}

const MOST_BOXES = 20;
/** One class each in styles.css, from `hold-0`. */
const COLOURS = 12;
/** The share of the cargo space that gives a box room for its text. */
const TEXT_SHARE = 0.08;

/** Largest first. With too many items, the smallest share the last box. */
export function holdLayout(lines: Line[], cargoM3: number): HoldLayout {
  const sorted = [...lines].sort((a, b) => b.volume - a.volume || a.item.typeId - b.item.typeId);
  const own = sorted.length > MOST_BOXES ? MOST_BOXES - 1 : sorted.length;
  const rest = sorted.slice(own);
  return {
    boxes: sorted.slice(0, own).map((line, i) => ({ line, colour: i % COLOURS })),
    small: rest.length > 0 ? { count: rest.length, volume: volumeOf(rest) } : null,
    free: Math.max(0, cargoM3 - volumeOf(sorted)),
  };
}

function volumeOf(lines: Line[]): number {
  return lines.reduce((sum, { volume }) => sum + volume, 0);
}

@Component({
  selector: 'app-cargo-hold',
  template: `
    <div class="hold" role="group" aria-label="Cargo hold" [style.--parts]="parts()">
      @for (box of layout().boxes; track box.line.item.typeId) {
        @let volume = number(box.line.volume) + ' m³';
        @let name = box.line.item.name + ', ' + volume;
        <button
          type="button"
          [class]="'hold-' + box.colour"
          [style.flex-grow]="percent(box.line.volume)"
          [attr.aria-label]="name"
          [title]="name"
          (click)="choose.emit(box.line.item.typeId)"
        >
          @if (hasText(box.line)) {
            <!-- Voice control matches the words on screen, so the space keeps them apart. -->
            <span class="box-name">{{ box.line.item.name }}</span>&ngsp;
            <span class="box-volume">{{ volume }}</span>
          }
        </button>
      }
      @if (layout().small; as small) {
        <p class="hold-small" [style.flex-grow]="percent(small.volume)">
          {{ number(small.count) }} small items, {{ number(small.volume) }}&nbsp;m³
        </p>
      }
      @if (showsFree()) {
        <p class="free" [style.flex-grow]="percent(layout().free)">{{ number(layout().free) }}&nbsp;m³ free</p>
      }
    </div>
  `,
})
export class CargoHold {
  readonly lines = input.required<Line[]>();
  readonly cargoM3 = input.required<number>();
  /** The type ID of the item whose box was chosen. */
  readonly choose = output<number>();

  protected readonly layout = computed(() => holdLayout(this.lines(), this.cargoM3()));
  protected readonly showsFree = computed(() => this.layout().free >= 1);
  /** Phones stack the parts, so more of them need a taller hold. */
  protected readonly parts = computed(
    () => this.layout().boxes.length + (this.layout().small ? 1 : 0) + (this.showsFree() ? 1 : 0),
  );

  /** Not the volume itself, because parts that grow by less than 1 in all don't fill the hold. */
  protected percent(volume: number): number {
    return (volume / this.cargoM3()) * 100;
  }

  protected hasText(line: Line): boolean {
    return line.volume / this.cargoM3() >= TEXT_SHARE;
  }

  protected readonly number = formatNumber;
}
