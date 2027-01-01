/** Plans from real prices, checked by hand in e2e/fixtures/README.md. */

import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseHubFile, parsePriceIndex, parseStaticFile, planTrip } from '../src/index.ts';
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

function plan(sample: 'quiet' | 'busy', minReturn = settings.minReturn): Trip {
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(new URL(`../../../e2e/fixtures/${sample}/${file}`, import.meta.url), 'utf8'));
  const index = parsePriceIndex(read('index.json'));
  const hub = (id: HubId) => parseHubFile(read(index.hubs[id]!.file));
  return planTrip(parseStaticFile(read('static.json')).items, hub('jita'), hub('dodixie'), {
    ...settings,
    minReturn,
  });
}
function line(trip: Trip, name: string) {
  const { item, quantity, cost, sellPrice, sales, salesTax, brokerFee, profit, daysToSell, competition } =
    trip.load.find((one) => one.item.name === name)!;
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  return {
    quantity,
    sellPrice,
    cost,
    sales,
    salesTax: cents(salesTax),
    brokerFee: cents(brokerFee),
    profit: cents(profit),
    volume: cents(item.volume * quantity),
    daysToSell: cents(daysToSell),
    competition,
  };
}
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
  expect(line(plan('busy', 0.05), 'Sisters Expanded Probe Launcher')).toEqual({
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
