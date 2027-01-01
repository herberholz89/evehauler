/** What the results say in words. */

import type { RouteInfo } from '@evehauler/trading';

export function routeText({ jumps, lowestSecurity }: RouteInfo): string {
  const count = `${jumps} ${jumps === 1 ? 'jump' : 'jumps'}`;
  if (lowestSecurity >= 0.5) return `${count}, all high-sec`;
  const space = lowestSecurity > 0 ? 'low-sec' : 'null-sec';
  return `${count}, through ${space} (lowest ${lowestSecurity.toFixed(1)})`;
}
