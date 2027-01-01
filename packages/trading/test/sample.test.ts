/** Plans from real prices, checked by hand in e2e/fixtures/README.md. */

import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseBuyFile, parseHubFile, parsePriceIndex, parseStaticFile, planTrip, withBuyOrders } from '../src/index.ts';
import type { HubId, Trip, TripSettings } from '../src/index.ts';

const settings: TripSettings = {
  from: 'jita',
  to: 'dodixie',
  cargoM3: 60_000,
  budgetIsk: 2e9,
  maxItems: 10,
  minReturn: 0.1,
  sell: 'list',
  updates: 'rarely',
  skills: { accounting: 0, brokerRelations: 0, advancedBrokerRelations: 0 },
  standings: { faction: 0, corporation: 0 },
};

function plan(sample: 'quiet' | 'busy', changes: Partial<TripSettings> = {}): Trip {
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(new URL(`../../../e2e/fixtures/${sample}/${file}`, import.meta.url), 'utf8'));
  const index = parsePriceIndex(read('index.json'));
  const hub = (id: HubId) => {
    const { file, buyFile } = index.hubs[id]!;
    return withBuyOrders(parseHubFile(read(file)), parseBuyFile(read(buyFile!)));
  };
  const trip = { ...settings, ...changes };
  return planTrip(parseStaticFile(read('static.json')).items, hub(trip.from), hub(trip.to), trip);
}
function line(trip: Trip, name: string) {
  const { item, quantity, cost, sellPrice, sales, salesTax, brokerFee, profit, daysToSell, competition } =
    trip.load.find((one) => one.item.name === name)!;
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  return {
    quantity,
    sellPrice,
    cost: cents(cost),
    sales: cents(sales),
    salesTax: cents(salesTax),
    brokerFee: cents(brokerFee),
    profit: cents(profit),
    volume: cents(item.volume * quantity),
    daysToSell: cents(daysToSell),
    competition,
  };
}
const soldTo = (trip: Trip, name: string) => trip.load.find((one) => one.item.name === name)!.soldTo;
const amarrToJita = { from: 'amarr', to: 'jita', sell: 'now', minReturn: 0.02, maxItems: 1 } as const;
const summary = (trip: Trip) => trip.load.map((one) => `${one.quantity} ${one.item.name}: ${Math.round(one.profit)}`);

test('matches the hand calculations for the quiet sample', () => {
  const trip = plan('quiet');
  expect(line(trip, 'Cryostatic Estimator')).toEqual({
    quantity: 17,
    sellPrice: 4_698_500,
    cost: 59_230_000,
    sales: 79_874_500,
    salesTax: 5_990_587.5,
    brokerFee: 2_396_235,
    profit: 12_257_677.5,
    volume: 1.7,
    daysToSell: 0.59,
    competition: 'Low',
  });
  expect(line(trip, 'Pulse-Mimic Circuitry')).toEqual({
    quantity: 1_994,
    sellPrice: 50_635,
    cost: 79_899_580,
    sales: 100_966_190,
    salesTax: 7_572_464.25,
    brokerFee: 3_028_985.7,
    profit: 10_465_160.05,
    volume: 19.94,
    daysToSell: 0.24,
    competition: 'Low',
  });
});

test('matches the hand calculation for the busy sample', () => {
  // It returns 7.5%, so it needs a lower minimum than the default.
  expect(line(plan('busy', { minReturn: 0.05 }), 'Sisters Expanded Probe Launcher')).toEqual({
    quantity: 8,
    sellPrice: 38_160_000,
    cost: 254_240_000,
    sales: 305_280_000,
    salesTax: 22_896_000,
    brokerFee: 9_158_400,
    profit: 18_985_600,
    volume: 40,
    daysToSell: 0.59,
    competition: 'Medium',
  });
});

test('matches the hand calculation for one buy order that runs out first', () => {
  const trip = plan('busy', { sell: 'now' });
  expect(line(trip, 'Liquid Ozone')).toEqual({
    quantity: 93_722,
    sellPrice: 100,
    cost: 7_669_267.18,
    sales: 9_372_200,
    salesTax: 702_915,
    brokerFee: 0,
    profit: 1_000_017.82,
    volume: 37_488.8,
    daysToSell: 0,
    competition: 'Low',
  });
  expect(soldTo(trip, 'Liquid Ozone')).toEqual([[100, 93_722]]);
});

test('matches the hand calculation for selling to two buy orders', () => {
  // It returns 2.8%, so it needs a lower minimum than the default.
  const trip = plan('busy', amarrToJita);
  const { sellPrice, ...rest } = line(trip, 'Pyerite');
  expect(sellPrice).toBeCloseTo(14.234626, 6);
  expect(rest).toEqual({
    quantity: 6_000_000,
    cost: 76_860_000,
    sales: 85_407_756.39,
    salesTax: 6_405_581.73,
    brokerFee: 0,
    profit: 2_142_174.66,
    volume: 60_000,
    daysToSell: 0,
    competition: 'Medium',
  });
  expect(soldTo(trip, 'Pyerite')).toEqual([
    [14.24, 2_775_639],
    [14.23, 3_224_361],
  ]);
});

test('the whole plan for each sample stays the same', () => {
  expect(summary(plan('quiet'))).toEqual([
    '1 Legion Propulsion - Wake Limiter: 19482100',
    '1 Breacher Pod Launcher Operation: 15899850',
    '17 Cryostatic Estimator: 12257678',
    '1 Scythe Fleet Issue: 11031825',
    '1 ORE Ice Mining Laser: 10720000',
    '1994 Pulse-Mimic Circuitry: 10465160',
    '430 Republic Strategic Intel: 7858250',
    '1 Stabber Fleet Issue: 5655000',
    '1 Tengu Propulsion - Chassis Optimization: 5241150',
    '2 Republic Fleet Medium Cap Battery: 5055200',
  ]);
  expect(summary(plan('busy'))).toEqual([
    '1 Legion Propulsion - Wake Limiter: 19442100',
    '17 Cryostatic Estimator: 17543500',
    '1 Breacher Pod Launcher Operation: 15819850',
    "1 Eifyr and Co. 'Alchemist' Biology BY-810: 15081500",
    '2004 Auto-Integrity Preservation Seal: 14545834',
    "4 Extended 'Brainfreeze' Cerebral Accelerator: 12020260",
    '1 Scythe Fleet Issue: 11011825',
    '430 Republic Strategic Intel: 8509700',
    '1 ORE Ice Mining Laser: 7750800',
    "1 Poteque 'Prospector' Astrometric Acquisition AQ-706: 6163325",
  ]);
});

test('the whole plan for selling to buy orders stays the same', () => {
  expect(summary(plan('busy', { sell: 'now' }))).toEqual(['93722 Liquid Ozone: 1000018']);
  expect(summary(plan('busy', amarrToJita))).toEqual(['6000000 Pyerite: 2142175']);
  expect(summary(plan('busy', { ...amarrToJita, maxItems: 10 }))).toEqual([
    '4499999 Pyerite: 1613049',
    '12500 Kernite: 616243',
    '1 Acceleration Control: 22',
  ]);
  expect(summary(plan('quiet', { from: 'amarr', to: 'hek', sell: 'now' }))).toEqual([
    '150674 Phased Plasma S: 210944',
    '1 Small F-S9 Regolith Compact Shield Extender: 198000',
  ]);
});
