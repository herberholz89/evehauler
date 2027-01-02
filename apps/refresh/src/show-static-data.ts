/** Prints item counts and the jumps between hubs, to compare with the game. Run with `npm run static-data -w apps/refresh`. */

import { HUB_IDS, HUBS } from '@evehauler/trading';
import { loadStaticData } from './static-data.ts';

const { file, distance } = await loadStaticData(process.env['DATA_DIR'] ?? './data', fetch);
console.log(`${file.items.length} items, ${file.items.filter((item) => item.buildable).length} buildable`);
for (const [i, from] of HUB_IDS.entries()) {
  for (const to of HUB_IDS.slice(i + 1)) {
    console.log(`${from}-${to} ${distance(HUBS[from].systemId, HUBS[to].systemId)} jumps`);
  }
}
