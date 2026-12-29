import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

/** The time, kept current enough for showing ages in minutes. */
@Injectable({ providedIn: 'root' })
export class Clock {
  readonly #now = signal(new Date());
  readonly now = this.#now.asReadonly();

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const timer = setInterval(() => this.tick(), 15_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  tick(): void {
    this.#now.set(new Date());
  }
}
