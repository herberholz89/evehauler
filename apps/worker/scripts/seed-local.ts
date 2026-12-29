/**
 * Copies price files from a folder into the bucket that `wrangler dev` uses on this computer.
 * Usage: node scripts/seed-local.ts <folder> [--persist-to <folder>]
 */

import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { getPlatformProxy } from 'wrangler';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { 'persist-to': { type: 'string' } } });
const [folder] = positionals;
if (!folder) throw new Error('Give the folder that holds index.json');

interface Bucket {
  put(key: string, body: string): Promise<unknown>;
}
const { env, dispose } = await getPlatformProxy<{ PRICES: Bucket }>({
  configPath: join(import.meta.dirname, '../wrangler.jsonc'),
  // `wrangler dev` keeps its data in a v3 folder inside the one it is given.
  persist: values['persist-to'] ? { path: join(resolve(values['persist-to']), 'v3') } : true,
});
const entries = await readdir(folder, { recursive: true, withFileTypes: true });
let count = 0;
for (const entry of entries.filter((one) => one.isFile())) {
  const path = join(entry.parentPath, entry.name);
  await env.PRICES.put(relative(folder, path).split(sep).join('/'), await readFile(path, 'utf8'));
  count += 1;
}
await dispose();
console.log(`Copied ${count} files`);
