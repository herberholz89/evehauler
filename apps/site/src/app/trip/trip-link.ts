/** Writes and reads the address of a trip, such as /haul/jita/dodixie?cargo=60000&budget=2000000000. */

import { HUBS } from '@evehauler/trading';
import type { HubId } from '@evehauler/trading';
import { formatPlain, parseAmount } from '../settings/amount';
import { DEFAULT_SETTINGS, minReturnText, parseMaxItems, parseMinReturn } from '../settings/settings.service';
import type { LinkSettings } from '../settings/settings.service';
import { SITE_NAME } from '../site';

const SELL: [inLink: string, sell: LinkSettings['sell']][] = [
  ['list', 'list'],
  ['now', 'now'],
];
const UPDATES: [inLink: string, updates: LinkSettings['updates']][] = [
  ['rarely', 'rarely'],
  ['daily', 'daily'],
  ['often', 'often'],
];
const ROUTES: [inLink: string, route: LinkSettings['route']][] = [
  ['safe', 'highSec'],
  ['short', 'shortest'],
];

export function tripLink(settings: LinkSettings): { path: string; query: string } {
  const query = new URLSearchParams({
    cargo: formatPlain(settings.cargoM3),
    budget: formatPlain(settings.budgetIsk),
    sell: nameOf(SELL, settings.sell),
    updates: nameOf(UPDATES, settings.updates),
    items: String(settings.maxItems),
    return: minReturnText(settings.minReturn),
    route: nameOf(ROUTES, settings.route),
  });
  return { path: `/haul/${settings.from}/${settings.to}`, query: query.toString() };
}

/** Uses the default for each bad value and names it. Values that are missing are left out. */
export function readTripLink(
  from: HubId,
  to: HubId,
  query: URLSearchParams,
): { values: Partial<LinkSettings>; ignored: string[] } {
  const values: Partial<LinkSettings> = { from, to };
  const ignored: string[] = [];
  const read = <K extends keyof LinkSettings>(
    param: string,
    key: K,
    name: string,
    parse: (text: string) => LinkSettings[K] | null,
  ) => {
    const text = query.get(param);
    if (text === null) return;
    const value = parse(text);
    if (value === null) ignored.push(name);
    values[key] = value ?? DEFAULT_SETTINGS[key];
  };
  read('cargo', 'cargoM3', 'cargo space', parseAmount);
  read('budget', 'budgetIsk', 'budget', parseAmount);
  read('sell', 'sell', 'how to sell', (text) => valueOf(SELL, text));
  read('updates', 'updates', 'how often you update orders', (text) => valueOf(UPDATES, text));
  read('items', 'maxItems', 'shopping list length', parseMaxItems);
  read('return', 'minReturn', 'minimum profit', parseMinReturn);
  read('route', 'route', 'route', (text) => valueOf(ROUTES, text));
  return { values, ignored };
}

/** What to tell the visitor about the bad values in a link. */
export function ignoredText(ignored: string[]): string {
  if (ignored.length === 0) return '';
  const names = ignored.map((name) => (name.startsWith('how') ? `a choice of ${name}` : `a ${name}`));
  // British English has no comma before "and".
  const list = new Intl.ListFormat('en-GB').format(names);
  const usual = names.length === 1 ? 'the usual one is' : 'the usual ones are';
  return `This link had ${list} that can't be used, so ${usual} shown.`;
}

export function tripTitle(from: HubId, to: HubId): string {
  return `${HUBS[from].name} to ${HUBS[to].name} trip planner – ${SITE_NAME}`;
}

const nameOf = <T>(names: [string, T][], value: T) => names.find(([, one]) => one === value)?.[0] ?? '';
const valueOf = <T>(names: [string, T][], text: string) => names.find(([name]) => name === text)?.[1] ?? null;
