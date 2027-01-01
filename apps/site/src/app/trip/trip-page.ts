import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { HUBS, planTrip } from '@evehauler/trading';
import type { HiddenReason, LeftOutReason, TripSettings } from '@evehauler/trading';
import { PriceError, PriceService } from '../prices/price.service';
import type { PriceProblem, RoutePrices } from '../prices/price.service';
import { formatIsk, formatNumber } from '../settings/amount';
import { SettingsService } from '../settings/settings.service';
import { Clock } from '../shell/clock';
import { routeText } from './trip-advice';
import { TripForm } from './trip-form';
import { TripTable } from './trip-table';

const MINUTE_MS = 60_000;
const REASONS: [HiddenReason, string][] = [
  ['rarely-sells', 'rarely sells'],
  ['stock-ahead', 'too much stock is already on sale'],
  ['high-price-only', "only profitable at today's unusually high price"],
  ['unclear-price', 'no reliable sale price'],
  ['too-slow', 'would take more than 5 days to sell'],
  ['low-return', 'profit is below your minimum'],
  ['minimum-too-high', 'buyers want more units than you can bring'],
];

@Component({
  selector: 'app-trip-page',
  imports: [TripForm, TripTable],
  template: `
    <h1>What should I haul?</h1>
    <app-trip-form (plan)="load()" />

    <p class="unseen" role="status">{{ announcement() }}</p>

    @if (problem(); as kind) {
      <div class="notice" role="alert">
        @if (kind === 'reload') {
          <p><strong>This page is out of date.</strong> Reload the page to get the current version.</p>
          <button type="button" (click)="reload()">Reload the page</button>
        } @else {
          <p>
            <strong>Prices can't be loaded right now.</strong> Check your connection, or try again in a few minutes.
          </p>
          <button type="button" (click)="load()">Try again</button>
        }
      </div>
    }

    @if (result(); as shown) {
      <section class="results" [attr.aria-busy]="loading()" aria-labelledby="results-title">
        <h2 id="results-title">{{ shown.title }}</h2>

        @if (staleness(); as level) {
          <p class="notice stale">
            @if (level === 'very') {
              <strong>These prices are over 2 hours old.</strong> Don't rely on these results.
            } @else {
              <strong>These prices are over 20 minutes old.</strong> Check them in the game before you buy.
            }
          </p>
        }

        @if (shown.trip.load.length > 0) {
          <dl class="totals">
            <div>
              <dt>Expected profit</dt>
              <dd class="profit">{{ isk(shown.trip.profit) }}</dd>
            </div>
            <div>
              <dt>Cost of the load</dt>
              <dd>{{ isk(shown.trip.cost) }}</dd>
            </div>
            <div>
              <dt>Space used</dt>
              <dd>{{ number(shown.trip.volume) }} of {{ number(shown.settings.cargoM3) }} m³</dd>
            </div>
            <div>
              <dt>Route</dt>
              <dd>{{ shown.route }}</dd>
            </div>
            <div>
              <dt>Selling</dt>
              <dd>{{ shown.settings.sell === 'now' ? 'Sold to buy orders' : 'Listed for sale' }}</dd>
            </div>
          </dl>
          <app-trip-table
            [trip]="shown.trip"
            [source]="shown.prices.source"
            [destination]="shown.prices.destination"
            [settings]="shown.settings"
          />
        } @else {
          <p class="empty">
            <strong>No realistic trades fit these settings.</strong> A larger budget, more cargo space or a smaller
            return may bring some back.
          </p>
        }

        @if (shown.others) {
          <p class="others">{{ shown.others }}</p>
        }

        @if (shown.hiddenTotal > 0) {
          <div class="hidden-trades">
            <h3>{{ number(shown.hiddenTotal) }} hidden</h3>
            <ul>
              @for (reason of shown.hidden; track reason.text) {
                <li>{{ number(reason.count) }} {{ reason.text }}</li>
              }
            </ul>
          </div>
        }
      </section>
    }
  `,
})
export class TripPage {
  readonly #prices = inject(PriceService);
  readonly #clock = inject(Clock);
  readonly #settings = inject(SettingsService).settings;

  /** What the results are made from. It stays in place until newer prices have arrived. */
  readonly #loaded = signal<RoutePrices | null>(null);
  protected readonly loading = signal(false);
  protected readonly problem = signal<PriceProblem | null>(null);
  #latestLoad = 0;

  protected readonly number = formatNumber;
  protected readonly isk = formatIsk;

  protected readonly result = computed(() => {
    const prices = this.#loaded();
    if (!prices) return null;
    const { sell, source, destination, statics } = prices;
    const all = this.#settings();
    // These come from the prices, so results never mix one trip's words with another's numbers.
    const settings: TripSettings = {
      ...all,
      from: source.hub,
      to: destination.hub,
      sell,
      standings: all.standings[destination.hub],
    };
    const trip = planTrip(statics.items, source, destination, settings);
    const hidden = REASONS.map(([reason, text]) => ({ text, count: trip.hidden[reason].length }));
    return {
      prices,
      settings,
      trip,
      title: `${HUBS[source.hub].name} to ${HUBS[destination.hub].name}`,
      route: routeText(statics.routes[`${source.hub}-${destination.hub}`][all.route]),
      others: othersText(trip.others),
      hidden: hidden.filter(({ count }) => count > 0),
      hiddenTotal: hidden.reduce((total, { count }) => total + count, 0),
    };
  });

  protected readonly staleness = computed(() => {
    const dataTime = this.#prices.dataTime();
    if (!dataTime) return null;
    const minutes = (this.#clock.now().getTime() - Date.parse(dataTime)) / MINUTE_MS;
    if (minutes > 120) return 'very';
    return minutes > 20 ? 'slightly' : null;
  });

  protected readonly announcement = computed(() => {
    if (this.loading()) return 'Loading prices';
    const result = this.result();
    if (!result || this.problem()) return '';
    const { load, profit } = result.trip;
    return load.length === 0
      ? 'No realistic trades fit these settings'
      : `${result.title}: ${load.length} ${load.length === 1 ? 'item' : 'items'}, ${formatIsk(profit)} expected profit`;
  });

  constructor() {
    const needed = computed(() => `${this.#settings().from}-${this.#settings().to}-${this.#settings().sell}`);
    let previous = untracked(needed);
    effect(() => {
      const current = needed();
      if (current === previous) return;
      previous = current;
      // Before the first plan, choosing hubs or how to sell downloads nothing.
      if (untracked(() => this.#loaded() || this.loading() || this.problem())) void untracked(() => this.load());
    });
  }

  protected async load(): Promise<void> {
    const load = ++this.#latestLoad;
    const { from, to, sell } = this.#settings();
    this.loading.set(true);
    try {
      const prices = await this.#prices.load(from, to, sell);
      if (load !== this.#latestLoad) return;
      this.#prices.show(prices);
      this.#clock.tick();
      this.#loaded.set(prices);
      this.problem.set(null);
    } catch (error) {
      if (load !== this.#latestLoad) return;
      this.problem.set(error instanceof PriceError ? error.kind : 'unavailable');
    } finally {
      if (load === this.#latestLoad) this.loading.set(false);
    }
  }

  protected reload(): void {
    location.reload();
  }
}

function othersText(others: { reason: LeftOutReason }[]): string {
  const contested = others.filter(({ reason }) => reason === 'contested').length;
  const didNotFit = others.length - contested;
  const parts = [
    didNotFit > 0 ? `${formatNumber(didNotFit)} didn't fit this trip` : '',
    contested > 0 ? `${formatNumber(contested)} had too much competition for orders you can't update often` : '',
  ].filter(Boolean);
  return parts.length > 0 ? `Other realistic trades: ${parts.join(', and ')}.` : '';
}
