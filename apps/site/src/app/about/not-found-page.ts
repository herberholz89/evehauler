import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  template: `
    <article class="prose">
      <h1>Page not found</h1>
      <p>There is nothing at this address. <a routerLink="/">Plan a trip</a> instead.</p>
    </article>
  `,
})
export class NotFoundPage {}
