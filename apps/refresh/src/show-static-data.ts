/** Prints the routes between hubs, to compare with the game. Run with `npm run static-data -w apps/refresh`. */

import { HUB_IDS } from '@evehauler/trading';
import { loadStaticData } from './static-data.ts';

const { file } = await loadStaticData(process.env['DATA_DIR'] ?? './data', fetch);
console.log(`${file.items.length} items, ${file.items.filter((item) => item.buildable).length} buildable`);
for (const [i, from] of HUB_IDS.entries()) {
  for (const to of HUB_IDS.slice(i + 1)) {
    const { highSec, shortest } = file.routes[`${from}-${to}`];
    console.log(`${from}-${to} ${highSec.jumps}/${shortest.jumps} (lowest security ${shortest.lowestSecurity})`);
  }
}
