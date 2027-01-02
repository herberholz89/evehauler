import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { Line } from '@evehauler/trading';
import { CargoHold, holdLayout } from './cargo-hold';

/** The hold uses only the item and its volume. */
const line = (typeId: number, volume: number, name = `Item ${typeId}`): Line =>
  ({ item: { typeId, name, volume, buildable: false }, volume }) as Line;
/** Item 1 takes 1 m³, item 2 takes 2 m³, and so on. */
const lines = (count: number) => Array.from({ length: count }, (_, i) => line(i + 1, i + 1));

describe('layout', () => {
  const ids = (given: Line[], cargoM3 = 10_000) => holdLayout(given, cargoM3).boxes.map((box) => box.line.item.typeId);

  test('the largest comes first, and ties go by type ID', () => {
    const given = [line(9, 5), line(4, 20), line(7, 5), line(2, 1), line(8, 5)];
    expect(ids(given)).toEqual([4, 7, 8, 9, 2]);
    expect(given.map(({ item }) => item.typeId)).toEqual([9, 4, 7, 2, 8]);
  });
  test('20 items have a box each', () => {
    const { boxes, small } = holdLayout(lines(20), 10_000);
    expect(boxes).toHaveLength(20);
    expect(small).toBeNull();
  });
  test.each([
    [21, 2],
    [50, 31],
  ])('of %i items, the smallest %i share a box', (count, shared) => {
    const { boxes, small, free } = holdLayout(lines(count), 10_000);
    expect(boxes).toHaveLength(19);
    expect(small?.count).toBe(shared);
    expect(small?.volume).toBe((shared * (shared + 1)) / 2);
    const boxed = boxes.reduce((sum, box) => sum + box.line.volume, 0);
    expect(boxed + small!.volume + free).toBe(10_000);
  });
  test('free space is never below 0', () => {
    expect(holdLayout([line(1, 0.1), line(2, 0.2)], 0.3).free).toBe(0);
    expect(holdLayout([line(1, 60)], 100).free).toBe(40);
    expect(holdLayout([], 100)).toEqual({ boxes: [], small: null, free: 100 });
  });
  test('the 12 colours repeat', () => {
    const colours = holdLayout(lines(14), 10_000).boxes.map(({ colour }) => colour);
    expect(colours).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1]);
  });
});

describe('drawing', () => {
  let fixture: ComponentFixture<CargoHold>;
  let hold: HTMLElement;
  async function draw(given: Line[], cargoM3: number) {
    fixture = TestBed.createComponent(CargoHold);
    fixture.componentRef.setInput('lines', given);
    fixture.componentRef.setInput('cargoM3', cargoM3);
    await fixture.whenStable();
    hold = fixture.nativeElement as HTMLElement;
  }
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const boxes = () => [...hold.querySelectorAll('button')];

  test('only boxes with at least 8% of the space show their text, but all have it', async () => {
    await draw([line(1, 50_000, 'Raven'), line(2, 4_800, 'Drake'), line(3, 4_799, 'Mobile Depot')], 60_000);
    const names = ['Raven, 50,000 m³', 'Drake, 4,800 m³', 'Mobile Depot, 4,799 m³'];
    expect(boxes().map((box) => box.getAttribute('aria-label'))).toEqual(names);
    expect(boxes().map((box) => box.title)).toEqual(names);
    expect(boxes().map((box) => [...box.children].map(text))).toEqual([
      ['Raven', '50,000 m³'],
      ['Drake', '4,800 m³'],
      [],
    ]);
  });
  test('boxes and free space grow with their volume', async () => {
    await draw([line(1, 100), line(2, 50)], 200);
    const grow = [...boxes(), hold.querySelector<HTMLElement>('.free')!].map((part) => Number(part.style.flexGrow));
    expect(grow).toEqual([50, 25, 25]);
  });
  test('small items share a box that is not a button', async () => {
    await draw(lines(50), 10_000);
    expect(boxes()).toHaveLength(19);
    expect(text(hold.querySelector('p'))).toBe('31 small items, 496 m³');
  });
  test.each([
    [12_500, '12,400 m³ free'],
    [101, '1 m³ free'],
    [100.99, ''],
    [100, ''],
  ])('100 m³ in %d m³ leaves "%s"', async (cargoM3, free) => {
    await draw([line(1, 100)], cargoM3);
    expect(text(hold.querySelector('.free'))).toBe(free);
  });
  test('a number stays with its m³ where a narrow part would split them', async () => {
    await draw(lines(50), 10_000);
    const parts = [...hold.querySelectorAll('p')].map((part) => part.textContent);
    expect(parts).toEqual([expect.stringContaining('496\u00A0m³'), expect.stringContaining('\u00A0m³ free')]);
  });
  test('choosing a box gives its type ID', async () => {
    await draw([line(7, 1), line(8, 2)], 10);
    const chosen: number[] = [];
    fixture.componentInstance.choose.subscribe((typeId) => chosen.push(typeId));
    boxes()[1]!.click();
    expect(chosen).toEqual([7]);
  });
});
