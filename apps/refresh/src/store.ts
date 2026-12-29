/** Where price files are published: a local folder, or Cloudflare R2. */

import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { AwsClient } from 'aws4fetch';
import { writeWhole } from './file.ts';

export interface Store {
  put(key: string, body: string, options: { cacheControl: string }): Promise<void>;
  /** Null when there is no such file. */
  get(key: string): Promise<string | null>;
  /** Every key that starts with `prefix`, which ends in a slash. */
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
}

export class FolderStore implements Store {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  async put(key: string, body: string): Promise<void> {
    const path = join(this.#root, key);
    await mkdir(dirname(path), { recursive: true });
    await writeWhole(path, body);
  }

  async get(key: string): Promise<string | null> {
    return orMissing(readFile(join(this.#root, key), 'utf8'), null);
  }

  async list(prefix: string): Promise<string[]> {
    const folder = join(this.#root, prefix);
    const entries = await orMissing(readdir(folder, { recursive: true, withFileTypes: true }), []);
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => relative(this.#root, join(entry.parentPath, entry.name)).split(sep).join('/'));
  }

  async delete(key: string): Promise<void> {
    await rm(join(this.#root, key), { force: true });
  }
}

async function orMissing<T, M>(reading: Promise<T>, missing: M): Promise<T | M> {
  try {
    return await reading;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return missing;
    throw error;
  }
}

const TIMEOUT_MS = 60_000;

export class R2Store implements Store {
  readonly #client: AwsClient;
  readonly #base: string;
  readonly #fetch: (request: Request) => Promise<Response>;

  constructor(options: {
    /** Such as https://<account>.r2.cloudflarestorage.com */
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    fetch: (request: Request) => Promise<Response>;
  }) {
    const { accessKeyId, secretAccessKey } = options;
    this.#client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
    this.#base = `${options.endpoint}/${options.bucket}`;
    this.#fetch = options.fetch;
  }

  async put(key: string, body: string, { cacheControl }: { cacheControl: string }): Promise<void> {
    const headers = { 'Cache-Control': cacheControl, 'Content-Type': 'application/json' };
    await this.#send(`write ${key}`, `/${key}`, { method: 'PUT', body, headers });
  }

  async get(key: string): Promise<string | null> {
    const response = await this.#send(`read ${key}`, `/${key}`, {}, [404]);
    return response.status === 404 ? null : response.text();
  }

  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const query = new URLSearchParams({ 'list-type': '2', prefix });
      if (token) query.set('continuation-token', token);
      const xml = await (await this.#send(`list ${prefix}`, `?${query}`, {})).text();
      // Keys and tokens never hold characters that XML has to escape.
      keys.push(...[...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) => match[1] ?? ''));
      token = /<NextContinuationToken>([^<]*)</.exec(xml)?.[1];
    } while (token);
    return keys;
  }

  async delete(key: string): Promise<void> {
    await this.#send(`delete ${key}`, `/${key}`, { method: 'DELETE' });
  }

  async #send(what: string, path: string, init: RequestInit, accepted: number[] = []): Promise<Response> {
    const request = await this.#client.sign(this.#base + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const response = await this.#fetch(request);
    if (response.ok || accepted.includes(response.status)) return response;
    await response.body?.cancel();
    throw new Error(`R2 answered ${response.status} to ${what}`);
  }
}
