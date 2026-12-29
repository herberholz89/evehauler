import { median } from '@evehauler/trading';
import type { Snapshot } from './esi.ts';

const SMALLEST_SHARE = 0.7;

/** Accepts or refuses a complete download. `recentCounts` is that region's order counts over the last day. */
export function checkSnapshot(
  snapshot: Snapshot,
  recentCounts: number[],
): { ok: true } | { ok: false; reason: string } {
  const count = snapshot.orders.length;
  if (count === 0) return { ok: false, reason: 'no orders' };
  if (recentCounts.length === 0) return { ok: true };
  const usual = median(recentCounts);
  if (count < SMALLEST_SHARE * usual)
    return { ok: false, reason: `${count} orders is under 70% of the usual ${usual}` };
  return { ok: true };
}
