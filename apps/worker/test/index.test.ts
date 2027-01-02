import { env as testEnv } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import worker from '../src/index.ts';
import type { Env } from '../src/index.ts';

const env = testEnv as unknown as Env;

const HUB_KEY = 'hubs/jita/2026-12-24T10-00-00Z.json';
const BUY_KEY = 'hubs/jita/2026-12-24T09-58-00Z-buy.json';
const get = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`https://site.example${path}`, init) as never, env);

beforeEach(async () => {
  const listed = await env.PRICES.list();
  await env.PRICES.delete(listed.objects.map((object) => object.key));
});

describe('serving prices', () => {
  beforeEach(async () => {
    for (const key of [
      'index.json',
      'static.json',
      HUB_KEY,
      BUY_KEY,
      'monitor/state.json',
      'stock/jita/2026-12-24.json',
    ]) {
      await env.PRICES.put(key, JSON.stringify({ key }));
    }
  });
  test.each([
    ['index.json', 'public, max-age=30'],
    ['static.json', 'public, max-age=3600'],
    [HUB_KEY, 'public, max-age=31536000, immutable'],
    [BUY_KEY, 'public, max-age=31536000, immutable'],
  ])('%s is served and cached with "%s"', async (key, cacheControl) => {
    const response = await get(`/prices/${key}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ key });
    expect(response.headers.get('Cache-Control')).toBe(cacheControl);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
  test('a file the browser already has is not sent again', async () => {
    const etag = (await get('/prices/index.json')).headers.get('ETag')!;
    const response = await get('/prices/index.json', { headers: { 'If-None-Match': etag } });
    expect(response.status).toBe(304);
    expect(await response.text()).toBe('');
  });
  test('HEAD gives the headers alone', async () => {
    const response = await get('/prices/index.json', { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('ETag')).toBeTruthy();
    expect(await response.text()).toBe('');
    expect((await get('/prices/hubs/jita/gone.json', { method: 'HEAD' })).status).toBe(404);
  });
  test.each([
    'monitor/state.json',
    'stock/jita/2026-12-24.json',
    'hubs/jita/gone.json',
    'hubs/perimeter/a.json',
    'hubs/jita/%2e%2e%2f%2e%2e%2fmonitor/state.json',
    'hubs/jita/../../monitor/state.json',
    '',
  ])('/prices/%s is not found, and that is not remembered', async (key) => {
    const response = await get(`/prices/${key}`);
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  test.each(['POST', 'PUT', 'DELETE'])('%s is refused', async (method) => {
    const response = await get('/prices/index.json', { method });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, HEAD');
  });
});

describe('watching the age of prices', () => {
  const sent: { url: string; body: unknown }[] = [];
  let discordStatus: number;
  beforeEach(() => {
    sent.length = 0;
    discordStatus = 204;
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(init.body as string) });
      return Promise.resolve(new Response(null, { status: discordStatus }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function check(settings: object = { DISCORD_WEBHOOK_URL: 'https://discord.example/hook' }) {
    const event = { scheduledTime: Date.parse('2026-12-24T10:00:00Z'), cron: '*/5 * * * *', noRetry() {} };
    await worker.scheduled(event as never, { ...env, ...settings });
  }
  const state = async () => (await env.PRICES.get('monitor/state.json'))?.json();

  test('an alert is sent once and remembered', async () => {
    await check();
    await check();
    expect(sent).toEqual([
      {
        url: 'https://discord.example/hook',
        body: {
          content: 'Prices are late: Jita, Amarr, Dodixie, Rens, Hek (no prices found).',
          allowed_mentions: { parse: [] },
        },
      },
    ]);
    expect(await state()).toEqual({ lateHubs: ['jita', 'amarr', 'dodixie', 'rens', 'hek'] });
  });
  test('an unreadable index counts as no prices', async () => {
    await env.PRICES.put('index.json', '{"formatVersion":');
    await check();
    expect(sent).toHaveLength(1);
  });
  test('if Discord fails, the alert is tried again next time', async () => {
    discordStatus = 500;
    await expect(check()).rejects.toThrow('Discord answered 500');
    expect(await state()).toBeUndefined();
    discordStatus = 204;
    await check();
    expect(sent).toHaveLength(2);
    expect(await state()).toBeDefined();
  });
  test('damaged alert state starts again', async () => {
    await env.PRICES.put('monitor/state.json', '{"lateHubs":"all"}');
    await check();
    expect(sent).toHaveLength(1);
  });
  test('a missing webhook address is an error, not silence', async () => {
    await expect(check({ DISCORD_WEBHOOK_URL: '' })).rejects.toThrow('DISCORD_WEBHOOK_URL is not set');
    expect(await state()).toBeUndefined();
  });
});
