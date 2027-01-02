import { Component, computed, ElementRef, inject, linkedSignal, output, signal, viewChild } from '@angular/core';
import { HUB_IDS, HUBS } from '@evehauler/trading';
import type { HubId, Skills, Standings, TripSettings } from '@evehauler/trading';
import { amountText, formatNumber, parseAmount, parseNumber } from '../settings/amount';
import {
  HIGHEST_RETURN,
  isStanding,
  minReturnText,
  MOST_ITEMS,
  parseMaxItems,
  parseMinReturn,
  SettingsService,
} from '../settings/settings.service';
import type { Settings } from '../settings/settings.service';

type TextField = 'cargo' | 'budget' | 'maxItems' | 'minReturn' | 'faction' | 'corporation';

const PROBLEMS: Record<TextField, string> = {
  cargo: 'Enter a number above 0, such as 60,000',
  budget: 'Enter an amount such as 2B, 500M or 750k',
  maxItems: `Enter a whole number from 1 to ${MOST_ITEMS}`,
  minReturn: `Enter a percentage from 0 to ${formatNumber(HIGHEST_RETURN * 100)}`,
  faction: 'Enter a number from -10 to 10',
  corporation: 'Enter a number from -10 to 10',
};

@Component({
  selector: 'app-trip-form',
  template: `
    <form novalidate (submit)="submit($event)">
      <div class="strip">
        <div class="field">
          <label for="from">From</label>
          <select id="from" (change)="chooseHub('from', $event)">
            @for (hub of hubs; track hub.id) {
              <option [value]="hub.id" [selected]="hub.id === from()">{{ hub.name }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="to">To</label>
          <select
            id="to"
            (change)="chooseHub('to', $event)"
            [attr.aria-invalid]="sameHub() || null"
            [attr.aria-describedby]="sameHub() ? 'to-problem' : null"
          >
            @for (hub of hubs; track hub.id) {
              <option [value]="hub.id" [selected]="hub.id === to()">{{ hub.name }}</option>
            }
          </select>
          @if (sameHub()) {
            <p class="problem" id="to-problem">Choose two different hubs</p>
          }
        </div>
        <div class="field">
          <label for="cargo">Cargo space, m³</label>
          <input
            id="cargo"
            autocomplete="off"
            [value]="textOf('cargo')"
            (input)="type('cargo', $event)"
            [attr.aria-invalid]="problems().cargo || null"
            [attr.aria-describedby]="problems().cargo ? 'cargo-problem' : null"
          />
          @if (problems().cargo) {
            <p class="problem" id="cargo-problem">{{ messages.cargo }}</p>
          }
        </div>
        <div class="field">
          <label for="budget">Budget, ISK</label>
          <input
            id="budget"
            autocomplete="off"
            [value]="textOf('budget')"
            (input)="type('budget', $event)"
            [attr.aria-invalid]="problems().budget || null"
            [attr.aria-describedby]="problems().budget ? 'budget-problem' : null"
          />
          @if (problems().budget) {
            <p class="problem" id="budget-problem">{{ messages.budget }}</p>
          }
        </div>
        <button class="primary" type="submit">Plan trip</button>
      </div>

      <details #options>
        <summary>Selling and route options</summary>
        <div class="options">
          <fieldset>
            <legend>Trip</legend>
            <div class="field">
              <label for="sell">How I'll sell</label>
              <select id="sell" (change)="chooseSell($event)">
                @for (option of sellOptions; track option.id) {
                  <option [value]="option.id" [selected]="option.id === settings().sell">{{ option.name }}</option>
                }
              </select>
            </div>
            @if (settings().sell === 'list') {
              <div class="field">
                <label for="updates">I can update orders</label>
                <select id="updates" (change)="chooseUpdates($event)">
                  @for (option of updateOptions; track option.id) {
                    <option [value]="option.id" [selected]="option.id === settings().updates">{{ option.name }}</option>
                  }
                </select>
              </div>
            }
            <div class="field">
              <label for="max-items">Shopping list length</label>
              <input
                id="max-items"
                inputmode="numeric"
                autocomplete="off"
                [value]="textOf('maxItems')"
                (input)="type('maxItems', $event)"
                [attr.aria-invalid]="problems().maxItems || null"
                [attr.aria-describedby]="problems().maxItems ? 'max-items-problem' : null"
              />
              @if (problems().maxItems) {
                <p class="problem" id="max-items-problem">{{ messages.maxItems }}</p>
              }
            </div>
            <div class="field">
              <label for="min-return">Minimum profit, % of cost</label>
              <input
                id="min-return"
                inputmode="decimal"
                autocomplete="off"
                [value]="textOf('minReturn')"
                (input)="type('minReturn', $event)"
                [attr.aria-invalid]="problems().minReturn || null"
                [attr.aria-describedby]="problems().minReturn ? 'min-return-problem' : null"
              />
              @if (problems().minReturn) {
                <p class="problem" id="min-return-problem">{{ messages.minReturn }}</p>
              }
            </div>
            <div class="field">
              <label for="route">Route</label>
              <select id="route" (change)="chooseRoute($event)">
                @for (option of routeOptions; track option.id) {
                  <option [value]="option.id" [selected]="option.id === settings().route">{{ option.name }}</option>
                }
              </select>
            </div>
          </fieldset>

          <fieldset>
            <legend>Your skills</legend>
            @for (skill of skills; track skill.key) {
              <div class="field">
                <label [for]="skill.key">{{ skill.name }}</label>
                <select [id]="skill.key" (change)="chooseSkill(skill.key, $event)">
                  @for (level of levels; track level) {
                    <option [value]="level" [selected]="level === settings().skills[skill.key]">{{ level }}</option>
                  }
                </select>
              </div>
            }
          </fieldset>

          <fieldset>
            <legend>Your standings in {{ destination() }}</legend>
            <div class="field">
              <label for="faction">Faction standing</label>
              <input
                id="faction"
                autocomplete="off"
                [value]="textOf('faction')"
                (input)="type('faction', $event)"
                [attr.aria-invalid]="problems().faction || null"
                [attr.aria-describedby]="problems().faction ? 'faction-problem standings-hint' : 'standings-hint'"
              />
              @if (problems().faction) {
                <p class="problem" id="faction-problem">{{ messages.faction }}</p>
              }
            </div>
            <div class="field">
              <label for="corporation">Corporation standing</label>
              <input
                id="corporation"
                autocomplete="off"
                [value]="textOf('corporation')"
                (input)="type('corporation', $event)"
                [attr.aria-invalid]="problems().corporation || null"
                [attr.aria-describedby]="
                  problems().corporation ? 'corporation-problem standings-hint' : 'standings-hint'
                "
              />
              @if (problems().corporation) {
                <p class="problem" id="corporation-problem">{{ messages.corporation }}</p>
              }
            </div>
            <p class="hint" id="standings-hint">
              With the owners of the hub's station. Use the base value, before skills.
            </p>
          </fieldset>
        </div>
      </details>
    </form>
  `,
})
export class TripForm {
  /** The visitor asked for a plan and every field is good. */
  readonly plan = output();

  readonly #service = inject(SettingsService);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly options = viewChild.required<ElementRef<HTMLDetailsElement>>('options');
  protected readonly settings = this.#service.settings;

  protected readonly messages = PROBLEMS;
  protected readonly hubs = HUB_IDS.map((id) => ({ id, name: HUBS[id].name }));
  protected readonly levels = [0, 1, 2, 3, 4, 5];
  protected readonly sellOptions: { id: Settings['sell']; name: string }[] = [
    { id: 'list', name: 'List and wait' },
    { id: 'now', name: 'Sell right away' },
  ];
  protected readonly routeOptions: { id: Settings['route']; name: string }[] = [
    { id: 'highSec', name: 'High-sec only' },
    { id: 'shortest', name: 'Shortest' },
  ];
  protected readonly updateOptions: { id: TripSettings['updates']; name: string }[] = [
    { id: 'rarely', name: 'Rarely' },
    { id: 'daily', name: 'Daily' },
    { id: 'often', name: 'Often' },
  ];
  protected readonly skills: { key: keyof Skills; name: string }[] = [
    { key: 'accounting', name: 'Accounting' },
    { key: 'brokerRelations', name: 'Broker Relations' },
    { key: 'advancedBrokerRelations', name: 'Advanced Broker Relations' },
  ];

  readonly #chosenFrom = computed(() => this.settings().from);
  readonly #chosenTo = computed(() => this.settings().to);
  /**
   * Choices on screen. They reach the settings only while the two hubs differ. They start again only
   * when the hubs in the settings change, so that typing elsewhere doesn't undo a choice.
   */
  protected readonly from = linkedSignal<HubId>(() => this.#chosenFrom());
  protected readonly to = linkedSignal<HubId>(() => this.#chosenTo());
  protected readonly sameHub = computed(() => this.from() === this.to());
  protected readonly destination = computed(() => HUBS[this.settings().to].name);

  /** What has been typed and not replaced by a saved value. */
  readonly #typed = signal<Partial<Record<TextField, string>>>({});
  protected readonly problems = computed(() => {
    const typed = this.#typed();
    const isBad = (field: TextField) => typed[field] !== undefined && this.#read(field, typed[field]) === null;
    return {
      cargo: isBad('cargo'),
      budget: isBad('budget'),
      maxItems: isBad('maxItems'),
      minReturn: isBad('minReturn'),
      faction: isBad('faction'),
      corporation: isBad('corporation'),
    };
  });

  protected textOf(field: TextField): string {
    return this.#typed()[field] ?? this.#savedText(field);
  }

  protected type(field: TextField, event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.#typed.update((typed) => ({ ...typed, [field]: text }));
    const value = this.#read(field, text);
    if (value === null) return;
    if (field === 'cargo') this.#service.change({ cargoM3: value });
    else if (field === 'budget') this.#service.change({ budgetIsk: value });
    else if (field === 'maxItems') this.#service.change({ maxItems: value });
    else if (field === 'minReturn') this.#service.change({ minReturn: value });
    else this.#service.changeStandings(this.settings().to, { [field]: value } as Partial<Standings>);
  }

  protected chooseHub(end: 'from' | 'to', event: Event): void {
    this[end].set((event.target as HTMLSelectElement).value as HubId);
    if (this.sameHub()) return;
    this.#service.change({ from: this.from(), to: this.to() });
    // Standings belong to the destination, so show what is saved for it.
    this.#typed.update((typed) => ({ ...typed, faction: undefined, corporation: undefined }));
  }

  protected chooseSell(event: Event): void {
    this.#service.change({ sell: (event.target as HTMLSelectElement).value as Settings['sell'] });
  }

  protected chooseRoute(event: Event): void {
    this.#service.change({ route: (event.target as HTMLSelectElement).value as Settings['route'] });
  }

  protected chooseUpdates(event: Event): void {
    this.#service.change({ updates: (event.target as HTMLSelectElement).value as TripSettings['updates'] });
  }

  protected chooseSkill(skill: keyof Skills, event: Event): void {
    const level = Number((event.target as HTMLSelectElement).value);
    this.#service.change({ skills: { ...this.settings().skills, [skill]: level } });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const bad = this.#element.nativeElement.querySelector<HTMLElement>('[aria-invalid]');
    if (!bad) return this.plan.emit();
    const options = this.options().nativeElement;
    if (options.contains(bad)) options.open = true;
    bad.focus();
  }

  #savedText(field: TextField): string {
    const { cargoM3, budgetIsk, maxItems, minReturn, standings, to } = this.settings();
    if (field === 'cargo') return formatNumber(cargoM3);
    if (field === 'budget') return amountText(budgetIsk);
    if (field === 'maxItems') return String(maxItems);
    if (field === 'minReturn') return minReturnText(minReturn);
    return String(standings[to][field]);
  }

  /** The value to save, or null if the text isn't a good one. */
  #read(field: TextField, text: string): number | null {
    if (field === 'cargo' || field === 'budget') return parseAmount(text);
    if (field === 'maxItems') return parseMaxItems(text);
    if (field === 'minReturn') return parseMinReturn(text);
    const value = parseNumber(text);
    return value !== null && isStanding(value) ? value : null;
  }
}
