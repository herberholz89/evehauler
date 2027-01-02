import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HUBS, parseStaticFile } from '@evehauler/trading';
import { describe, expect, test } from 'vitest';
import { buildStaticData, loadStaticData } from '../src/static-data.ts';
import { hubRing, hubSystems, link, system, type } from './game-data.ts';

const source = {
  types: [] as object[],
  blueprints: [] as object[],
  systems: hubSystems as object[],
  stargates: hubRing as object[],
};
const build = (change: Partial<typeof source>) => buildStaticData({ ...source, ...change } as never);
const itemsFrom = (types: object[], blueprints: object[] = []) => build({ types, blueprints }).file.items;

describe('items', () => {
  test('packaged volume is used, so a Raven is 50,000 m³', () => {
    const raven = type(638, { name: { en: 'Raven' }, volume: 470_000, packagedVolume: 50_000 });
    expect(itemsFrom([raven])).toEqual([{ typeId: 638, name: 'Raven', volume: 50_000, buildable: false }]);
  });
  test('normal volume is used when there is no packaged volume', () => {
    expect(itemsFrom([type(34, { volume: 0.01 })])[0]!.volume).toBe(0.01);
  });
  test('items that are unpublished, not on the market or of unknown volume are left out', () => {
    const types = [
      type(1),
      type(2, { published: false }),
      type(3, { marketGroupID: undefined }),
      type(4, { volume: undefined }),
    ];
    expect(itemsFrom(types).map((item) => item.typeId)).toEqual([1]);
  });
  test('manufactured products are buildable', () => {
    const blueprints = [
      { blueprintTypeID: 9, activities: { manufacturing: { products: [{ typeID: 1 }] } } },
      { blueprintTypeID: 8, activities: { invention: { products: [{ typeID: 2 }] } } },
      { blueprintTypeID: 7, activities: {} },
    ];
    const items = itemsFrom([type(1), type(2), type(9), type(8), type(7)], blueprints);
    expect(items.filter((item) => item.buildable).map((item) => item.typeId)).toEqual([1]);
  });
});

describe('routes', () => {
  const jita = HUBS.jita.systemId;
  const dodixie = HUBS.dodixie.systemId;

  test('jumps are counted, not systems', () => {
    const { file } = build({});
    expect(file.routes['jita-amarr'].shortest.jumps).toBe(1);
    expect(file.routes['jita-dodixie'].shortest.jumps).toBe(2);
    expect(file.routes['dodixie-jita'].shortest.jumps).toBe(2);
  });
  test.each([
    [0.45, 2, 0.5],
    [0.44, 3, 0.9],
  ])('security %s on the way gives a high-sec route of %i jumps', (security, jumps, lowestSecurity) => {
    // A two-jump way through system 1, against three jumps around it.
    const systems = [...hubSystems, system(1, security), system(2, 0.9), system(3, 0.9)];
    const others = hubRing.filter((gate) => gate.solarSystemID !== jita && gate.destination.solarSystemID !== jita);
    const stargates = [
      ...others,
      ...link(jita, 1),
      ...link(1, dodixie),
      ...link(jita, 2),
      ...link(2, 3),
      ...link(3, dodixie),
    ];
    const route = build({ systems, stargates }).file.routes['jita-dodixie'];
    expect(route.highSec).toEqual({ jumps, lowestSecurity });
    expect(route.shortest.jumps).toBe(2);
  });
  test('of two equally short routes, the safer one is described', () => {
    const systems = [...hubSystems, system(1, -0.3), system(2, 0.6)];
    const others = hubRing.filter((gate) => gate.solarSystemID !== jita && gate.destination.solarSystemID !== jita);
    const stargates = [...others, ...link(jita, 1), ...link(1, dodixie), ...link(jita, 2), ...link(2, dodixie)];
    expect(build({ systems, stargates }).file.routes['jita-dodixie'].shortest).toEqual({
      jumps: 2,
      lowestSecurity: 0.6,
    });
  });
  test('distance ignores security and is endless between unconnected systems', () => {
    const systems = [...hubSystems, system(1, -1), system(2, 0.5)];
    const { distance } = build({ systems, stargates: [...hubRing, ...link(jita, 1)] });
    expect(distance(jita, 1)).toBe(1);
    expect(distance(jita, jita)).toBe(0);
    expect(distance(jita, 2)).toBe(Infinity);
  });
  test('a hub that cannot be reached is refused, so that no file is published without its routes', () => {
    const stargates = hubRing.filter(
      (gate) => gate.solarSystemID !== dodixie && gate.destination.solarSystemID !== dodixie,
    );
    expect(() => build({ stargates })).toThrow('There is no route for jita-dodixie');
  });
  test('the result is a valid published file', () => {
    const { file } = build({ types: [type(1)] });
    expect(parseStaticFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
  });
});

describe('loading', () => {
  const lines = (rows: object[]) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
  function fakeSde() {
    const sde = { build: 100, down: false, requested: [] as string[] };
    const files: Record<string, () => string> = {
      types: () => lines([type(sde.build)]),
      blueprints: () => lines([{ blueprintTypeID: 1, activities: {} }]),
      mapSolarSystems: () => lines(hubSystems),
      mapStargates: () => lines(hubRing),
      _sde: () => lines([{ key: 'sde', buildNumber: sde.build }]),
    };
    const fetch = (url: string) => {
      const name = /\/latest\/(\w+)\.jsonl$/.exec(url)![1]!;
      sde.requested.push(name);
      return Promise.resolve(sde.down ? new Response('', { status: 503 }) : new Response(files[name]!()));
    };
    return { sde, fetch };
  }

  test('game data is downloaded again only when the build changes', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'evehauler-'));
    const { sde, fetch } = fakeSde();
    const first = await loadStaticData(dataDir, fetch);
    expect(first.file.items[0]!.typeId).toBe(100);
    expect(sde.requested).toHaveLength(5);

    sde.requested = [];
    const second = await loadStaticData(dataDir, fetch);
    expect(sde.requested).toEqual(['_sde']);
    expect(second.file).toEqual(first.file);
    expect(second.distance(HUBS.jita.systemId, HUBS.dodixie.systemId)).toBe(2);

    sde.build = 101;
    expect((await loadStaticData(dataDir, fetch)).file.items[0]!.typeId).toBe(101);
  });
  test('saved game data is used while the source is down', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'evehauler-'));
    const { sde, fetch } = fakeSde();
    sde.down = true;
    await expect(loadStaticData(dataDir, fetch)).rejects.toThrow('503');
    sde.down = false;
    const { file } = await loadStaticData(dataDir, fetch);
    sde.down = true;
    const warnings: string[] = [];
    expect((await loadStaticData(dataDir, fetch, (message) => warnings.push(message))).file).toEqual(file);
    expect(warnings).toEqual(['Game data was not updated: Game data _sde answered 503']);
  });
});
