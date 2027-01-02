/** Item list and distances from EVE's static data. Sections 5.10 and 6.3 of the design. */

import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { HUB_IDS, HUBS } from '@evehauler/trading';
import type { ItemInfo, StaticFile } from '@evehauler/trading';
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
interface StargateRow {
  solarSystemID: number;
  destination: { solarSystemID: number };
}

export interface StaticSource {
  types: TypeRow[];
  blueprints: BlueprintRow[];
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

export function buildStaticData({ types, blueprints, stargates }: StaticSource): StaticData {
  const { file, links } = build(types, blueprints, stargates);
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
  const stargates = await rows<StargateRow>(fetch, 'mapStargates');
  return { version: SAVED_VERSION, build: buildNumber, ...build(types, blueprints, stargates) };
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

function build(types: TypeRow[], blueprints: BlueprintRow[], stargates: StargateRow[]) {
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
  checkHubsConnect(links);
  const file: StaticFile = { formatVersion: 1, items };
  return { file, links };
}

function distances(links: Links): StaticData['distance'] {
  const neighbours = neighboursOf(links);
  const known = new Map<number, Map<number, number>>();
  return (from, to) => {
    let jumps = known.get(from);
    if (!jumps) {
      jumps = jumpsFrom(from, neighbours);
      known.set(from, jumps);
    }
    return jumps.get(to) ?? Infinity;
  };
}

/** Fewest jumps from one system to every other that can be reached. */
function jumpsFrom(start: number, neighbours: Map<number, number[]>): Map<number, number> {
  const jumps = new Map([[start, 0]]);
  // Systems found on the way are added to the map, and the loop reaches them in order of distance.
  for (const [system, count] of jumps) {
    for (const neighbour of neighbours.get(system) ?? []) {
      if (!jumps.has(neighbour)) jumps.set(neighbour, count + 1);
    }
  }
  return jumps;
}

/** Without this, damaged game data would quietly leave out buy orders placed in other systems. */
function checkHubsConnect(links: Links): void {
  const distance = distances(links);
  for (const hub of HUB_IDS) {
    if (distance(HUBS.jita.systemId, HUBS[hub].systemId) === Infinity) {
      throw new Error(`${HUBS[hub].name} cannot be reached from Jita`);
    }
  }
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
