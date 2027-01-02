import { Location } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { HUBS, planTrip, tripWarnings } from '@evehauler/trading';
import type { HubId, TripSettings } from '@evehauler/trading';
import { NewerPrices } from '../prices/newer-prices';
import { PriceError, PriceService } from '../prices/price.service';
import type { PriceProblem, RoutePrices } from '../prices/price.service';
import { formatIsk, formatNumber } from '../settings/amount';
import { SettingsService } from '../settings/settings.service';
import type { Settings } from '../settings/settings.service';
import { Clock } from '../shell/clock';
import { CargoHold, holdLayout } from './cargo-hold';
import { ColumnChoices } from './column-choices';
import { HiddenTrades } from './hidden-trades';
import { TripActions } from './trip-actions';
import { emptyAdvice, leftOutText, routeText, warningText } from './trip-advice';
import { TripForm } from './trip-form';
import { ignoredText, readTripLink, tripLink, tripTitle } from './trip-link';
import { TripTable } from './trip-table';

const MINUTE_MS = 60_000;

@Component({
  selector: 'app-trip-page',
  imports: [CargoHold, ColumnChoices, HiddenTrades, TripActions, TripForm, TripTable],
  template: `
    <h1>What should I haul?</h1>
    <app-trip-form (plan)="load()" />

    <p class="unseen" role="status">{{ announcement() }}</p>

    @if (linkProblem(); as text) {
      <p class="notice link-problem" role="status">{{ text }}</p>
    }
    @if (showsLink() && result()) {
      <p class="hint link-note">
        This plan uses current prices and your own skills, so it may have changed since the link was made.
      </p>
    }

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
        <h2 id="results-title" #heading tabindex="-1">{{ shown.title }}</h2>

        <!-- Always here, because screen readers only read out changes to what they already know. -->
        <div #newerNotice aria-live="polite">
          @if (newer.available()) {
            <div class="notice newer">
              <p>Newer prices available</p>
              <button type="button" (click)="load()">Update</button>
            </div>
          }
        </div>

        @if (staleness(); as level) {
          <p class="notice stale">
            @if (level === 'very') {
              <strong>These prices are over 2 hours old.</strong> Don't rely on these results.
            } @else {
              <strong>These prices are over 20 minutes old.</strong> Check them in the game before you buy.
            }
          </p>
        }

        <dl class="totals">
          @if (shown.trip.load.length > 0) {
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
          }
          <div>
            <dt>Selling</dt>
            <dd>{{ shown.settings.sell === 'now' ? 'Sold to buy orders' : 'Listed for sale' }}</dd>
          </div>
        </dl>

        @for (warning of shown.warnings; track $index) {
          <p class="notice warning">{{ warning }}</p>
        }

        @if (shown.trip.load.length > 0) {
          <app-cargo-hold
            [lines]="shown.trip.load"
            [cargoM3]="shown.settings.cargoM3"
            (choose)="loadTable.reveal($event)"
          />
          <app-trip-table
            #loadTable
            name="The load"
            [lines]="shown.trip.load"
            [reasons]="noReasons"
            [colours]="shown.colours"
            [source]="shown.prices.source"
            [destination]="shown.prices.destination"
            [settings]="shown.settings"
            [hiddenColumns]="hiddenColumns()"
          />
          <app-trip-actions
            [lines]="shown.trip.load"
            [link]="shown.link"
            [source]="shown.prices.source"
            [destination]="shown.prices.destination"
          />
        } @else {
          <p class="empty"><strong>No realistic trades fit these settings.</strong> {{ shown.advice }}</p>
        }

        @if (shown.trip.load.length > 0 || shown.others.length > 0) {
          <app-column-choices [sell]="shown.settings.sell" />
        }

        @if (shown.others.length > 0) {
          <details class="others" [open]="othersOpen()" (toggle)="toggleOthers($event)">
            <summary>
              <h3>Other trades ({{ number(shown.others.length) }})</h3>
            </summary>
            @if (othersOpen()) {
              <app-trip-table
                name="Other trades"
                [lines]="shown.others"
                [reasons]="shown.reasons"
                [colours]="noColours"
                [source]="shown.prices.source"
                [destination]="shown.prices.destination"
                [settings]="shown.settings"
                [hiddenColumns]="hiddenColumns()"
              />
            }
          </details>
        }

        <app-hidden-trades
          [trip]="shown.trip"
          [source]="shown.prices.source"
          [destination]="shown.prices.destination"
          [settings]="shown.settings"
        />
      </section>
    }
  `,
})
export class TripPage {
  readonly #prices = inject(PriceService);
  protected readonly newer = inject(NewerPrices);
  readonly #clock = inject(Clock);
  readonly #service = inject(SettingsService);
  protected readonly hiddenColumns = computed(() => this.#service.settings().hiddenColumns);
  /** What makes the plan. Stays the same object when only the columns change, so nothing is planned again. */
  readonly #settings = computed(() => this.#service.settings(), { equal: isSamePlan });
  readonly #location = inject(Location);
  readonly #title = inject(Title);
  readonly #link = inject(ActivatedRoute).snapshot;

  readonly #injector = inject(Injector);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly newerNotice = viewChild<ElementRef<HTMLElement>>('newerNotice');

  /** What the results are made from. It stays in place until newer prices have arrived. */
  readonly #loaded = signal<RoutePrices | null>(null);
  protected readonly loading = signal(false);
  protected readonly problem = signal<PriceProblem | null>(null);
  #latestLoad = 0;
  /** What the latest load was for. */
  #asked = '';
  readonly #needed = computed(() => {
    const { from, to, sell } = this.#settings();
    return `${from}-${to}-${sell}`;
  });

  /** What a link put on screen, and the names of its bad values. */
  readonly #opened = signal<{ settings: Settings; ignored: string[] } | null>(null);
  /** Notes about a link go away once the visitor changes something, because they may be untrue after that. */
  protected readonly showsLink = computed(() => this.#opened()?.settings === this.#settings());
  protected readonly linkProblem = computed(() => (this.showsLink() ? ignoredText(this.#opened()?.ignored ?? []) : ''));

  /** Kept here, so that it lasts through a plan with no other trades. */
  protected readonly othersOpen = signal(false);
  protected readonly noReasons = new Map<number, string>();
  protected readonly noColours = new Map<number, number>();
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
    const isEmpty = trip.load.length === 0;
    const { path, query } = tripLink({ ...settings, route: all.route });
    return {
      prices,
      settings,
      trip,
      path,
      query,
      link: `${location.origin}${path}?${query}`,
      title: `${HUBS[source.hub].name} to ${HUBS[destination.hub].name}`,
      route: routeText(statics.routes[`${source.hub}-${destination.hub}`][all.route]),
      colours: new Map(
        holdLayout(trip.load, settings.cargoM3).boxes.map(({ line, colour }) => [line.item.typeId, colour]),
      ),
      warnings: tripWarnings(trip).map(warningText),
      advice: isEmpty ? emptyAdvice(trip, source, destination, settings) : '',
      others: trip.others.map(({ line }) => line),
      reasons: new Map(trip.others.map(({ line, reason }) => [line.item.typeId, leftOutText(reason, isEmpty)])),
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
    // Waits for the first draw, because that has to match the prepared page.
    afterNextRender(() => this.#open());
    inject(DestroyRef).onDestroy(() => {
      // An answer that arrives after the page is left must not change the age in the header.
      this.#latestLoad++;
      this.newer.stop();
    });
    effect(() => {
      if (this.#needed() === this.#asked) return;
      // Before the first plan, choosing hubs or how to sell downloads nothing.
      if (untracked(() => this.#loaded() || this.loading() || this.problem())) void untracked(() => this.load());
    });
    // The address follows the plan on screen. The router isn't told, because it would start a new page.
    effect(() => {
      const shown = this.result();
      if (!shown) return;
      const { from, to } = shown.settings;
      this.#location.replaceState(shown.path, shown.query);
      this.#title.setTitle(tripTitle(from, to));
    });
  }

  /** Shows and plans the trip in the address, if there is one. Otherwise shows the visitor's own settings. */
  #open(): void {
    // The route checks that these are two different hubs.
    const { from, to } = this.#link.params as { from?: HubId; to?: HubId };
    if (!from || !to) return this.#service.showLink({});
    const params = this.#link.queryParamMap;
    // A repeated name counts once, with its first value.
    const query = new URLSearchParams(params.keys.map((name) => [name, params.get(name) ?? '']));
    const { values, ignored } = readTripLink(from, to, query);
    this.#service.showLink(values);
    this.#opened.set({ settings: this.#settings(), ignored });
    void this.load();
  }

  protected async load(): Promise<void> {
    const load = ++this.#latestLoad;
    const { from, to, sell } = this.#settings();
    this.#asked = this.#needed();
    this.loading.set(true);
    try {
      const prices = await this.#prices.load(from, to, sell);
      if (load !== this.#latestLoad) return;
      this.#prices.show(prices);
      this.#clock.tick();
      this.#leaveNotice();
      this.#loaded.set(prices);
      this.newer.watch(prices);
      this.problem.set(null);
    } catch (error) {
      if (load !== this.#latestLoad) return;
      this.problem.set(error instanceof PriceError ? error.kind : 'unavailable');
    } finally {
      if (load === this.#latestLoad) this.loading.set(false);
    }
  }

  /** The notice about newer prices is about to go. If the focus is there, it moves to the heading of the plan. */
  #leaveNotice(): void {
    if (!this.newerNotice()?.nativeElement.contains(document.activeElement)) return;
    afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.#injector });
  }

  protected toggleOthers(event: Event): void {
    this.othersOpen.set((event.target as HTMLDetailsElement).open);
  }

  protected reload(): void {
    location.reload();
  }
}

/** Columns change only what is shown. */
function isSamePlan(a: Settings, b: Settings): boolean {
  return (Object.keys(a) as (keyof Settings)[]).every((key) => key === 'hiddenColumns' || a[key] === b[key]);
}
