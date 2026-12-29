import type { Order } from '../src/esi.ts';

export const order = (order_id: number, change: Partial<Order> = {}): Order => ({
  order_id,
  type_id: 34,
  is_buy_order: false,
  price: 100,
  volume_remain: 10,
  volume_total: 10,
  min_volume: 1,
  location_id: 60003760,
  system_id: 30000142,
  range: 'region',
  issued: '2026-12-24T09:00:00Z',
  duration: 90,
  ...change,
});

type Reply = { status?: number; headers?: Record<string, string>; body?: string } | 'network-error';

/** A stand-in for ESI that serves pages of orders and can be told to misbehave. */
export class FakeEsi {
  now = Date.parse('2026-12-24T10:00:00Z');
  lastModified = '2026-12-24T09:58:00Z';
  expires = '2026-12-24T10:03:00Z';
  remaining = 11_000;
  pages: Record<number, Order[][]> = {};
  requests: { url: URL; headers: Headers; at: number }[] = [];
  sleeps: number[] = [];
  open = 0;
  mostOpen = 0;
  /** Return a reply to replace the normal one. `attempt` counts requests for that page from 1. */
  misbehave: (page: number, attempt: number, region: number) => Reply | undefined = () => undefined;

  readonly sleep = (ms: number): Promise<void> => {
    this.sleeps.push(ms);
    this.now += ms;
    return Promise.resolve();
  };

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    const page = Number(url.searchParams.get('page'));
    const region = Number(/markets\/(\d+)\/orders/.exec(url.pathname)?.[1]);
    this.requests.push({ url, headers: new Headers(init?.headers), at: this.now });
    this.open += 1;
    this.mostOpen = Math.max(this.mostOpen, this.open);
    await new Promise((resolve) => setTimeout(resolve, 1));
    this.open -= 1;

    const attempt = this.requests.filter(({ url: other }) => other.href === url.href).length;
    const reply = this.misbehave(page, attempt, region) ?? {};
    if (reply === 'network-error') throw new TypeError('fetch failed');
    const pages = this.pages[region] ?? [];
    return new Response(reply.body ?? JSON.stringify(pages[page - 1] ?? []), {
      status: reply.status ?? 200,
      headers: {
        'X-Pages': String(pages.length),
        'Last-Modified': new Date(this.lastModified).toUTCString(),
        Expires: new Date(this.expires).toUTCString(),
        'X-Ratelimit-Limit': '12000/15m',
        'X-Ratelimit-Remaining': String(this.remaining),
        ...reply.headers,
      },
    });
  };
}
