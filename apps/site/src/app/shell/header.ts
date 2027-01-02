import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { PriceService } from '../prices/price.service';
import { ageText } from '../settings/amount';
import { SITE_NAME } from '../site';
import { TripPage } from '../trip/trip-page';
import { Clock } from './clock';

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header>
      <a class="site-name" routerLink="/">{{ name }}</a>
      <nav aria-label="Main">
        <a routerLink="/" [attr.aria-current]="onTripPage() ? 'page' : null">Trip planner</a>
        <a routerLink="/about" routerLinkActive ariaCurrentWhenActive="page">About</a>
      </nav>
      <p class="age">{{ age() }}</p>
    </header>
  `,
})
export class Header {
  readonly #prices = inject(PriceService);
  readonly #clock = inject(Clock);
  readonly #router = inject(Router);
  protected readonly name = SITE_NAME;
  /** Trips have many addresses, so this goes by the page and not by the link. */
  protected readonly onTripPage = computed(() => {
    this.#router.lastSuccessfulNavigation(); // checks again after every change of page
    return this.#router.routerState.snapshot.root.firstChild?.component === TripPage;
  });
  protected readonly age = computed(() => {
    const dataTime = this.#prices.dataTime();
    return dataTime ? ageText(dataTime, this.#clock.now()) : '';
  });
}
