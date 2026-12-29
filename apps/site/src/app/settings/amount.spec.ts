import { ageText, amountText, formatDays, formatExact, formatIsk, parseAmount } from './amount';

describe('parseAmount', () => {
  test.each([
    ['2B', 2e9],
    ['2b', 2e9],
    ['1.5B', 1.5e9],
    ['1.1B', 1.1e9],
    ['500M', 5e8],
    ['750k', 750_000],
    ['2 B', 2e9],
    ['3T', 3e12],
    ['2,000,000', 2_000_000],
    [' 60000 ', 60_000],
    ['0.5', 0.5],
  ])('%s', (text, value) => expect(parseAmount(text)).toBe(value));
  test.each(['', '0', '-5', 'abc', '2BB', '1.2.3', 'Infinity', '1,5', '1e9', '0.0001k', '9'.repeat(400)])(
    '%s is refused',
    (text) => expect(parseAmount(text)).toBeNull(),
  );
});

test.each([
  [2e9, '2B'],
  [1.5e9, '1.5B'],
  [1_234_567_890, '1,234,567,890'],
  [750_000, '750k'],
  [999, '999'],
])('%d is offered for editing as %s, which reads back the same', (value, text) => {
  expect(amountText(value)).toBe(text);
  expect(parseAmount(text)).toBe(value);
});

test.each([
  [0, '0 ISK'],
  [12.345, '12.35 ISK'],
  [950, '950 ISK'],
  [4_540, '4.54k ISK'],
  [999_999, '1M ISK'],
  [238_400_000, '238M ISK'],
  [1.96e9, '1.96B ISK'],
  [12.3e12, '12.3T ISK'],
  [4_321e12, '4,321T ISK'],
  [-4_540, '-4.54k ISK'],
])('%d ISK is shown as %s', (value, text) => expect(formatIsk(value)).toBe(text));

test('exact amounts keep their cents', () => {
  expect(formatExact(1_234_567.891)).toBe('1,234,567.89');
  expect(formatExact(6_200)).toBe('6,200.00');
});

test.each([
  [0.04, 'under 0.1 days'],
  [1, '1.0 days'],
  [2.345, '2.3 days'],
  [1_234.5, '1,235 days'],
  [Infinity, 'no recent sales'],
])('%d days', (days, text) => expect(formatDays(days)).toBe(text));

describe('ageText', () => {
  const at = (time: string) => ageText('2026-12-24T10:00:00Z', new Date(time));
  test('age is rounded down', () => expect(at('2026-12-24T10:03:59Z')).toBe('Prices 3 min old'));
  test('new prices', () => expect(at('2026-12-24T10:00:30Z')).toBe('Prices under 1 min old'));
  test('a computer clock that runs slow', () => expect(at('2026-12-24T09:58:00Z')).toBe('Prices under 1 min old'));
  test('hours', () => expect(at('2026-12-24T12:05:00Z')).toBe('Prices 2 h 5 min old'));
  test('days', () => expect(at('2026-12-27T11:00:00Z')).toBe('Prices 3 days old'));
});
