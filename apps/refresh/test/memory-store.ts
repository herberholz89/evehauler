import type { Store } from '../src/store.ts';

export class MemoryStore implements Store {
  files = new Map<string, { body: string; cacheControl: string }>();
  writes: string[] = [];
  failOn: RegExp | null = null;
  failDeletes = false;

  put(key: string, body: string, { cacheControl }: { cacheControl: string }): Promise<void> {
    if (this.failOn?.test(key)) return Promise.reject(new Error('upload interrupted'));
    this.writes.push(key);
    this.files.set(key, { body, cacheControl });
    return Promise.resolve();
  }
  get(key: string): Promise<string | null> {
    return Promise.resolve(this.files.get(key)?.body ?? null);
  }
  list(prefix: string): Promise<string[]> {
    return Promise.resolve([...this.files.keys()].filter((key) => key.startsWith(prefix)));
  }
  delete(key: string): Promise<void> {
    if (this.failDeletes) return Promise.reject(new Error('delete refused'));
    this.files.delete(key);
    return Promise.resolve();
  }
}
