/** Item list, routes and distances from EVE's static data. Sections 5.10 and 6.3 of the design. */

import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { HUB_IDS, HUBS } from '@evehauler/trading';
import type { ItemInfo, RouteInfo, RouteKey, StaticFile } from '@evehauler/trading';
import type { Fetch } from './esi.ts';
import { messageOf, writeWhole } from './file.ts';
import type { Warn } from './file.ts';

const SOURCE = 'https://sde.evetech.net/tranquility/latest';
/** Raise this when the saved form changes, so that old copies are rebuilt. */
const SAVED_VERSION = 1;

interface TypeRow {
  typeID: number;
  name?: { en?: string };
  published?: boolean;
  marketGroupID?: number;
  volume?: number;
  packagedVolume?: number;
}
interface BlueprintRow {
  activities?: { manufacturing?: { products?: { typeID: number }[] } };
}
interface SystemRow {
  solarSystemID: number;
  securityStatus: number;
}
interface StargateRow {
  solarSystemID: number;
  destination: { solarSystemID: number };
}

export interface StaticSource {
  types: TypeRow[];
  blueprints: BlueprintRow[];
  systems: SystemRow[];
  stargates: StargateRow[];
}

export interface StaticData {
  file: StaticFile;
  /** Jumps between two systems whatever their security, or Infinity if they aren't connected. */
  distance(fromSystem: number, toSystem: number): number;
}

type Links = [from: number, to: number][];
interface Saved {
  version: number;
  build: number;
  file: StaticFile;
  links: Links;
}

export function buildStaticData({ types, blueprints, systems, stargates }: StaticSource): StaticData {
  const { file, links } = build(types, blueprints, systems, stargates);
  return { file, distance: distances(links) };
}

/** Uses the saved copy unless the game's build number has changed. */
export async function loadStaticData(dataDir: string, fetch: Fetch, warn: Warn = () => {}): Promise<StaticData> {
  const path = join(dataDir, 'game-data.json');
  const saved = await readSaved(path);
  let current: Saved;
  try {
    const [info] = await rows<{ buildNumber: number }>(fetch, '_sde');
    if (!info) throw new Error('The game data has no build number');
    current = saved?.build === info.buildNumber ? saved : await download(fetch, info.buildNumber);
  } catch (error) {
    if (!saved) throw error;
    warn(`Game data was not updated: ${messageOf(error)}`);
    current = saved;
  }
  if (current !== saved) {
    await mkdir(dataDir, { recursive: true });
    await writeWhole(path, JSON.stringify(current));
  }
  return { file: current.file, distance: distances(current.links) };
}

async function readSaved(path: string): Promise<Saved | null> {
  try {
    const saved = JSON.parse(await readFile(path, 'utf8')) as Saved;
    return saved.version === SAVED_VERSION ? saved : null;
  } catch {
    return null;
  }
}

async function download(fetch: Fetch, buildNumber: number): Promise<Saved> {
  // The item file is over 150 MB, so only the few fields that are used are kept from each row.
  const types = await rows<TypeRow, TypeRow>(fetch, 'types', (row) => ({
    typeID: row.typeID,
    name: { en: row.name?.en },
    published: row.published,
    marketGroupID: row.marketGroupID,
    volume: row.volume,
    packagedVolume: row.packagedVolume,
  }));
  const blueprints = await rows<BlueprintRow>(fetch, 'blueprints');
  const systems = await rows<SystemRow>(fetch, 'mapSolarSystems');
  const stargates = await rows<StargateRow>(fetch, 'mapStargates');
  return { version: SAVED_VERSION, build: buildNumber, ...build(types, blueprints, systems, stargates) };
}

async function rows<Row, Kept = Row>(
  fetch: Fetch,
  name: string,
  keep: (row: Row) => Kept = (row) => row as unknown as Kept,
): Promise<Kept[]> {
  const response = await fetch(`${SOURCE}/${name}.jsonl`);
  if (!response.ok || !response.body) throw new Error(`Game data ${name} answered ${response.status}`);
  const kept: Kept[] = [];
  const input = Readable.fromWeb(response.body as ReadableStream);
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (line.trim()) kept.push(keep(JSON.parse(line) as Row));
  }
  return kept;
}

function build(types: TypeRow[], blueprints: BlueprintRow[], systems: SystemRow[], stargates: StargateRow[]) {
  const buildable = new Set(
    blueprints.flatMap((row) => row.activities?.manufacturing?.products?.map((product) => product.typeID) ?? []),
  );
  const items: ItemInfo[] = [];
  for (const { typeID, name, published, marketGroupID, volume, packagedVolume } of types) {
    const packaged = packagedVolume ?? volume;
    if (!published || marketGroupID === undefined || packaged === undefined || !name?.en) continue;
    items.push({ typeId: typeID, name: name.en, volume: packaged, buildable: buildable.has(typeID) });
  }
  const links: Links = stargates.map((gate) => [gate.solarSystemID, gate.destination.solarSystemID]);
  const file: StaticFile = { formatVersion: 1, items, routes: hubRoutes(links, systems) };
  return { file, links };
}

function hubRoutes(links: Links, systems: SystemRow[]): StaticFile['routes'] {
  const security = new Map(systems.map((row) => [row.solarSystemID, shownSecurity(row.securityStatus)]));
  const neighbours = neighboursOf(links);
  const routes: Partial<StaticFile['routes']> = {};
  for (const from of HUB_IDS) {
    const highSec = safestShortestRoutes(HUBS[from].systemId, neighbours, security, 0.5);
    const shortest = safestShortestRoutes(HUBS[from].systemId, neighbours, security, -Infinity);
    for (const to of HUB_IDS) {
      if (from === to) continue;
      const key: RouteKey = `${from}-${to}`;
      const target = HUBS[to].systemId;
      const [safe, short] = [highSec.get(target), shortest.get(target)];
      if (!safe || !short) throw new Error(`There is no route for ${key}`);
      routes[key] = { highSec: safe, shortest: short };
    }
  }
  return routes as StaticFile['routes'];
}

/** Security as the game shows it: one decimal, with 0.45 becoming 0.5 and anything just above 0 becoming 0.1. */
function shownSecurity(status: number): number {
  if (status > 0 && status < 0.05) return 0.1;
  return Math.round(status * 10) / 10;
}

/** Fewest jumps from one system to every other. Among equally short routes, the one with the safest worst system. */
function safestShortestRoutes(
  start: number,
  neighbours: Map<number, number[]>,
  security: Map<number, number>,
  lowestAllowed: number,
): Map<number, RouteInfo> {
  const securityOf = (system: number) => security.get(system) ?? -1;
  const routes = new Map<number, RouteInfo>([[start, { jumps: 0, lowestSecurity: securityOf(start) }]]);
  let reached = [start];
  for (let jumps = 1; reached.length > 0; jumps++) {
    const next = new Map<number, RouteInfo>();
    for (const system of reached) {
      const soFar = routes.get(system)?.lowestSecurity ?? -1;
      for (const neighbour of neighbours.get(system) ?? []) {
        if (routes.has(neighbour) || securityOf(neighbour) < lowestAllowed) continue;
        const lowestSecurity = Math.min(soFar, securityOf(neighbour));
        const known = next.get(neighbour);
        if (!known || lowestSecurity > known.lowestSecurity) next.set(neighbour, { jumps, lowestSecurity });
      }
    }
    for (const [system, route] of next) routes.set(system, route);
    reached = [...next.keys()];
  }
  return routes;
}

function distances(links: Links): StaticData['distance'] {
  const neighbours = neighboursOf(links);
  const nowhere = new Map<number, number>();
  const known = new Map<number, Map<number, RouteInfo>>();
  return (from, to) => {
    let routes = known.get(from);
    if (!routes) {
      routes = safestShortestRoutes(from, neighbours, nowhere, -Infinity);
      known.set(from, routes);
    }
    return routes.get(to)?.jumps ?? Infinity;
  };
}

function neighboursOf(links: Links): Map<number, number[]> {
  const neighbours = new Map<number, number[]>();
  for (const [from, to] of links) {
    const list = neighbours.get(from);
    if (list) list.push(to);
    else neighbours.set(from, [to]);
  }
  return neighbours;
}
