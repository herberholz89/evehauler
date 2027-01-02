import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Clock } from '../shell/clock';
import { olderTime, PriceService } from './price.service';
import type { RoutePrices } from './price.service';

const MINUTE_MS = 60_000;
/** Prices are published about every 5 minutes, so there is nothing to find before this. */
const LOOK_AT_AGE_MS = 6 * MINUTE_MS;
/** Each look may use one of the 100,000 free requests a day. */
const BETWEEN_LOOKS_MS = 2 * MINUTE_MS;

/** Finds out, now and then, whether there are newer prices than the ones on screen. */
@Injectable({ providedIn: 'root' })
export class NewerPrices {
  readonly #prices = inject(PriceService);
  readonly #clock = inject(Clock);
  readonly #available = signal(false);
  readonly available = this.#available.asReadonly();
  #shown: RoutePrices | null = null;
  /** Kept when other prices are shown, so that quick changes can't cause extra requests. */
  #lastLook = -Infinity;

  constructor() {
    effect(() => {
      const now = this.#clock.now().getTime();
      void untracked(() => this.#look(now));
    });
  }

  /** Call when prices are put on screen. */
  watch(shown: RoutePrices): void {
    this.#shown = shown;
    this.#available.set(false);
  }

  /** Call when there are no longer any prices on screen. */
  stop(): void {
    this.#shown = null;
    this.#available.set(false);
  }

  async #look(now: number): Promise<void> {
    const shown = this.#shown;
    if (!shown || this.#available() || document.visibilityState === 'hidden') return;
    if (now - Date.parse(olderTime(shown)) < LOOK_AT_AGE_MS || now - this.#lastLook < BETWEEN_LOOKS_MS) return;
    this.#lastLook = now;
    const isNewer = await this.#prices.isNewer(shown);
    // By now there may be other prices on screen.
    if (shown === this.#shown && isNewer) this.#available.set(true);
  }
}
