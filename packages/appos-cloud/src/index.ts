// appos-cloud: what an app's frame uses to reach its backend in the appOS
// cloud (docs/backend.md), and to know its own version.
//
//   import { appos } from "appos-cloud";
//   const cloud = await appos.cloud();          // signed-in user, or throws "signed-out"
//   const mine = cloud.instance("UserState");   // this user's own instance
//   const room = cloud.room("Board", "kitchen"); // a shared room
//   await room.call("addStroke", stroke);        // RPC to a method of the class
//   await room.fetch("/hello");                  // the class's fetch()
//   const url = await cloud.shareLink(room);     // a link that lets others join
//
// The shell (appOS) hands the app a short-lived token over postMessage; the
// app never sees an assistant-ui token or a key. Requests go to
// /__appos/cloud/* on the app's own origin.
const API = "/__appos/cloud/v1";
const BEARER = "appos.bearer.";
const VERSION_KEY = "appos:version";

export class CloudError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "CloudError";
  }
}

// --- The shell, over postMessage

function parentOrigin(): string | undefined {
  if (window.parent === window) return undefined;
  try {
    const a = location.ancestorOrigins?.[0];
    if (a) return a;
  } catch {
    /* not supported */
  }
  try {
    return document.referrer ? new URL(document.referrer).origin : undefined;
  } catch {
    return undefined;
  }
}

let seq = 0;
/** Asks the appOS shell; it answers only frames it opened, on their own origin. */
function ask<T>(type: string, data: Record<string, unknown> = {}, timeoutMs = 20_000): Promise<T> {
  if (window.parent === window) return Promise.reject(new CloudError("no-shell", "Open this app from appOS."));
  const id = `${Date.now()}-${++seq}`;
  const origin = parentOrigin();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      removeEventListener("message", onMessage);
      reject(new CloudError("timeout", `appOS did not answer ${type}.`));
    }, timeoutMs);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || (origin && e.origin !== origin)) return;
      const d = e.data as { type?: string; id?: string; error?: string; message?: string } | null;
      if (d?.type !== `${type}:reply` || d.id !== id) return;
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      if (d.error) reject(new CloudError(d.error, d.message ?? d.error));
      else resolve(d as T);
    };
    addEventListener("message", onMessage);
    // The request carries nothing secret; the answer goes to this origin only.
    window.parent.postMessage({ type, id, ...data }, origin ?? "*");
  });
}

interface Hello {
  did: string;
  /** The manifest's display version. */
  version: string;
  /** appos.build, when the app has builds: what orders versions. */
  build?: number;
  /** SHA-512 of the app's inner .wbn, hex: the build this frame runs. */
  hash: string;
}

let hello: Promise<Hello> | undefined;
const getHello = () => (hello ??= ask<Hello>("appos:hello").catch((e) => ((hello = undefined), Promise.reject(e))));

/** "0.0.1 (12)" for apps with builds, else the version. */
const labelOf = (h: Pick<Hello, "version" | "build">) => (h.build === undefined ? h.version : `${h.version} (${h.build})`);

// --- Versions: one origin, one active version per device

let current:
  | { version: string; build?: number; previousVersion?: string; upgrade?: { from: string; to: string } }
  | undefined;
const upgradeListeners: ((from: string, to: string) => void | Promise<void>)[] = [];

async function ready() {
  if (current) return current;
  const h = await getHello();
  // Kept as a label, so a new build with the same display version still counts.
  const label = labelOf(h);
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(VERSION_KEY);
    localStorage.setItem(VERSION_KEY, label);
  } catch {
    /* storage blocked: every launch looks like a first one */
  }
  current = {
    version: h.version,
    ...(h.build !== undefined ? { build: h.build } : {}),
    ...(stored && stored !== label ? { previousVersion: stored, upgrade: { from: stored, to: label } } : {}),
  };
  if (current.upgrade) for (const fn of upgradeListeners) void fn(current.upgrade.from, current.upgrade.to);
  return current;
}

// --- Sheets the SDK shows by itself (sign in, update, approve)

let sheetHost: HTMLElement | undefined;
function closeSheet() {
  sheetHost?.remove();
  sheetHost = undefined;
}

/** A small modal sheet inside the app's frame. */
export function showSheet(opts: {
  title: string;
  text: string;
  actions?: { label: string; primary?: boolean; run: () => void | Promise<void> }[];
  dismissable?: boolean;
}) {
  closeSheet();
  const host = document.createElement("div");
  host.setAttribute("data-appos-sheet", "");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    :host { all: initial; }
    .scrim { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: end center;
      background: rgb(0 0 0 / .35); font: 14px/1.4 ui-sans-serif, system-ui, sans-serif; }
    .sheet { box-sizing: border-box; width: min(420px, calc(100vw - 24px)); margin: 12px; padding: 18px;
      border-radius: 14px; background: #fff; color: #111; box-shadow: 0 10px 40px rgb(0 0 0 / .25); }
    h2 { margin: 0 0 6px; font-size: 16px; } p { margin: 0 0 14px; color: #555; }
    .row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    button { font: inherit; padding: 8px 14px; border-radius: 9px; border: 1px solid #ccc; background: transparent; color: inherit; cursor: pointer; }
    button.primary { background: #111; color: #fff; border-color: #111; }
    @media (prefers-color-scheme: dark) { .sheet { background: #1b1b1b; color: #eee; } p { color: #aaa; }
      button { border-color: #444; } button.primary { background: #eee; color: #111; border-color: #eee; } }
  </style><div class="scrim" role="dialog" aria-modal="true"><div class="sheet"><h2></h2><p></p><div class="row"></div></div></div>`;
  root.querySelector("h2")!.textContent = opts.title;
  root.querySelector("p")!.textContent = opts.text;
  const row = root.querySelector(".row")!;
  const actions = [...(opts.actions ?? [])];
  if (opts.dismissable !== false) actions.unshift({ label: "Not now", run: () => {} });
  for (const a of actions) {
    const b = document.createElement("button");
    b.textContent = a.label;
    if (a.primary) b.className = "primary";
    b.onclick = async () => {
      b.disabled = true;
      try {
        await a.run();
      } finally {
        closeSheet();
      }
    };
    row.append(b);
  }
  document.body.append(host);
  sheetHost = host;
}

let appName = document.title || "this app";

/** Shows the built-in sheet for a cloud problem the user can act on. */
export function explain(error: CloudError, room?: Room) {
  switch (error.code) {
    case "signed-out":
      showSheet({
        title: "Sign in to continue",
        text: `Sign in with assistant-ui to use ${appName}'s shared data${room ? " and join this room" : ""}.`,
        actions: [{ label: "Sign in with assistant-ui", primary: true, run: () => void ask("appos:sign-in").catch(() => {}) }],
      });
      break;
    case "update-required":
      showSheet({
        title: "Update to join",
        text: `This ${room ? "room" : "backend"} runs ${appName} ${error.details.version}. Update to join.`,
        actions: [
          {
            label: "Update",
            primary: true,
            run: () => void ask("appos:update-from-cloud", { hash: error.details.hash }, 120_000).catch(() => {}),
          },
        ],
      });
      break;
    case "upgrade-pending":
    case "upgrade-denied":
      showSheet({
        title: error.code === "upgrade-pending" ? "Waiting for the room owner" : "Update declined",
        text: error.message,
      });
      break;
  }
}

// --- Instances

type Init = RequestInit & { json?: unknown };

export class Instance {
  readonly path: string;
  constructor(
    readonly cloud: Cloud,
    path: string,
  ) {
    this.path = path;
  }

  /** The instance's base URL on this origin. */
  get url() {
    return new URL(this.path, location.origin).href;
  }

  /** Headers every request needs: the token and this build's version. */
  async headers(stale = false): Promise<Headers> {
    const [token, h] = await Promise.all([this.cloud.token(stale), getHello()]);
    return new Headers({
      Authorization: `Bearer ${token}`,
      // Display versions may be any text; headers carry bytes, so it is percent-encoded.
      "x-appos-client-version": encodeURIComponent(h.version),
      ...(h.build !== undefined ? { "x-appos-client-build": String(h.build) } : {}),
      "x-appos-client-hash": h.hash,
    });
  }

  /** fetch() to the class's own fetch handler, at `sub` under the instance. */
  async fetch(sub = "/", init: Init = {}): Promise<Response> {
    const send = async (stale: boolean) => {
      const headers = await this.headers(stale);
      new Headers(init.headers).forEach((v, k) => headers.set(k, v));
      let body = init.body;
      if (init.json !== undefined) {
        body = JSON.stringify(init.json);
        headers.set("content-type", "application/json");
      }
      return fetch(this.path + (sub.startsWith("/") ? sub : `/${sub}`).replace(/^\/$/, ""), { ...init, headers, body });
    };
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    if (!res.ok && this.cloud.ui) {
      const err = await errorOf(res.clone());
      if (err) explain(err, this instanceof Room ? this : undefined);
    }
    return res;
  }

  /** Calls a method of the backend class. Throws CloudError on failure. */
  async call<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
    const res = await this.fetch("/_rpc", { method: "POST", json: { method, args } });
    if (!res.ok) throw (await errorOf(res)) ?? new CloudError("rpc-error", `${method} failed (${res.status})`, res.status);
    return ((await res.json()) as { result: T }).result;
  }

  /** What the platform knows about the instance: owner, members, version, a pending update. */
  async info(): Promise<InstanceInfo> {
    return this.#platform<InstanceInfo>("/_info", { method: "GET" });
  }

  /** A WebSocket to the class's fetch handler (the token rides the subprotocol). */
  async websocket(sub = "/"): Promise<WebSocket> {
    const [token, h] = await Promise.all([this.cloud.token(), getHello()]);
    const url = new URL(this.path + sub, location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("appos_v", encodeURIComponent(h.version));
    if (h.build !== undefined) url.searchParams.set("appos_b", String(h.build));
    url.searchParams.set("appos_h", h.hash);
    return new WebSocket(url, ["appos", BEARER + token]);
  }

  async #platform<T>(sub: string, init: Init): Promise<T> {
    const res = await this.fetch(sub, init);
    if (!res.ok) throw (await errorOf(res)) ?? new CloudError("error", `${sub} failed (${res.status})`, res.status);
    return (await res.json()) as T;
  }
  protected platform<T>(sub: string, init: Init) {
    return this.#platform<T>(sub, init);
  }
}

export interface InstanceInfo {
  kind: "user" | "room";
  className: string;
  name?: string;
  owner: string;
  isOwner: boolean;
  members?: string[];
  running?: { version: string; build?: number; hash: string };
  pending?: { version: string; build?: number; hash: string; by: string; denied: boolean };
}

export class Room extends Instance {
  constructor(
    cloud: Cloud,
    readonly className: string,
    readonly name: string,
  ) {
    super(cloud, `${API}/room/${className}/${encodeURIComponent(name)}`);
  }
  /** Joins with a share link's key; afterwards the user is a member. */
  async join(key: string): Promise<void> {
    await this.platform("/_join", { method: "POST", json: { key } });
  }
  members(): Promise<{ owner: string; members: string[] }> {
    return this.platform("/_members", { method: "GET" });
  }
  /** Owner only: adds a user by id (what the dashboard shows as "Your appOS ID"). */
  addMember(user: string) {
    return this.platform<{ owner: string; members: string[] }>("/_members", { method: "POST", json: { user } });
  }
  removeMember(user: string) {
    return this.platform<{ owner: string; members: string[] }>("/_members", { method: "DELETE", json: { user } });
  }
  /** The room's current invite key (made on first use). */
  async inviteKey(): Promise<string> {
    return (await this.platform<{ key: string }>("/_invite", { method: "GET" })).key;
  }
  /** Owner only: a new key; every older share link stops working. */
  async rotateInvite(): Promise<string> {
    return (await this.platform<{ key: string }>("/_invite", { method: "POST" })).key;
  }
  /** Owner only: approves or declines the update a newer client asked for. */
  approveUpgrade(approve: boolean) {
    return this.platform("/_upgrade", { method: "POST", json: { approve } });
  }
  /**
   * Checks the room before connecting: shows the owner a waiting update
   * (Approve / Deny). Returns the info.
   */
  async open(): Promise<InstanceInfo> {
    const info = await this.info();
    if (this.cloud.ui && info.isOwner && info.pending && !info.pending.denied) {
      const p = info.pending;
      showSheet({
        title: "Update this room?",
        text: `Room wants to update ${appName} to ${p.version} (not in the published feed). It runs ${info.running?.version ?? "?"} now.`,
        dismissable: false,
        actions: [
          { label: "Deny", run: () => void this.approveUpgrade(false) },
          { label: "Approve", primary: true, run: () => void this.approveUpgrade(true) },
        ],
      });
    }
    return info;
  }
}

async function errorOf(res: Response): Promise<CloudError | undefined> {
  try {
    const b = (await res.json()) as { error?: string; message?: string } & Record<string, unknown>;
    if (typeof b.error === "string") return new CloudError(b.error, b.message ?? b.error, res.status, b);
  } catch {
    /* not JSON */
  }
  return undefined;
}

// --- The cloud

export class Cloud {
  #token?: { token: string; exp: number };
  #pending?: Promise<string>;
  constructor(
    readonly user: string,
    readonly app: string,
    token: { token: string; exp: number },
    readonly ui: boolean,
  ) {
    this.#token = token;
  }

  /** A fresh app token (cached until a minute before it expires). */
  token(stale = false): Promise<string> {
    const t = this.#token;
    if (!stale && t && t.exp * 1000 - Date.now() > 60_000) return Promise.resolve(t.token);
    this.#pending ??= ask<{ token: string; exp: number }>("appos:cloud-token")
      .then((r) => {
        this.#token = r;
        return r.token;
      })
      .finally(() => (this.#pending = undefined));
    return this.#pending;
  }

  /** This user's own instance of a class (one per user per app). */
  instance(className: string): Instance {
    return new Instance(this, `${API}/instance/${className}`);
  }

  /** A shared room. Whoever opens it first owns it. */
  room(className: string, name: string): Room {
    return new Room(this, className, name);
  }

  /** Adds a user (their appOS ID) to a room you own. */
  share(room: Room, user: string) {
    return room.addMember(user);
  }

  /** A link that opens this app in appOS and joins the room (its key rides the #fragment). */
  async shareLink(room: Room): Promise<string> {
    const key = await room.inviteKey();
    return (await ask<{ url: string }>("appos:share-link", { room: room.name, key })).url;
  }
}

async function connect({ ui = true }: { ui?: boolean } = {}): Promise<Cloud> {
  await ready().catch(() => undefined);
  try {
    const r = await ask<{ token: string; exp: number; user: string; did: string }>("appos:cloud-token");
    return new Cloud(r.user, r.did, r, ui);
  } catch (e) {
    if (ui && e instanceof CloudError) explain(e);
    throw e;
  }
}

/** The room a share link opened this app with ({ room, key }), once; it is removed from the URL. */
function launchRoom(): { room: string; key: string } | undefined {
  const m = /^#appos-room=([^&]+)&k=([A-Za-z0-9_-]+)$/.exec(location.hash);
  if (!m) return undefined;
  history.replaceState(history.state, "", location.pathname + location.search);
  return { room: decodeURIComponent(m[1]), key: m[2] };
}

let launched = launchRoom();

export const appos = {
  /** Connects to the appOS cloud as the signed-in user. */
  cloud: connect,
  /** { version, previousVersion }: previousVersion only on the first launch after an update. */
  ready,
  /** This build's manifest version (after ready()). */
  get version(): string | undefined {
    return current?.version;
  },
  /** This build's appos.build, if the app has builds (after ready()). */
  get build(): number | undefined {
    return current?.build;
  },
  /**
   * What this origin ran before, on the first launch after an update (after
   * ready()): the version, or "0.0.1 (12)" for apps with builds.
   */
  get previousVersion(): string | undefined {
    return current?.previousVersion;
  },
  /** Runs once, on the first launch after an update: migrate local data here. */
  onUpgrade(fn: (from: string, to: string) => void | Promise<void>) {
    upgradeListeners.push(fn);
    if (current?.upgrade) void fn(current.upgrade.from, current.upgrade.to);
    else void ready().catch(() => {});
  },
  /** The room a share link opened this app with ({ room, key }), the first time it is asked. */
  launchRoom() {
    const l = launched;
    launched = undefined;
    return l;
  },
  /** Names the app in the SDK's sheets. */
  setName(name: string) {
    appName = name;
  },
};

export default appos;
