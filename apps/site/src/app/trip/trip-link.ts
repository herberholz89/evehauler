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

const LEFT_OUT = 'items to leave out';

/** Items left out belong only in a link that is copied, because the page's own address would keep them for good. */
export function tripLink(settings: LinkSettings, leftOut: readonly number[] = []): { path: string; query: string } {
  const query = new URLSearchParams({
    cargo: formatPlain(settings.cargoM3),
    budget: formatPlain(settings.budgetIsk),
    sell: nameOf(SELL, settings.sell),
    updates: nameOf(UPDATES, settings.updates),
    items: String(settings.maxItems),
    return: minReturnText(settings.minReturn),
    route: nameOf(ROUTES, settings.route),
  });
  if (leftOut.length > 0) query.set('without', leftOut.join('-'));
  return { path: `/haul/${settings.from}/${settings.to}`, query: query.toString() };
}

/**
 * Uses the default for each bad value and names it. Values that are missing are left out. `leftOut` holds
 * type IDs, and is missing when the link says nothing about them.
 */
export function readTripLink(
  from: HubId,
  to: HubId,
  query: URLSearchParams,
): { values: Partial<LinkSettings>; leftOut?: number[]; ignored: string[] } {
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
  const without = query.get('without');
  if (without === null) return { values, ignored };
  const leftOut = parseItems(without);
  if (!leftOut) ignored.push(LEFT_OUT);
  return { values, leftOut: leftOut ?? [], ignored };
}

function parseItems(text: string): number[] | null {
  return /^[1-9]\d{0,9}(-[1-9]\d{0,9})*$/.test(text) ? [...new Set(text.split('-').map(Number))] : null;
}

/** What to tell the visitor about the bad values in a link. */
export function ignoredText(ignored: string[]): string {
  const settings = ignored.filter((name) => name !== LEFT_OUT);
  const sentences = settings.length > 0 ? [ignoredSettingsText(settings)] : [];
  if (settings.length < ignored.length) {
    const whose = settings.length > 0 ? 'Its' : "This link's";
    sentences.push(`${whose} list of items to leave out can't be used, so nothing was left out.`);
  }
  return sentences.join(' ');
}

function ignoredSettingsText(settings: string[]): string {
  const names = settings.map((name) => (name.startsWith('how') ? `a choice of ${name}` : `a ${name}`));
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
