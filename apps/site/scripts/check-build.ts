/**
 * Finishes and checks the live build. It fails if the demo data is in it, if a page has anything the
 * content security policy would block, or if a trip has no page.
 */

import { copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HUB_IDS } from '@evehauler/trading';

const root = join(import.meta.dirname, '../dist/site/browser');
// Cloudflare looks for this name when an address doesn't exist.
copyFileSync(join(root, '404/index.html'), join(root, '404.html'));

const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));
const problems: string[] = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const demo of ['Demo data', 'Worst case', 'evehauler-demo', 'demo-switch', 'demo.json']) {
    if (text.includes(demo)) problems.push(`${file} contains "${demo}"`);
  }
  if (!file.endsWith('.html')) continue;
  if (/<style/i.test(text)) problems.push(`${file} has inline styles`);
  if (/<script(?![^>]*\b(src=|type="application\/json"))/i.test(text)) problems.push(`${file} has an inline script`);
  if (/\son\w+=/i.test(text)) problems.push(`${file} has an inline event handler`);
}
for (const from of HUB_IDS) {
  for (const to of HUB_IDS.filter((hub) => hub !== from)) {
    const page = join(root, 'haul', from, to, 'index.html');
    if (!existsSync(page)) problems.push(`${page} is missing`);
  }
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Checked ${files.length} files`);
