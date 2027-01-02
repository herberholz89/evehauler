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
import { LeftOut } from './left-out';
import { focusNear, LeftOutList } from './left-out-list';
import { TripActions } from './trip-actions';
import {
  changeText,
  emptyAdvice,
  leftOutText,
  routeText,
  warningItems,
  warningText,
  warningTopics,
} from './trip-advice';
import { TripForm } from './trip-form';
import { ignoredText, readTripLink, tripLink, tripTitle } from './trip-link';
import { TripTable } from './trip-table';

const MINUTE_MS = 60_000;

@Component({
  selector: 'app-trip-page',
  imports: [CargoHold, ColumnChoices, HiddenTrades, LeftOutList, TripActions, TripForm, TripTable],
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

        @for (warning of warnings(); track warning.kind) {
          <div class="notice warning">
            <p [id]="'warning-' + warning.kind">{{ warning.text }}</p>
            <button
              type="button"
              class="link-button close"
              aria-label="Close warning"
              [attr.aria-describedby]="'warning-' + warning.kind"
              (click)="closeWarning(warning.topics)"
            >
              Close
            </button>
            @if (warning.items.length === 1) {
              @for (item of warning.items; track item.typeId) {
                <button type="button" [attr.aria-label]="'Leave out ' + item.name" (click)="leaveOut(item.typeId)">
                  Leave out
                </button>
              }
            } @else if (warning.items.length > 1) {
              <details #choices [open]="warning.items.length <= mostListed">
                <summary>Choose which to leave out</summary>
                <ul>
                  @for (item of warning.items; track item.typeId) {
                    <li>
                      <span>{{ item.name }}, {{ item.detail }}</span>
                      <button
                        type="button"
                        class="link-button"
                        [attr.aria-label]="'Leave out ' + item.name"
                        (click)="leaveOutFrom(choices, $index, item.typeId)"
                      >
                        Leave out
                      </button>
                    </li>
                  }
                </ul>
              </details>
            }
          </div>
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
            [canLeaveOut]="true"
            (leaveOut)="leaveOut($event)"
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

        <!-- Stays at the bottom of the screen until the page is scrolled down to it. Read out by the status above. -->
        @if (change(); as done) {
          <div class="left-out-message">
            <p>{{ done.text }}</p>
            @if (done.undo; as typeId) {
              <button type="button" (click)="putBack([typeId])">Undo</button>
            }
            <button type="button" (click)="closeChange()">Close</button>
          </div>
        }

        @if (shown.leftOut.length > 0) {
          <app-left-out-list [items]="shown.leftOut" (putBack)="putBack($event)" />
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

  readonly #leftOut = inject(LeftOut);
  /** The last time an item was left out or put back, and the plan that gave. */
  readonly #change = signal<{ text: string; undo?: number; result: unknown } | null>(null);
  /** It goes away with the plan it was about. */
  protected readonly change = computed(() => (this.#change()?.result === this.result() ? this.#change() : null));
  /** Longer lists in a warning start closed. */
  protected readonly mostListed = 5;

  /** What a link put on screen, and the names of its bad values. */
  readonly #opened = signal<{ settings: Settings; leftOut: readonly number[]; ignored: string[] } | null>(null);
  /** Notes about a link go away once the visitor changes something, because they may be untrue after that. */
  protected readonly showsLink = computed(() => {
    const opened = this.#opened();
    const settings = this.#settings();
    return opened?.settings === settings && opened.leftOut === this.#leftOut.on(settings.from, settings.to);
  });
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
    const leftOutIds = this.#leftOut.on(source.hub, destination.hub);
    // A link can name items that don't exist, or no longer do.
    const leftOut = leftOutIds.flatMap((id) => statics.items.find(({ typeId }) => typeId === id) ?? []);
    const isLeftOut = new Set(leftOutIds);
    const items = statics.items.filter(({ typeId }) => !isLeftOut.has(typeId));
    const trip = planTrip(items, source, destination, settings);
    const isEmpty = trip.load.length === 0;
    const inLink = { ...settings, route: all.route };
    const { path, query } = tripLink(inLink);
    const toShare = tripLink(
      inLink,
      leftOut.map(({ typeId }) => typeId),
    );
    return {
      prices,
      settings,
      trip,
      path,
      query,
      link: `${location.origin}${path}?${toShare.query}`,
      leftOut,
      title: `${HUBS[source.hub].name} to ${HUBS[destination.hub].name}`,
      route: routeText(statics.routes[`${source.hub}-${destination.hub}`][all.route]),
      colours: new Map(
        holdLayout(trip.load, settings.cargoM3).boxes.map(({ line, colour }) => [line.item.typeId, colour]),
      ),
      warnings: tripWarnings(trip).map((warning) => ({
        kind: warning.kind,
        text: warningText(warning),
        items: warningItems(warning),
        // The same warning on another route is a new one.
        topics: warningTopics(warning).map((topic) => `${source.hub}-${destination.hub}-${topic}`),
      })),
      advice: isEmpty ? (leftOutAdvice(leftOut.length) ?? emptyAdvice(trip, source, destination, settings)) : '',
      others: trip.others.map(({ line }) => line),
      reasons: new Map(trip.others.map(({ line, reason }) => [line.item.typeId, leftOutText(reason, isEmpty)])),
    };
  });

  /** What the warnings the visitor closed were about. Never saved, so a risk isn't hidden for good. */
  readonly #closed = signal<ReadonlySet<string>>(new Set());
  /** A closed warning comes back when it is about something else, such as one more item. */
  protected readonly warnings = computed(() => {
    const closed = this.#closed();
    return (this.result()?.warnings ?? []).filter(({ topics }) => !topics.every((topic) => closed.has(topic)));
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
    const change = this.change();
    if (change) return change.text;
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
    const { values, leftOut, ignored } = readTripLink(from, to, query);
    this.#service.showLink(values);
    if (leftOut) this.#leftOut.set(from, to, leftOut);
    this.#opened.set({ settings: this.#settings(), leftOut: this.#leftOut.on(from, to), ignored });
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

  protected leaveOut(typeId: number): void {
    this.#changeLeftOut('Left out', [typeId], (items) => [...items, typeId]);
  }

  /** From a warning's list. The focus goes to the next item in it. */
  protected leaveOutFrom(list: HTMLElement, place: number, typeId: number): void {
    this.leaveOut(typeId);
    focusNear(list, 'li button', place, this.#injector);
  }

  protected putBack(typeIds: number[]): void {
    this.#changeLeftOut('Put back', typeIds, (items) => items.filter((id) => !typeIds.includes(id)));
  }

  #changeLeftOut(
    change: 'Left out' | 'Put back',
    typeIds: number[],
    next: (items: readonly number[]) => readonly number[],
  ): void {
    const before = this.result();
    if (!before) return;
    const { source, destination, statics } = before.prices;
    this.#leftOut.set(source.hub, destination.hub, next(this.#leftOut.on(source.hub, destination.hub)));
    const after = this.result();
    const names = typeIds.flatMap((id) => statics.items.find(({ typeId }) => typeId === id)?.name ?? []);
    this.#change.set({
      text: changeText(change, names, before.trip.profit, after?.trip.profit ?? 0),
      undo: change === 'Left out' ? typeIds[0] : undefined,
      result: after,
    });
    this.#keepFocus();
  }

  protected closeWarning(topics: string[]): void {
    this.#closed.update((closed) => new Set([...closed, ...topics]));
    this.#keepFocus();
  }

  protected closeChange(): void {
    this.#change.set(null);
    this.#keepFocus();
  }

  /** If the button that was pressed goes away, and nothing takes its place, the heading gets the focus. */
  #keepFocus(): void {
    afterNextRender(
      {
        read: () => {
          if (document.activeElement === document.body) this.heading()?.nativeElement.focus({ preventScroll: true });
        },
      },
      { injector: this.#injector },
    );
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

function leftOutAdvice(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? '1 item is left out. Put it back, or change your settings.'
    : `${formatNumber(count)} items are left out. Put some back, or change your settings.`;
}

/** Columns change only what is shown. */
function isSamePlan(a: Settings, b: Settings): boolean {
  return (Object.keys(a) as (keyof Settings)[]).every((key) => key === 'hiddenColumns' || a[key] === b[key]);
}
