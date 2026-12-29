/** Serves price files from R2, and checks on a schedule that they are still being refreshed. */

import { HUB_IDS, parsePriceIndex, priceFileCaching } from '@evehauler/trading';
import type { PriceIndex } from '@evehauler/trading';
import { checkFreshness } from './freshness.ts';
import type { AlertState } from './freshness.ts';

export interface Env {
  PRICES: R2Bucket;
  DISCORD_WEBHOOK_URL?: string;
}

const PREFIX = '/prices/';
/** Everything else in the bucket, such as the alert state, stays private. */
const PUBLIC_FILE = new RegExp(`^(index\\.json|static\\.json|hubs/(${HUB_IDS.join('|')})/[\\w-]+\\.json)$`);
const STATE_KEY = 'monitor/state.json';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(PREFIX)) return notFound();
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const key = pathname.slice(PREFIX.length);
    if (!PUBLIC_FILE.test(key)) return notFound();

    if (request.method === 'HEAD') {
      const object = await env.PRICES.head(key);
      return object ? new Response(null, { headers: headersFor(key, object) }) : notFound();
    }
    const object: R2Object | R2ObjectBody | null = await env.PRICES.get(key, { onlyIf: request.headers });
    if (!object) return notFound();
    const headers = headersFor(key, object);
    // R2 leaves out the body when the browser's copy is still current.
    if (!('body' in object)) return new Response(null, { status: 304, headers });
    return new Response(object.body, { headers });
  },

  async scheduled(event, env) {
    const previous = await readState(env);
    const { state, messages } = checkFreshness(await readIndex(env), previous, new Date(event.scheduledTime));
    if (messages.length === 0) return;
    // Remember the alert only once it has been sent, so that a failed one is tried again.
    await tellOwner(env, messages.join('\n'));
    await env.PRICES.put(STATE_KEY, JSON.stringify(state));
  },
} satisfies ExportedHandler<Env>;

function headersFor(key: string, object: R2Object): HeadersInit {
  return {
    'Cache-Control': priceFileCaching(key),
    'Content-Type': 'application/json',
    ETag: object.httpEtag,
    'X-Content-Type-Options': 'nosniff',
  };
}

function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

async function readIndex(env: Env): Promise<PriceIndex | null> {
  const object = await env.PRICES.get('index.json');
  try {
    return object && parsePriceIndex(await object.json());
  } catch {
    return null;
  }
}

async function readState(env: Env): Promise<AlertState> {
  const object = await env.PRICES.get(STATE_KEY);
  try {
    const { lateHubs } = (await object?.json()) as AlertState;
    return { lateHubs: HUB_IDS.filter((hub) => Array.isArray(lateHubs) && lateHubs.includes(hub)) };
  } catch {
    return { lateHubs: [] };
  }
}

async function tellOwner(env: Env, content: string): Promise<void> {
  if (!env.DISCORD_WEBHOOK_URL) throw new Error(`DISCORD_WEBHOOK_URL is not set. Unsent: ${content}`);
  const response = await fetch(env.DISCORD_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
  if (!response.ok) throw new Error(`Discord answered ${response.status}`);
}
