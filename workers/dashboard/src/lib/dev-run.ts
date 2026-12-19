// Dev mode: an app `alto dev` serves on this computer, opened only from the link it prints,
// /dev/run#<port>.<key> (pages/DevRun.tsx), and only while it runs.
//
// The shell can't fetch http://127.0.0.1 from an https page (Safari refuses it as mixed content), so after a click it
// opens alto dev's bridge, a small window of its own at http://127.0.0.1:<port>/#<key> (packages/cli/dev/commands.mjs
// bridgePage). Being a window of its own, it reads the builds from its own origin, and posts each to this window. A
// message counts only from that window, from exactly http://127.0.0.1:<port>, with the link's key. Each build must be
// signed, by a did:key, and no app installed here may have its identity; it runs in the ordinary sandbox under that
// did:key, and is never stored, so it isn't on Home and doesn't open without alto dev.
import { appWithBundleId, isDevBuild, manifestFields, verifySigned, type InstalledApp } from "./apps";
import { readBundleMeta } from "./bundle-meta";
import { newPlacement } from "./origins";
import { sha256Hex } from "./swbn/digest";
import { labelForId } from "./swbn/identity";
import { isSigned } from "./swbn/integrity";

/** A dev link's port on this computer and alto dev's key for it (32 bytes, base64url). */
export interface DevLink {
  port: number;
  key: string;
}

/**
 * Where the bridge is, as the dev page sees it. idle: not connected yet (the bridge needs a click to open); blocked:
 * the browser didn't open its window; unreachable: alto dev didn't answer; refused: an alto dev answered with another
 * key; connected; stopped: alto dev stopped while its window stayed open; closed: its window closed.
 */
export type DevStatus = "idle" | "connecting" | "blocked" | "unreachable" | "refused" | "connected" | "stopped" | "closed";

export interface DevRunState {
  link?: DevLink;
  status: DevStatus;
  /** The build that runs, as the frame launches it. */
  app?: InstalledApp;
  /** Why the newest build doesn't run: alto dev's failed build, or one the shell refused. The last good one runs on. */
  problem?: string;
}

/** The link the page's #fragment names: `<port>.<key>`. */
export function parseDevLink(hash: string): DevLink | undefined {
  const m = /^#?(\d{1,5})\.([\w-]{43})$/.exec(hash);
  const port = m ? Number(m[1]) : 0;
  return m && port >= 1024 && port <= 65535 ? { port, key: m[2] } : undefined;
}

/** How long alto dev's bridge has to say hello once its window opens. */
const HELLO_MS = 10_000;
/** The tab's link, kept for a reload: the address bar doesn't keep the key. */
const KEPT = "alto:dev-run";

let state: DevRunState = { status: "idle", link: keptLink() };
const listeners = new Set<() => void>();
let bridge: { win: Window; origin: string; stop: () => void } | undefined;

function set(next: Partial<DevRunState>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export const devRunState = () => state;

export function onDevRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function keptLink(): DevLink | undefined {
  try {
    return parseDevLink(sessionStorage.getItem(KEPT) ?? "");
  } catch {
    return undefined;
  }
}

/** The page opened with `link`: kept for this tab, and the bridge to another link goes. */
export function openLink(link: DevLink) {
  try {
    sessionStorage.setItem(KEPT, `${link.port}.${link.key}`);
  } catch {
    // Not kept: a reload asks for the link again.
  }
  if (state.link?.port === link.port && state.link.key === link.key) return;
  bridge?.stop();
  bridge?.win.close();
  bridge = undefined;
  set({ link, status: "idle", app: undefined, problem: undefined });
}

/**
 * Opens the bridge to alto dev. Call it from the click itself: a browser opens a window only for one. The window is
 * named for the port, so connecting again reuses it.
 */
export function connect() {
  const link = state.link;
  if (!link) return;
  bridge?.stop();
  const origin = `http://127.0.0.1:${link.port}`;
  const win = window.open(`${origin}/#${link.key}`, `alto-dev-${link.port}`, "popup,width=380,height=200");
  if (!win) return set({ status: "blocked" });
  set({ status: "connecting", problem: undefined });
  let hello = false;
  let builds = Promise.resolve();
  const onMessage = (e: MessageEvent) => {
    const data = e.data as { type?: unknown; key?: unknown; hash?: unknown; bytes?: unknown; message?: unknown } | null;
    if (e.origin !== origin || e.source !== win || !data || data.key !== link.key) return;
    switch (data.type) {
      case "alto-dev:hello":
        hello = true;
        win.postMessage({ type: "alto-dev:connect", key: link.key }, origin);
        return;
      case "alto-dev:running":
        if (state.status !== "connected") set({ status: "connected" });
        return;
      case "alto-dev:build":
        if (data.bytes instanceof ArrayBuffer) {
          const bytes = data.bytes;
          builds = builds.then(() => take(bytes));
        }
        return;
      case "alto-dev:error":
        return set({ problem: `alto dev couldn't build it: ${String(data.message)}` });
      case "alto-dev:stopped":
        return set({ status: "stopped" });
      case "alto-dev:refused":
        return set({ status: "refused" });
      case "alto-dev:closed":
        return set({ status: "closed" });
    }
  };
  addEventListener("message", onMessage);
  const timer = setTimeout(() => {
    if (hello) return;
    stop();
    win.close();
    set({ status: "unreachable" });
  }, HELLO_MS);
  const watch = setInterval(() => {
    if (!win.closed) return;
    stop();
    set({ status: hello ? "closed" : "unreachable" });
  }, 1000);
  const stop = () => {
    removeEventListener("message", onMessage);
    clearTimeout(timer);
    clearInterval(watch);
    if (bridge?.win === win) bridge = undefined;
  };
  bridge = { win, origin, stop };
}

/** A build from the bridge: checked, then it runs in place of the one before. */
async function take(bytes: ArrayBuffer) {
  try {
    const app = await devApp(bytes);
    set({ app, problem: undefined, status: "connected" });
  } catch (e) {
    set({ problem: e instanceof Error ? e.message : String(e) });
  }
}

async function devApp(buffer: ArrayBuffer): Promise<InstalledApp> {
  const bytes = new Uint8Array(buffer);
  if (!isSigned(bytes)) throw new Error("alto dev sent a build that isn't signed.");
  const { inner, identity, manifest } = await verifySigned(bytes);
  if (identity.method !== "key") throw new Error(`A dev build runs as its dev key's did:key, not ${identity.id}.`);
  // Not the identity of an app installed here: a dev build would run as that app, on its origin and with its data.
  const installed = await appWithBundleId(identity.id);
  if (installed && !isDevBuild(installed)) throw new Error(`${installed.name} is installed here with this build's identity (${identity.id}), so it can't run in dev mode.`);
  const meta = readBundleMeta(inner);
  const app: InstalledApp = {
    id: `dev-run-${identity.id}`,
    key: await labelForId(identity.id),
    bundleId: identity.id,
    name: meta.name ?? "Dev app",
    icon: meta.icon,
    size: buffer.byteLength,
    addedAt: Date.now(),
    bundle: buffer,
    hash: await sha256Hex(buffer),
    ...manifestFields(manifest),
  };
  // Placed up front: a dev build isn't stored, so bootTarget couldn't keep a placement it made.
  return Object.assign(app, await newPlacement(app));
}
