import type { HubFile, Line } from '@evehauler/trading';
import { FakePrices } from '../../testing/market';
import { csvName, shoppingList, tripCsv } from './trip-export';

const line = (name: string, quantity: number, change: Partial<Line> = {}): Line => ({
  item: { typeId: 1, name, volume: 2, buildable: false },
  quantity,
  levels: [],
  cost: 1_000,
  averageBuy: 100,
  sellPrice: 200,
  soldTo: [],
  sales: 0,
  salesTax: 0,
  brokerFee: 0,
  profit: 500,
  volume: 20,
  daysToSell: 1,
  listedDays: 1,
  competition: 'Medium',
  ...change,
});
function hub(id: 'jita' | 'dodixie', dataTime = '2026-12-29T06:10:33Z'): HubFile {
  const prices = new FakePrices({ [id]: dataTime });
  return prices.files.get(prices.index.hubs[id]!.file) as HubFile;
}
const rows = (lines: Line[]) => tripCsv(lines, hub('dodixie')).split('\r\n');

test('the shopping list has a tab between name and quantity', () => {
  expect(shoppingList([line('Widget', 1_994), line("Eifyr and Co. 'Alchemist' Biology BY-810", 1)])).toBe(
    "Widget\t1994\nEifyr and Co. 'Alchemist' Biology BY-810\t1",
  );
});

describe('CSV', () => {
  test('has every column in order, then the cost, and ends each line', () => {
    expect(tripCsv([line('Widget', 10), line('Gadget', 3)], hub('dodixie'))).toBe(
      'Item,Quantity,Buy at,Sell at,m³,Stock there,Competition,Profit,Cost\r\n' +
        'Widget,10,100,200,20,50,Medium,500,1000\r\n' +
        'Gadget,3,100,200,20,50,Medium,500,1000\r\n',
    );
  });
  test('quotes text that would break the columns', () => {
    const [, ...names] = rows([line('SPZ-3 "Torch", right', 1), line('Two\nlines', 1), line("It's plain", 1)]);
    expect(names[0]).toMatch(/^"SPZ-3 ""Torch"", right",1,/);
    expect(names[1]).toMatch(/^"Two\nlines",1,/);
    expect(names[2]).toMatch(/^It's plain,1,/);
  });
  test('keeps every digit of a number', () => {
    const change = { profit: 12_257_677.5, cost: 1.5e21, averageBuy: 0.0000001 };
    expect(rows([line('Widget', 1_000_000, change)])[1]).toBe(
      'Widget,1000000,0.0000001,200,20,50,Medium,12257677.5,1500000000000000000000',
    );
  });
  test('leaves out the tiny errors of adding and multiplying decimals', () => {
    const change = { volume: 5_273 * 0.01, profit: 1_143_207.6999999993, cost: 0.1 + 0.2 };
    expect(rows([line('Widget', 5_273, change)])[1]).toBe('Widget,5273,100,200,52.73,50,Medium,1143207.7,0.3');
  });
  test('leaves out competition when selling to buy orders, which nobody can undercut', () => {
    expect(rows([line('Widget', 10, { soldTo: [[200, 10]] })])[1]).toBe('Widget,10,100,200,20,50,,500,1000');
  });
});

test.each([
  ['2026-12-29T06:10:33Z', '2026-12-29T06:09:52Z', '2026-12-29T06-09'],
  ['2026-12-29T06:09:52Z', '2026-12-29T06:10:33Z', '2026-12-29T06-09'],
  // The same moment as 23:30 the day before in UTC.
  ['2026-12-29T00:30:00+01:00', '2026-12-29T06:10:33Z', '2026-12-28T23-30'],
])('with prices from %s and %s, the file is named after the older', (source, destination, time) => {
  expect(csvName(hub('jita', source), hub('dodixie', destination))).toBe(`jita-to-dodixie-${time}.csv`);
});
