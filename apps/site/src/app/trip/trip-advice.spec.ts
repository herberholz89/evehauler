import { routeText } from './trip-advice';

test.each([
  [15, 0.5, '15 jumps, all high-sec'],
  [6, 0.8, '6 jumps, all high-sec'],
  [1, 1, '1 jump, all high-sec'],
  [11, 0.4, '11 jumps, through low-sec (lowest 0.4)'],
  [12, 0.3, '12 jumps, through low-sec (lowest 0.3)'],
  [10, 0.1, '10 jumps, through low-sec (lowest 0.1)'],
  [9, 0, '9 jumps, through null-sec (lowest 0.0)'],
  [9, -0.2, '9 jumps, through null-sec (lowest -0.2)'],
  [20, -1, '20 jumps, through null-sec (lowest -1.0)'],
])('%d jumps with lowest security %d is "%s"', (jumps, lowestSecurity, text) => {
  expect(routeText({ jumps, lowestSecurity })).toBe(text);
});
