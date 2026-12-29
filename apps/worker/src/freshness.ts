/** Decides when to tell the owner that prices are late. Section 11 of the design. */

import { HUB_IDS, HUBS } from '@evehauler/trading';
import type { HubId, PriceIndex } from '@evehauler/trading';

const LATE_AFTER_MS = 20 * 60_000;

export interface AlertState {
  /** Hubs the owner has already been told about. */
  lateHubs: HubId[];
}

export function checkFreshness(
  index: PriceIndex | null,
  previous: AlertState,
  now: Date,
): { state: AlertState; messages: string[] } {
  const ageOf = (hub: HubId) => {
    const entry = index?.hubs[hub];
    return entry ? now.getTime() - Date.parse(entry.dataTime) : Infinity;
  };
  const lateHubs = HUB_IDS.filter((hub) => ageOf(hub) > LATE_AFTER_MS);
  const newlyLate = lateHubs.filter((hub) => !previous.lateHubs.includes(hub));
  const recovered = previous.lateHubs.filter((hub) => !lateHubs.includes(hub));

  const messages: string[] = [];
  if (newlyLate.length > 0) {
    const old = newlyLate.filter((hub) => ageOf(hub) < Infinity);
    const missing = newlyLate.filter((hub) => ageOf(hub) === Infinity);
    const parts = old.map((hub) => `${HUBS[hub].name} (${Math.floor(ageOf(hub) / 60_000)} min old)`);
    if (missing.length > 0) parts.push(`${names(missing)} (no prices found)`);
    messages.push(`Prices are late: ${parts.join(', ')}.`);
  }
  if (recovered.length > 0) messages.push(`Prices are up to date again: ${names(recovered)}.`);
  return { state: { lateHubs }, messages };
}

function names(hubs: HubId[]): string {
  return hubs.map((hub) => HUBS[hub].name).join(', ');
}
