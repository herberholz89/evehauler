import { expect, test } from 'vitest';
import { brokerFee, brokerFeeRate, priceChangeFee, salesTaxRate } from '../src/index.ts';

test('rates from section 5.2', () => {
  expect(salesTaxRate(0)).toBeCloseTo(0.075);
  expect(salesTaxRate(5)).toBeCloseTo(0.03375);
  expect(brokerFeeRate(0, { faction: 0, corporation: 0 })).toBeCloseTo(0.03);
  expect(brokerFeeRate(5, { faction: 10, corporation: 10 })).toBeCloseTo(0.01);
  expect(brokerFeeRate(0, { faction: -10, corporation: -10 })).toBeCloseTo(0.035);
});
test('faction and corporation standings have different weights', () => {
  expect(brokerFeeRate(0, { faction: 10, corporation: 0 })).toBeCloseTo(0.027, 6);
  expect(brokerFeeRate(0, { faction: 0, corporation: 10 })).toBeCloseTo(0.028, 6);
});
test('broker fee is at least 100 ISK', () => {
  expect(brokerFee(1_000, 0.03)).toBe(100);
  expect(brokerFee(1_000_000, 0.03)).toBeCloseTo(30_000);
});
test('changing a price from 60,000 to 70,000 ISK', () => {
  expect(priceChangeFee(60_000, 70_000, 0.0188, 4)).toBeCloseTo(530.16);
});
test('lowering a price is charged only on the new value', () => {
  expect(priceChangeFee(70_000, 60_000, 0.03, 0)).toBeCloseTo(900);
});
test.each([6, -1, 2.5, NaN])('skill level %s is rejected', (level) => {
  expect(() => salesTaxRate(level)).toThrow(RangeError);
  expect(() => brokerFeeRate(level, { faction: 0, corporation: 0 })).toThrow(RangeError);
  expect(() => priceChangeFee(1, 1, 0.03, level)).toThrow(RangeError);
});
test.each([10.1, -10.1, NaN])('standing %s is rejected', (standing) => {
  expect(() => brokerFeeRate(0, { faction: standing, corporation: 0 })).toThrow(RangeError);
  expect(() => brokerFeeRate(0, { faction: 0, corporation: standing })).toThrow(RangeError);
});
