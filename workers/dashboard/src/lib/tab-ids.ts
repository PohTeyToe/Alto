// The ids of the shell's built-in tabs (the App Store, start pages, local pages), beside app tabs, which are live files.

/** appOS Desktop's Terminal and Browser tabs ("terminal-…", "browser-…"), which a tab list saved before Desktop went
 * (Dec 12, 2026) may still hold: dropped as it is read. This can go Jan 12, 2027. */
export const isRetiredId = (id: string) => /^(terminal|browser)-/.test(id);

/** The App Store's one tab (src/store), for the store's members. */
export const STORE_ID = "store";

export const isStoreId = (id: string) => id === STORE_ID;

/** A file-based app's start page (src/start): the shell's tab for an app opened without a file, until a file is picked. */
const START_PREFIX = "start-";

export const isStartId = (id: string) => id.startsWith(START_PREFIX);

/** The start page tab of the app with id `appId`. */
export const startId = (appId: string) => `${START_PREFIX}${appId}`;

/** The app a start page tab is of. */
export const startAppId = (id: string) => id.slice(START_PREFIX.length);

/** A local page's tab (src/lib/local-url.ts): "local-" and its URL in base64url, so the id is one path segment. */
const LOCAL_PREFIX = "local-";

export const isLocalId = (id: string) => id.startsWith(LOCAL_PREFIX);

/** The tab id of local page `url`. */
export const localId = (url: string) =>
  LOCAL_PREFIX + btoa(String.fromCharCode(...new TextEncoder().encode(url))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The URL a local page's tab id carries, unchecked (anyone can write an /apps/ link); undefined when it doesn't decode. */
export function localIdUrl(id: string): string | undefined {
  try {
    const b = atob(id.slice(LOCAL_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

/** Built-in tabs (the App Store, start pages, local pages): shell UI, not live files. */
export const isBuiltinId = (id: string) => isStoreId(id) || isStartId(id) || isLocalId(id);

/** The built-in apps' name, icon and app key: their tabs, tiles and windows. */
export const BUILTIN_APPS = {
  store: { name: "App Store", icon: "/icons/store.svg", appKey: "store" },
} as const;
