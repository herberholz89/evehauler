import { Injectable, signal } from '@angular/core';
import type { HubId } from '@evehauler/trading';

const NONE: readonly number[] = [];

/**
 * The items the visitor left out, by type ID, for each route. The reasons for leaving one out belong to
 * a route. They are never saved, because a forgotten choice would quietly lower every later plan.
 */
@Injectable({ providedIn: 'root' })
export class LeftOut {
  readonly #routes = signal<Record<string, readonly number[]>>({});

  /** In the order they were left out. Stays the same array until it changes. */
  on(from: HubId, to: HubId): readonly number[] {
    return this.#routes()[`${from}-${to}`] ?? NONE;
  }

  set(from: HubId, to: HubId, items: readonly number[]): void {
    this.#routes.update((routes) => ({ ...routes, [`${from}-${to}`]: items }));
  }
}
