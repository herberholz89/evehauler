import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { Header } from './shell/header';

@Component({
  selector: 'app-root',
  imports: [Header, RouterLink, RouterOutlet],
  template: `
    <a class="skip" href="#main" (click)="skip($event, main)">Skip to the page</a>
    <app-header />
    <main id="main" tabindex="-1" #main><router-outlet /></main>
    <footer>
      <p>
        An unofficial fan site. EVE Online and all related trademarks belong to their owner.
        <a routerLink="/about">About and legal</a>
      </p>
    </footer>
  `,
})
export class App {
  /** A plain #main link would leave the page, because of the base address. */
  protected skip(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }
}
