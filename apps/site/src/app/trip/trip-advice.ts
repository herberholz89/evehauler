/** What the results say in words. */

import { bestSale, evaluate, payingOrders, plannedPrice } from '@evehauler/trading';
import type {
  HiddenReason,
  HubFile,
  ItemPrices,
  LeftOutReason,
  Line,
  RouteKey,
  StaticFile,
  Trip,
  TripSettings,
  TripWarning,
} from '@evehauler/trading';
import { formatExact, formatIsk, formatNumber } from '../settings/amount';

const LEFT_OUT: Record<LeftOutReason, string> = {
  contested: 'Too much competition if you rarely update orders',
  'too-big': 'Bigger than your cargo space',
  'too-expensive': 'One costs more than your budget',
  'did-not-fit': 'Other items are a better fit',
};
const HIDDEN: Record<HiddenReason, string> = {
  'rarely-sells': 'rarely sells',
  'stock-ahead': 'too much stock and competition',
  'high-price-only': "only profitable at today's unusually high price",
  'unclear-price': 'no reliable sale price',
  'too-slow': 'would take more than 5 days to sell',
  'low-return': 'profit is below your minimum',
  'minimum-too-high': 'buyers want more units than you can bring',
};

/** Names the shortest route only when it leaves high-sec, because otherwise both are equally long. */
export function routeText({ highSec, shortest }: StaticFile['routes'][RouteKey]): string {
  const count = `${highSec.jumps} ${highSec.jumps === 1 ? 'jump' : 'jumps'}`;
  const { jumps, lowestSecurity } = shortest;
  if (lowestSecurity >= 0.5) return `${count}, all high-sec`;
  const space = lowestSecurity > 0 ? 'low-sec' : 'null-sec';
  return `${count} in high-sec, or ${jumps} through ${space} (lowest ${lowestSecurity.toFixed(1)})`;
}

export function warningText(warning: TripWarning): string {
  if (warning.kind === 'stock-listed') {
    const { items } = warning;
    const { name, days } = items[0] ?? { name: '', days: 0 };
    return items.length === 1
      ? `${name} already has ${daysOfSales(days)} listed near the cheapest price. If you're undercut, it could sell slowly.`
      : `${formatNumber(items.length)} items already have over 5 days of sales listed near the cheapest price. ` +
          `${name} has the most, with ${shortDays(days)} days. If you're undercut, they could sell slowly.`;
  }
  const share = percent(warning.share);
  if (warning.kind === 'one-item') {
    return `${warning.name} is ${share} of what you'll spend. If its price drops, much of your money is at risk.`;
  }
  return warning.orders === 1
    ? `One buy order brings ${share} of the profit. If it's filled before you arrive, you'll earn much less.`
    : `Two buy orders bring ${share} of the profit. If they're filled before you arrive, you'll earn much less.`;
}

/** What a warning says, for knowing whether one that was closed has something new. Amounts may change. */
export function warningTopics(warning: TripWarning): string[] {
  if (warning.kind === 'one-item') return [`${warning.kind}-${warning.typeId}`];
  if (warning.kind === 'few-buyers') return [`${warning.kind}-${[...warning.typeIds].sort().join('-')}`];
  return warning.items.map(({ typeId }) => `${warning.kind}-${typeId}`);
}

/** The items a warning is about, for leaving them out. A warning about buy orders isn't about an item. */
export function warningItems(warning: TripWarning): { typeId: number; name: string; detail: string }[] {
  if (warning.kind === 'one-item') return [{ typeId: warning.typeId, name: warning.name, detail: '' }];
  if (warning.kind === 'few-buyers') return [];
  return warning.items.map(({ typeId, name, days }) => ({ typeId, name, detail: daysOfSales(days) }));
}

/** What leaving items out, or putting them back, did to the profit. */
export function changeText(change: 'Left out' | 'Put back', names: string[], before: number, after: number): string {
  const what = names.length === 1 ? (names[0] ?? '') : `${formatNumber(names.length)} items`;
  const [from, to] = [formatIsk(before), formatIsk(after)];
  return `${change} ${what}. Expected profit ${from === to ? `stays at ${to}` : `went from ${from} to ${to}`}.`;
}

/** With nothing loaded, a trade that didn't fit is one where the few units that fit don't pay. */
export function leftOutText(reason: LeftOutReason, isEmpty: boolean): string {
  return isEmpty && reason === 'did-not-fit' ? 'Needs more units than you can bring' : LEFT_OUT[reason];
}

/** Follows the number of items, as in "12 rarely sells". */
export function hiddenText(reason: HiddenReason): string {
  return HIDDEN[reason];
}

/** The numbers that hid one item. */
export function hiddenDetail(
  reason: HiddenReason,
  source: ItemPrices,
  destination: ItemPrices | undefined,
  settings: TripSettings,
): string {
  // Only an item that never sells there has no prices.
  if (!destination || reason === 'rarely-sells') return `sold on ${destination?.daysSold14 ?? 0} of the last 14 days`;
  const { nearStock, soldPerDay, updated24h, usualPrice, medianAverage } = destination;
  switch (reason) {
    case 'stock-ahead': {
      const updated = `${formatNumber(updated24h)} orders updated in 24 hours`;
      return soldPerDay === 0
        ? `${formatNumber(nearStock)} listed near the cheapest price, but 0 sold a day, ${updated}`
        : `${daysOfSales(nearStock / soldPerDay)} listed near the cheapest price, ${updated}`;
    }
    case 'high-price-only': {
      const [now, usual] = twoPrices(destination.sell[0]?.[0] ?? usualPrice, usualPrice);
      return `${now} now, usually ${usual}`;
    }
    case 'unclear-price': {
      const [usual, average] = twoPrices(usualPrice, medianAverage);
      return `usually ${usual} at most, but ${average} on average`;
    }
    case 'too-slow':
      return `${soldPerDay > 0 && soldPerDay < 0.01 ? 'under 0.01' : formatNumber(soldPerDay)} sold a day`;
    case 'low-return': {
      const best = bestSale(source, destination, settings)?.[0];
      const sale = settings.sell === 'now' && best !== undefined ? best : plannedPrice(destination);
      const [buy, sell] = twoPrices(source.sell[0]?.[0] ?? 0, sale);
      return `buy at ${buy}, sell at ${sell}`;
    }
    case 'minimum-too-high': {
      const minimums = payingOrders(source, destination, settings).map(([, , minimum]) => minimum);
      return `smallest order takes ${formatNumber(Math.min(...minimums))}`;
    }
  }
}

/** Names whichever of the visitor's own limits rules out the most trades. The first wins a tie. */
export function emptyAdvice(
  { others, hidden }: Trip,
  source: HubFile,
  destination: HubFile,
  settings: TripSettings,
): string {
  /** Only these are worth a change of settings. The rest would stay hidden. */
  const shownWith = (reason: HiddenReason, change: Partial<TripSettings>) =>
    hidden[reason].filter((item) => {
      const here = source.items[item.typeId];
      const there = destination.items[item.typeId];
      return here && evaluate(item, here, there, { ...settings, ...change }).kind === 'candidate';
    }).length;
  const leftOut = (reason: LeftOutReason) => others.filter((other) => other.reason === reason).map(({ line }) => line);
  const tooExpensive = leftOut('too-expensive');
  const tooBig = leftOut('too-big');
  // The rest would still be left out, as too big or too expensive.
  const contested = leftOut('contested').filter(
    (line) => line.item.volume <= settings.cargoM3 && unitCost(line) <= settings.budgetIsk,
  );
  const limits: { count: number; text(isOne: boolean, trades: string): string }[] = [
    {
      count: tooExpensive.length,
      text: (isOne, trades) =>
        `${trades} ${isOne ? 'costs' : 'cost'} more than your budget. ` +
        `${isOne ? 'It' : 'The cheapest'} needs ${formatIsk(roundedUp(Math.min(...tooExpensive.map(unitCost))))}.`,
    },
    {
      count: tooBig.length,
      text: (isOne, trades) =>
        `${trades} ${isOne ? 'is' : 'are'} too big for your cargo space. ` +
        `${isOne ? 'It' : 'The smallest'} needs ${formatNumber(Math.min(...tooBig.map(({ item }) => item.volume)))} m³.`,
    },
    {
      count: contested.length,
      text: (isOne, trades) =>
        `${trades} ${isOne ? 'has' : 'have'} too much competition for orders you rarely update. ` +
        `Choose Daily or Often to see ${isOne ? 'it' : 'them'}.`,
    },
    {
      count: shownWith('low-return', { minReturn: 0 }),
      text: (isOne, trades) =>
        `${trades} ${isOne ? 'earns' : 'earn'} less than your minimum profit of ${formatNumber(settings.minReturn * 100)}%. ` +
        `Lower it to see ${isOne ? 'this one' : 'them'}.`,
    },
    {
      // Those that didn't fit are counted here for the same reason as in `leftOutText`.
      count: shownWith('minimum-too-high', { cargoM3: Infinity, budgetIsk: Infinity }) + leftOut('did-not-fit').length,
      text: (isOne, trades) =>
        `${trades} ${isOne ? 'needs' : 'need'} more units than you can bring. More cargo space or budget may help.`,
    },
  ];
  const most = Math.max(...limits.map(({ count }) => count));
  const limit = limits.find(({ count }) => count === most);
  if (!limit || most === 0) return 'Nothing on this route sells well enough right now. Try another pair of hubs.';
  return limit.text(most === 1, `${formatNumber(most)} ${most === 1 ? 'trade' : 'trades'}`);
}

/** As in "12 days of sales", with a decimal below 10. */
export function daysOfSales(days: number): string {
  const text = shortDays(days);
  return `${text} ${text === '1' ? 'day' : 'days'} of sales`;
}

function shortDays(days: number): string {
  return formatNumber(Number(days.toFixed(days < 10 ? 1 : 0)));
}

function unitCost({ levels }: Line): number {
  return levels[0]?.[0] ?? Infinity;
}

/** To the three digits that are shown, so that a budget of the amount shown is enough. */
function roundedUp(value: number): number {
  if (value < 1_000) return value;
  const step = 10 ** (Math.floor(Math.log10(value)) - 2);
  return Math.ceil(value / step) * step;
}

/** In full if they would otherwise look the same. */
function twoPrices(a: number, b: number): [string, string] {
  const short: [string, string] = [formatIsk(a), formatIsk(b)];
  return short[0] === short[1] ? [`${formatExact(a)} ISK`, `${formatExact(b)} ISK`] : short;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}
