/** Node has its own localStorage, which hides the one that belongs to the test browser. */
const browser = (globalThis as unknown as { jsdom: { window: typeof globalThis } }).jsdom.window;
Object.defineProperty(globalThis, 'localStorage', { value: browser.localStorage, configurable: true });
Object.defineProperty(globalThis, 'Storage', { value: browser.Storage, configurable: true });
/** The test browser draws nothing, so it has no scrolling or media queries of its own. */
browser.Element.prototype.scrollIntoView = () => {};
browser.matchMedia = () => ({ matches: false }) as MediaQueryList;
