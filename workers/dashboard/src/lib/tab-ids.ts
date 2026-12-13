// The ids of the shell's built-in tabs (terminals, browsers, the App Store, start pages), beside app tabs, which are
// live files. Every build has them; terminals and browsers open only in appOS Desktop (terminal/bridge.ts).

const TERMINAL_PREFIX = "terminal-";

export const isTerminalId = (id: string) => id.startsWith(TERMINAL_PREFIX);

const BROWSER_PREFIX = "browser-";

export const isBrowserId = (id: string) => id.startsWith(BROWSER_PREFIX);

/** The App Store's one tab (src/store), in every build. */
export const STORE_ID = "store";

export const isStoreId = (id: string) => id === STORE_ID;

/** A file-based app's start page (src/start): the shell's tab for an app opened without a file, until a file is picked. */
const START_PREFIX = "start-";

export const isStartId = (id: string) => id.startsWith(START_PREFIX);

/** The start page tab of the app with id `appId`. */
export const startId = (appId: string) => `${START_PREFIX}${appId}`;

/** The app a start page tab is of. */
export const startAppId = (id: string) => id.slice(START_PREFIX.length);

/** Built-in tabs (terminals, browsers, the App Store, start pages): shell UI, not live files. */
export const isBuiltinId = (id: string) => isTerminalId(id) || isBrowserId(id) || isStoreId(id) || isStartId(id);

/** The built-in apps' name, icon and app key: their tabs, tiles and windows. */
export const BUILTIN_APPS = {
  terminal: { name: "Terminal", icon: "/icons/terminal.svg", appKey: "terminal" },
  browser: { name: "Browser", icon: "/icons/browser.svg", appKey: "browser" },
  store: { name: "App Store", icon: "/icons/store.svg", appKey: "store" },
} as const;

/** The built-in app a tab id is, if it is one (not a start page, which is its app's). */
export const builtinAppOf = (id: string) =>
  isTerminalId(id) ? BUILTIN_APPS.terminal : isBrowserId(id) ? BUILTIN_APPS.browser : isStoreId(id) ? BUILTIN_APPS.store : undefined;

const randomHex = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function newTerminalId(): string {
  return `${TERMINAL_PREFIX}${randomHex()}`;
}

export function newBrowserId(): string {
  return `${BROWSER_PREFIX}${randomHex()}`;
}
