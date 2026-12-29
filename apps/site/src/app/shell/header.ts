import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { PriceService } from '../prices/price.service';
import { ageText } from '../settings/amount';
import { SITE_NAME } from '../site';
import { Clock } from './clock';

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header>
      <a class="site-name" routerLink="/">{{ name }}</a>
      <nav aria-label="Main">
        <a routerLink="/" routerLinkActive ariaCurrentWhenActive="page" [routerLinkActiveOptions]="{ exact: true }">
          Trip planner
        </a>
        <a routerLink="/about" routerLinkActive ariaCurrentWhenActive="page">About</a>
      </nav>
      <p class="age">{{ age() }}</p>
    </header>
  `,
})
export class Header {
  readonly #prices = inject(PriceService);
  readonly #clock = inject(Clock);
  protected readonly name = SITE_NAME;
  protected readonly age = computed(() => {
    const dataTime = this.#prices.dataTime();
    return dataTime ? ageText(dataTime, this.#clock.now()) : '';
  });
}
