import { Component } from '@angular/core';
import { SITE_NAME } from '../site';

@Component({
  selector: 'app-about-page',
  template: `
    <article class="prose">
      <h1>About {{ name }}</h1>
      <p>
        {{ name }} is a free site that helps EVE Online players choose what to haul between trade hubs. There is no
        login and there are no ads.
      </p>

      <h2>Where the numbers come from</h2>
      <ul>
        <li>
          Market orders come from
          <a href="https://developers.eveonline.com/docs/services/esi/overview/">ESI</a>, the game's official data
          service. Each hub is refreshed about every five minutes.
        </li>
        <li>
          Sales history comes from <a href="https://everef.net/">EVE Ref</a>. It covers a whole region, not only the
          hub.
        </li>
        <li>Item names and volumes come from the game's published static data.</li>
      </ul>

      <h2>What a profit means here</h2>
      <p>
        Every profit assumes that you buy from sell orders and sell everything at the other hub. Prices can move while
        you fly, so treat a profit as an estimate and not a promise.
      </p>
      <p>
        If you list and wait, the goods are listed at the planned price. That is the cheaper of today's lowest price and
        the usual price over the last 30 days. Sales tax and the broker fee are taken off.
      </p>
      <p>
        If you sell right away, the goods go to the buy orders that reach the hub, from the highest price down. An order
        is skipped if you would bring fewer units than its minimum, and selling stops before a unit would lose money.
        Sales tax is taken off, but there is no broker fee. Someone else may fill those orders before you arrive.
      </p>

      <h2>Your settings</h2>
      <p>Your skills and standings are kept only in this browser. They are never sent anywhere.</p>
      <p>
        Your trip settings are kept in this browser too. They are also in the address of each plan, so anyone you give
        that link to can see them.
      </p>

      <h2>Privacy</h2>
      <p>
        To see how many people use the site, page views are counted with
        <a href="https://www.cloudflare.com/web-analytics/">Cloudflare Web Analytics</a>. It uses no cookies.
      </p>
      <p>
        Each count holds the page, such as the trip from Jita to Dodixie, the page that led you to it, your country,
        browser and type of device, and how fast the page loaded. Your budget, cargo space and other trip settings are
        not included.
      </p>
      <p>
        If you block scripts from static.cloudflareinsights.com, you are not counted and everything else still works.
        Cloudflare also runs the servers for this site, so your IP address reaches it with every visit.
      </p>

      <h2>Legal</h2>
      <p>
        {{ name }} is an unofficial fan site. It is not affiliated with or endorsed by Fenris Creations or CCP hf. EVE
        Online, the EVE logo and all associated names and designs are the trademarks or registered trademarks of their
        owner. All rights are reserved worldwide.
      </p>
    </article>
  `,
})
export class AboutPage {
  protected readonly name = SITE_NAME;
}
