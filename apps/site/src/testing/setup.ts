/** Node has its own localStorage, which hides the one that belongs to the test browser. */
const browser = (globalThis as unknown as { jsdom: { window: typeof globalThis } }).jsdom.window;
Object.defineProperty(globalThis, 'localStorage', { value: browser.localStorage, configurable: true });
Object.defineProperty(globalThis, 'Storage', { value: browser.Storage, configurable: true });
