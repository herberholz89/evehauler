/** Downloads every market order in a region from ESI. Section 6.3 of the design. */

const COMPATIBILITY_DATE = '2026-11-19';
const TIMEOUT_MS = 30_000;
const RETRY_WAITS_MS = [1_000, 4_000];
const DEFAULT_WAIT_SECONDS = 60;
/** The allowance comes back gradually over 15 minutes, so a few minutes restores a useful part of it. */
const LOW_ALLOWANCE_WAIT_SECONDS = 300;
const LOWEST_ALLOWANCE = 0.2;

export interface Order {
  order_id: number;
  type_id: number;
  is_buy_order: boolean;
  price: number;
  volume_remain: number;
  volume_total: number;
  min_volume: number;
  location_id: number;
  system_id: number;
  range: string;
  issued: string;
  duration: number;
}

export interface Snapshot {
  regionId: number;
  orders: Order[];
  lastModified: Date;
  expires: Date;
}

export class IncompleteSnapshot extends Error {
  override name = 'IncompleteSnapshot';
}

export class RateLimited extends Error {
  override name = 'RateLimited';
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type Sleep = (ms: number) => Promise<void>;

export interface EsiOptions {
  fetch: Fetch;
  sleep: Sleep;
  now: () => Date;
  userAgent: string;
  /** Open requests for one region. */
  maxConnections?: number;
}

interface Page {
  orders: Order[];
  pages: number;
  lastModified: number;
  expires: number;
  allowanceIsLow: boolean;
}

export class EsiClient {
  readonly #options: EsiOptions;

  constructor(options: EsiOptions) {
    this.#options = options;
  }

  async regionOrders(regionId: number): Promise<Snapshot> {
    const first = await this.#page(regionId, 1);
    const pages = [first];
    let next = 2;
    let failed = false;

    const worker = async (): Promise<void> => {
      while (!failed && next <= first.pages) {
        const number = next++;
        try {
          if (pages.at(-1)?.allowanceIsLow) {
            throw new RateLimited('Less than 20% of the ESI allowance is left', LOW_ALLOWANCE_WAIT_SECONDS);
          }
          const page = await this.#page(regionId, number);
          if (page.lastModified !== first.lastModified) {
            throw new IncompleteSnapshot(`Page ${number} of region ${regionId} is from a different refresh`);
          }
          pages.push(page);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    };
    // Wait for every worker, so no request is still running when a failure is reported.
    const results = await Promise.allSettled(Array.from({ length: this.#options.maxConnections ?? 8 }, worker));
    const errors = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
    if (errors.length > 0) throw errors.find((error) => error instanceof RateLimited) ?? errors[0];

    const orders = new Map<number, Order>();
    for (const page of pages) for (const order of page.orders) orders.set(order.order_id, order);
    return {
      regionId,
      orders: [...orders.values()],
      lastModified: new Date(first.lastModified),
      expires: new Date(first.expires),
    };
  }

  async #page(regionId: number, page: number): Promise<Page> {
    const what = `Page ${page} of region ${regionId}`;
    let problem = '';
    for (const wait of [...RETRY_WAITS_MS, null]) {
      try {
        return await this.#request(regionId, page, what);
      } catch (error) {
        if (error instanceof RateLimited || error instanceof IncompleteSnapshot) throw error;
        problem = error instanceof Error ? error.message : String(error);
      }
      if (wait !== null) await this.#options.sleep(wait);
    }
    throw new IncompleteSnapshot(`${what} failed three times: ${problem}`);
  }

  /** Throws a plain error for anything worth retrying. */
  async #request(regionId: number, page: number, what: string): Promise<Page> {
    const url = `https://esi.evetech.net/markets/${regionId}/orders?order_type=all&page=${page}`;
    const response = await this.#options.fetch(url, {
      headers: { 'User-Agent': this.#options.userAgent, 'X-Compatibility-Date': COMPATIBILITY_DATE },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { headers, status } = response;
    if (!response.ok) {
      await response.body?.cancel();
      if (status === 429 || status === 420) {
        throw new RateLimited(`${what}: ESI answered ${status}`, this.#waitSeconds(headers));
      }
      if (status < 500) throw new IncompleteSnapshot(`${what}: ESI answered ${status}`);
      throw new Error(`ESI answered ${status}`);
    }

    const orders = (await response.json()) as Order[];
    const pages = Number(headers.get('X-Pages') || NaN);
    const lastModified = Date.parse(headers.get('Last-Modified') ?? '');
    const expires = Date.parse(headers.get('Expires') ?? '');
    if (!Array.isArray(orders) || !(pages >= 1) || Number.isNaN(lastModified) || Number.isNaN(expires)) {
      throw new IncompleteSnapshot(`${what}: the reply is missing its page count or times`);
    }
    return { orders, pages, lastModified, expires, allowanceIsLow: isAllowanceLow(headers) };
  }

  #waitSeconds(headers: Headers): number {
    const value = headers.get('Retry-After') ?? headers.get('X-Esi-Error-Limit-Reset') ?? '';
    const seconds = Number(value || NaN);
    if (seconds >= 0) return seconds;
    const until = (Date.parse(value) - this.#options.now().getTime()) / 1000;
    return until >= 0 ? Math.ceil(until) : DEFAULT_WAIT_SECONDS;
  }
}

function isAllowanceLow(headers: Headers): boolean {
  // The limit looks like "12000/15m".
  const limit = Number.parseInt(headers.get('X-Ratelimit-Limit') ?? '', 10);
  const remaining = Number(headers.get('X-Ratelimit-Remaining') || NaN);
  return remaining < LOWEST_ALLOWANCE * limit;
}
