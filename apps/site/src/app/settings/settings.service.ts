import { inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HUB_IDS } from '@evehauler/trading';
import type { HubId, Skills, Standings, TripSettings } from '@evehauler/trading';

/** What a visitor has chosen. Standings are kept for every hub, because each belongs to someone else. */
export type Settings = Omit<TripSettings, 'standings'> & {
  standings: Record<HubId, Standings>;
  /** Changes only the description of the route, never the plan. */
  route: 'highSec' | 'shortest';
};

export const STORAGE_KEY = 'evehauler-settings';
export const MOST_ITEMS = 50;
export const HIGHEST_RETURN = 10;

const noStandings = (): Settings['standings'] => ({
  jita: { faction: 0, corporation: 0 },
  amarr: { faction: 0, corporation: 0 },
  dodixie: { faction: 0, corporation: 0 },
  rens: { faction: 0, corporation: 0 },
  hek: { faction: 0, corporation: 0 },
});

export const DEFAULT_SETTINGS: Settings = {
  from: 'jita',
  to: 'dodixie',
  cargoM3: 60_000,
  budgetIsk: 2e9,
  maxItems: 10,
  minReturn: 0.1,
  sell: 'list',
  updates: 'rarely',
  route: 'highSec',
  skills: { accounting: 0, brokerRelations: 0, advancedBrokerRelations: 0 },
  standings: noStandings(),
};

@Injectable({ providedIn: 'root' })
export class SettingsService {
  readonly #inBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly #settings = signal<Settings>(this.#read());
  readonly settings = this.#settings.asReadonly();

  change(change: Partial<Settings>): void {
    this.#settings.update((settings) => ({ ...settings, ...change }));
    this.#save();
  }

  changeStandings(hub: HubId, change: Partial<Standings>): void {
    const { standings } = this.#settings();
    this.change({ standings: { ...standings, [hub]: { ...standings[hub], ...change } } });
  }

  #read(): Settings {
    if (!this.#inBrowser) return DEFAULT_SETTINGS;
    try {
      return checked(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  #save(): void {
    if (!this.#inBrowser) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.#settings()));
    } catch {
      // Private windows can refuse storage. The settings still work until the page is closed.
    }
  }
}

export const isMaxItems = (value: number) => Number.isInteger(value) && value >= 1 && value <= MOST_ITEMS;
export const isMinReturn = (value: number) => value >= 0 && value <= HIGHEST_RETURN;
export const isStanding = (value: number) => value >= -10 && value <= 10;
const isSkill = (value: number) => Number.isInteger(value) && value >= 0 && value <= 5;
const isAboveZero = (value: number) => value > 0 && Number.isFinite(value);

/** Uses each saved value that is still good, and the default for any that isn't. */
function checked(saved: unknown): Settings {
  const values = asRecord(saved);
  const number = (from: Record<string, unknown>, key: string, isGood: (value: number) => boolean, other: number) => {
    const value = from[key];
    return typeof value === 'number' && isGood(value) ? value : other;
  };
  const oneOf = <T extends string>(value: unknown, options: readonly T[], other: T): T =>
    options.find((option) => option === value) ?? other;

  const defaults = DEFAULT_SETTINGS;
  const from = oneOf(values['from'], HUB_IDS, defaults.from);
  const to = oneOf(values['to'], HUB_IDS, defaults.to);
  const savedSkills = asRecord(values['skills']);
  const skill = (key: keyof Skills) => number(savedSkills, key, isSkill, 0);
  const standings = noStandings();
  for (const hub of HUB_IDS) {
    const atHub = asRecord(asRecord(values['standings'])[hub]);
    standings[hub] = {
      faction: number(atHub, 'faction', isStanding, 0),
      corporation: number(atHub, 'corporation', isStanding, 0),
    };
  }
  return {
    ...(from === to ? { from: defaults.from, to: defaults.to } : { from, to }),
    cargoM3: number(values, 'cargoM3', isAboveZero, defaults.cargoM3),
    budgetIsk: number(values, 'budgetIsk', isAboveZero, defaults.budgetIsk),
    maxItems: number(values, 'maxItems', isMaxItems, defaults.maxItems),
    minReturn: number(values, 'minReturn', isMinReturn, defaults.minReturn),
    sell: oneOf(values['sell'], ['list', 'now'] as const, defaults.sell),
    updates: oneOf(values['updates'], ['rarely', 'daily', 'often'] as const, defaults.updates),
    route: oneOf(values['route'], ['highSec', 'shortest'] as const, defaults.route),
    skills: {
      accounting: skill('accounting'),
      brokerRelations: skill('brokerRelations'),
      advancedBrokerRelations: skill('advancedBrokerRelations'),
    },
    standings,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
