/** Picks what to load. Section 5.8 of the design. */

import {
  evaluate,
  isCrowded,
  keptAfterFees,
  largestGoodQuantity,
  meetsReturn,
  priceLine,
  purchase,
  sellable,
} from './evaluate.ts';
import type { Candidate, Competition, HiddenReason, Line, TripSettings } from './evaluate.ts';
import type { BuyOrder, HubFile, ItemInfo } from './files.ts';

export type LeftOutReason = 'contested' | 'too-big' | 'too-expensive' | 'did-not-fit';

export interface Trip {
  load: Line[];
  others: { line: Line; reason: LeftOutReason }[];
  /** In type ID order. */
  hidden: Record<HiddenReason, ItemInfo[]>;
  profit: number;
  cost: number;
  volume: number;
}

/** How much a trade counts when choosing the load. The profit shown is never changed. */
const RANKING_WEIGHT: Record<TripSettings['updates'], Record<Competition, number>> = {
  rarely: { Low: 1, Medium: 0.5, High: 0 },
  daily: { Low: 1, Medium: 1, High: 0.5 },
  often: { Low: 1, Medium: 1, High: 1 },
};

/** The same for an item with a lot of stock already listed, which is undercut more often. */
const CROWDED_WEIGHT: Record<TripSettings['updates'], number> = { rarely: 0.5, daily: 1, often: 1 };

/** How many of the greedy results are improved. */
const STARTS = 2;
/** How many items the search of combinations covers, and how long it may take. */
const SEARCH_POOL = 12;
const SEARCH_STEPS = 20_000;
/** How many of the best items left out are tried in place of a loaded one. */
const SWAP_POOL = 50;
/** How many times swapping may look at an item, so that long loads don't keep the visitor waiting. */
const SWAP_STEPS = 600_000;

export function planTrip(items: ItemInfo[], source: HubFile, destination: HubFile, settings: TripSettings): Trip {
  const hidden: Record<HiddenReason, ItemInfo[]> = {
    'rarely-sells': [],
    'stock-ahead': [],
    'high-price-only': [],
    'unclear-price': [],
    'too-slow': [],
    'low-return': [],
    'minimum-too-high': [],
  };
  const candidates: Candidate[] = [];
  for (const item of [...items].sort((a, b) => a.typeId - b.typeId)) {
    const prices = source.items[item.typeId];
    if (!prices) continue;
    const verdict = evaluate(item, prices, destination.items[item.typeId], settings);
    if (verdict.kind === 'hidden') hidden[verdict.reason].push(item);
    if (verdict.kind === 'candidate') candidates.push(verdict.candidate);
  }

  const options = candidates.map((candidate) => new Option(candidate, rankingWeight(candidate, settings), settings));
  const quantities = chooseLoad(
    options.filter((option) => option.weight > 0 && option.alone > 0),
    settings,
  );

  const load: Line[] = [];
  const others: Trip['others'] = [];
  for (const option of options) {
    const { candidate, alone } = option;
    const quantity = quantities.get(option);
    if (quantity) load.push(priceLine(candidate, quantity, settings));
    else {
      const line = priceLine(candidate, alone || candidate.limit, settings);
      others.push({ line, reason: leftOutReason(option, settings) });
    }
  }
  load.sort(byProfit);
  others.sort((a, b) => byProfit(a.line, b.line));

  const total = (key: 'profit' | 'cost' | 'volume') => load.reduce((sum, line) => sum + line[key], 0);
  return { load, others, hidden, profit: total('profit'), cost: total('cost'), volume: total('volume') };
}

function rankingWeight({ competition, listedDays }: Candidate, { sell, updates }: TripSettings): number {
  // Nobody can undercut a sale to a buy order.
  if (sell === 'now') return 1;
  const weight = RANKING_WEIGHT[updates][competition];
  return isCrowded(listedDays) ? Math.min(weight, CROWDED_WEIGHT[updates]) : weight;
}

function leftOutReason({ candidate, weight }: Option, { cargoM3, budgetIsk }: TripSettings): LeftOutReason {
  if (weight === 0) return 'contested';
  if (candidate.item.volume > cargoM3) return 'too-big';
  const cheapest = candidate.levels[0]?.[0] ?? 0;
  return cheapest > budgetIsk ? 'too-expensive' : 'did-not-fit';
}

function byProfit(a: Line, b: Line): number {
  return b.profit - a.profit || a.item.typeId - b.item.typeId;
}

/** A candidate with its running totals, so quantities can be compared quickly. */
class Option {
  readonly candidate: Candidate;
  readonly weight: number;
  /** One unit's volume and lowest price: an option that exceeds the room left in either can't be added. */
  readonly volume: number;
  readonly cheapest: number;
  /** The quantity that would be loaded if this were the only item. */
  readonly alone: number;
  /** No unit can earn more than this, whatever the quantity. */
  readonly mostPerUnit: number;
  readonly #settings: TripSettings;
  readonly #lines = new Map<number, { cost: number; value: number }>();
  readonly #good = new Map<number, number>();
  readonly #sellable = new Map<number, number>();
  readonly #amounts = new Map<number, readonly number[]>();

  constructor(candidate: Candidate, weight: number, settings: TripSettings) {
    this.candidate = candidate;
    this.weight = weight;
    this.#settings = settings;
    const { item, levels, sellPrice } = candidate;
    this.volume = item.volume;
    this.cheapest = levels[0]?.[0] ?? 0;
    this.mostPerUnit = weight * (sellPrice * keptAfterFees(settings) - (levels[0]?.[0] ?? sellPrice));
    this.alone = this.most(settings.cargoM3, settings.budgetIsk);
  }

  /** The largest quantity that fits and still gives the minimum return, or 0. */
  most(space: number, budget: number): number {
    const { limit, item } = this.candidate;
    let quantity = item.volume > 0 ? Math.min(limit, Math.floor(space / item.volume)) : limit;
    if (quantity < 1) return 0;
    if (this.cost(quantity) > budget) quantity = this.#affordable(budget);
    quantity = this.#mostSellable(quantity);
    if (quantity === 0 || this.value(quantity) > 0) return quantity;
    return this.candidate.buyers.length > 0 ? this.#largestGood(quantity) : 0;
  }

  cost(quantity: number): number {
    return this.#line(quantity).cost;
  }

  /** Profit as counted for ranking, or 0 if it misses the minimum return or some units can't be sold without a loss. */
  value(quantity: number): number {
    return this.#line(quantity).value;
  }

  /** The quantities worth trying when this many fit. The search asks for the same ones thousands of times. */
  amounts(most: number): readonly number[] {
    let known = this.#amounts.get(most);
    if (!known) {
      known = amountsToTry(this.candidate, most);
      this.#amounts.set(most, known);
    }
    return known;
  }

  #line(quantity: number): { cost: number; value: number } {
    if (quantity === 0) return { cost: 0, value: 0 };
    let known = this.#lines.get(quantity);
    if (!known) {
      known = this.#priced(quantity);
      this.#lines.set(quantity, known);
    }
    return known;
  }

  #priced(quantity: number): { cost: number; value: number } {
    if (this.#mostSellable(quantity) < quantity) {
      return { cost: purchase(this.candidate.levels, quantity).cost, value: 0 };
    }
    const line = priceLine(this.candidate, quantity, this.#settings);
    return { cost: line.cost, value: meetsReturn(line, this.#settings) ? line.profit * this.weight : 0 };
  }

  #mostSellable(quantity: number): number {
    let known = this.#sellable.get(quantity);
    if (known === undefined) {
      known = sellable(this.candidate, quantity);
      this.#sellable.set(quantity, known);
    }
    return known;
  }

  /** Too few units for one order's minimum go to orders that pay less, so fewer still can be better. */
  #largestGood(limit: number): number {
    let known = this.#good.get(limit);
    if (known === undefined) {
      known = largestGoodQuantity({ ...this.candidate, limit }, this.#settings);
      this.#good.set(limit, known);
    }
    return known;
  }

  #affordable(budget: number): number {
    // Taking off one cost after another can leave slightly less than 0 of a budget used up exactly.
    if (budget <= 0) return 0;
    let quantity = 0;
    let left = budget;
    for (const [price, available] of this.candidate.levels) {
      const bought = Math.min(available, Math.floor(left / price));
      quantity += bought;
      left -= bought * price;
      if (bought < available) break;
    }
    // Dividing can round up at the edge, so check against the exact cost.
    while (quantity > 0 && this.cost(quantity) > budget) quantity -= 1;
    return quantity;
  }
}

type Quantities = Map<Option, number>;

/**
 * Fills the hold greedily under several weightings of space, budget and item count, then improves
 * the best results by swapping part or all of a loaded item for something else.
 */
function chooseLoad(options: Option[], settings: TripSettings): Quantities {
  const starts = weightings().map((weighting) => {
    const order = rank(options, weighting, settings);
    const quantities = fill(new Map(), order, settings);
    return { order, quantities, value: valueOf(quantities) };
  });
  starts.sort((a, b) => b.value - a.value);

  let best: Quantities = new Map();
  let bestValue = 0;
  for (const { order, quantities } of starts.slice(0, STARTS)) {
    const swapped = improve(quantities, order.slice(0, SWAP_POOL + settings.maxItems), settings);
    const pool = new Set([...order.filter((option) => swapped.has(option)), ...order].slice(0, SEARCH_POOL));
    let improved = searchCombinations(swapped, [...pool], settings);
    // The last item searched takes exactly the room that is left, so with minimums the order matters.
    if (settings.sell === 'now') improved = searchCombinations(improved, [...pool].reverse(), settings);
    const value = valueOf(improved);
    if (isBetter(value, bestValue)) {
      best = improved;
      bestValue = value;
    }
  }
  return best;
}

type Weighting = [space: number, budget: number, slots: number];

function weightings(): Weighting[] {
  const all: Weighting[] = [];
  for (let space = 0; space <= 4; space++) {
    for (let budget = 0; budget <= 4 - space; budget++) all.push([space, budget, 4 - space - budget]);
  }
  return all;
}

function rank(options: Option[], [space, budget, slots]: Weighting, settings: TripSettings): Option[] {
  const scored = options.map((option) => {
    const { alone, candidate } = option;
    const used =
      (space * alone * candidate.item.volume) / settings.cargoM3 +
      (budget * option.cost(alone)) / settings.budgetIsk +
      slots / settings.maxItems;
    return { option, score: option.value(alone) / used };
  });
  scored.sort((a, b) => b.score - a.score || a.option.candidate.item.typeId - b.option.candidate.item.typeId);
  return scored.map(({ option }) => option);
}

/** Adds as much as fits of each option in turn, topping up what is already loaded. */
function fill(start: Quantities, order: Option[], settings: TripSettings): Quantities {
  const quantities = new Map(start);
  let space = settings.cargoM3;
  let budget = settings.budgetIsk;
  // Rounding can hide a unit that just fits, so only clear misses are skipped early.
  const spareSpace = space * 1e-9;
  const spareBudget = budget * 1e-9;
  for (const [option, quantity] of quantities) {
    space -= quantity * option.candidate.item.volume;
    budget -= option.cost(quantity);
  }
  for (const option of order) {
    // Most options are turned away here, so the cheapest test comes first.
    if (option.volume > space + spareSpace || option.cheapest > budget + spareBudget) continue;
    const current = quantities.get(option) ?? 0;
    if (current === 0 && quantities.size >= settings.maxItems) continue;
    if (current === option.candidate.limit) continue;
    const { volume } = option.candidate.item;
    const quantity = option.most(space + current * volume, budget + option.cost(current));
    if (quantity <= current) continue;
    space -= (quantity - current) * volume;
    budget -= option.cost(quantity) - option.cost(current);
    quantities.set(option, quantity);
  }
  return quantities;
}

/** Goes round the loaded items, taking the best swap for each, until a whole round changes nothing. */
function improve(start: Quantities, pool: Option[], settings: TripSettings): Quantities {
  let current = start;
  let steps = SWAP_STEPS;
  for (let changed = true; changed && steps > 0;) {
    changed = false;
    for (const removed of [...current.keys()]) {
      if (!current.has(removed)) continue;
      const swaps = swapsFor(removed, current, pool);
      // Whole swaps only, so the limit gives the same answer every time.
      steps -= swaps.length * pool.length;
      if (steps < 0) break;
      const best = bestOf(swaps, current, pool, settings);
      if (best === current) continue;
      current = best;
      changed = true;
    }
  }
  return current;
}

type Swap = { reduced: Quantities; added: Option };

/** Ways to take out all, half or one of an item and try another first. */
function swapsFor(removed: Option, current: Quantities, pool: Option[]): Swap[] {
  const quantity = current.get(removed) ?? 0;
  return [...new Set([0, Math.floor(quantity / 2), quantity - 1])].flatMap((kept) => {
    const reduced = new Map(current);
    if (kept > 0 && removed.value(kept) > 0) reduced.set(removed, kept);
    else reduced.delete(removed);
    // More of an item that is already at its limit can't be added.
    const useful = pool.filter((added) => added !== removed && current.get(added) !== added.candidate.limit);
    return useful.map((added) => ({ reduced, added }));
  });
}

function bestOf(swaps: Swap[], current: Quantities, pool: Option[], settings: TripSettings): Quantities {
  let best = current;
  let bestValue = valueOf(current);
  for (const { reduced, added } of swaps) {
    const swapped = fill(reduced, [added, ...pool], settings);
    const value = valueOf(swapped);
    if (isBetter(value, bestValue)) {
      best = swapped;
      bestValue = value;
    }
  }
  return best;
}

/**
 * Tries combinations of the given options, skipping any that can't beat the best load so far. It
 * settles small choices exactly, which swaps alone can miss, and gives up after a fixed number of
 * steps on large ones.
 */
function searchCombinations(start: Quantities, options: Option[], settings: TripSettings): Quantities {
  // The most that options from each position on could add: in total, for each m³, and for each ISK.
  const ceilings = [{ total: 0, perM3: 0, perIsk: 0 }];
  for (const option of [...options].reverse()) {
    const next = ceilings[0] ?? { total: 0, perM3: 0, perIsk: 0 };
    const { volume } = option.candidate.item;
    ceilings.unshift({
      total: next.total + option.mostPerUnit * option.candidate.limit,
      perM3: Math.max(next.perM3, volume > 0 ? option.mostPerUnit / volume : Infinity),
      perIsk: Math.max(next.perIsk, option.mostPerUnit / option.cost(1)),
    });
  }

  let best = start;
  let bestValue = valueOf(start);
  let steps = 0;
  const chosen: Quantities = new Map();
  const visit = (position: number, space: number, budget: number, value: number): void => {
    if (isBetter(value, bestValue)) {
      best = new Map(chosen);
      bestValue = value;
    }
    const option = options[position];
    const ceiling = ceilings[position];
    if (!option || !ceiling || chosen.size >= settings.maxItems || ++steps > SEARCH_STEPS) return;
    const room = Math.min(ceiling.total, ceiling.perM3 * space, ceiling.perIsk * budget);
    if (!isBetter(value + room, bestValue)) return;

    for (const quantity of option.amounts(option.most(space, budget))) {
      const added = option.value(quantity);
      if (added <= 0) continue;
      chosen.set(option, quantity);
      visit(
        position + 1,
        space - quantity * option.candidate.item.volume,
        budget - option.cost(quantity),
        value + added,
      );
      chosen.delete(option);
    }
    visit(position + 1, space, budget, value);
  };
  visit(0, settings.cargoM3, settings.budgetIsk, 0);
  return best;
}

/**
 * Every amount when there are few, otherwise quarters. Buy orders with minimums make some amounts
 * much better than their neighbours, so more are tried, and where each order starts and ends.
 */
function amountsToTry(candidate: Candidate, most: number): number[] {
  const few = candidate.buyers.length > 0 ? 24 : 12;
  if (most <= few) return Array.from({ length: most }, (_, i) => most - i);
  const quarters = [1, 0.75, 0.5, 0.25].map((share) => Math.floor(most * share));
  if (candidate.buyers.length === 0) return quarters;
  const amounts = [...quarters, ...buyerTurns(candidate.buyers, most)];
  return [...new Set(amounts.map((amount) => sellable(candidate, Math.min(amount, most))))].sort((a, b) => b - a);
}

/** The quantities at which each buy order starts and ends, and each order's own minimum. */
function buyerTurns(buyers: BuyOrder[], most: number): number[] {
  const turns: number[] = [];
  let units = 0;
  for (const [, wanted, minimum] of buyers) {
    turns.push(minimum);
    const taken = Math.min(most - units, wanted);
    if (taken < minimum) continue;
    turns.push(units + minimum, units + taken);
    units += taken;
  }
  return turns;
}

function valueOf(quantities: Quantities): number {
  let total = 0;
  for (const [option, quantity] of quantities) total += option.value(quantity);
  return total;
}

/** Ignores rounding noise, so equal loads never replace each other. */
function isBetter(value: number, than: number): boolean {
  return value > than + 1e-6 + than * 1e-9;
}
