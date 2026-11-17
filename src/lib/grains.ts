// Grains: the user's files (decision 19). A grain is one instance of an app,
// local to this device or a cloud room, and references the app's code (the
// signed bundle in `apps`, cached out of sight). Home holds launchers (one
// per app, listing its grains) and folders; grains opened from a link or a
// file land in Recent until they are added to Home.
//
// Every grain of an app runs on the app's one origin (label(DID)), so local
// grains share its storage. Apps keep them apart with appos.grain().id; the
// app's first grain (`primary`) owns what the origin held before grains.
import { getAppOrder, listApps, removeApp, type AppSummary, type InstalledApp } from "./apps";
import { GRAINS, META, req, store } from "./db";
import { parseSignedBundle } from "./swbn/integrity";
import { readManifest } from "./swbn/manifest";

export interface Grain {
  id: string;
  /** The app record (`apps` store) holding its code. */
  app: string;
  /** The app's DID. */
  did: string;
  /** "local": on this device only. "cloud": a room in the appOS cloud. */
  kind: "local" | "cloud";
  /** Cloud grains: the room's name. */
  room?: string;
  /** Local grains made from a file link (/a/<did>/<name>#d=…): the link's name. */
  link?: string;
  /**
   * A live file in the appOS cloud (/f/<id>#k=<key>): its data lives there and
   * syncs with everyone who has the link. No owner; the key is the capability.
   */
  live?: { id: string; key: string };
  /** Shown in the launcher and Recent; the app's name when missing. */
  title?: string;
  /** How it got here. */
  from: "migrated" | "home" | "link" | "file" | "new";
  /** The app's first grain: it owns the origin's data from before grains. */
  primary?: boolean;
  /** On Home (in its app's launcher). False: in Recent. */
  kept: boolean;
  createdAt: number;
  openedAt?: number;
  /** SHA-512 of the build it last ran (the inner .wbn, like share links). */
  hash?: string;
}

export type HomeEntry =
  | { type: "app"; id: string }
  | { type: "folder"; id: string; name: string; apps: string[] }
  /** A built-in desktop app (Browser, Terminal: `builtin:<key>`), placed like
   * any app. Kept where it doesn't exist (the web), just not shown there. */
  | { type: "builtin"; id: string };

const HOME_KEY = "home-layout";
const MIGRATED_KEY = "grains-migrated";
const REMOVED_PREFIX = "grains-removed:";
const CHANGED = "appos:grains-changed";

export function notifyGrainsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
}

/** Calls `fn` whenever grains or Home change. */
export function onGrainsChanged(fn: () => void): () => void {
  window.addEventListener(CHANGED, fn);
  return () => window.removeEventListener(CHANGED, fn);
}

async function allGrains(): Promise<Grain[]> {
  return (await req((await store("readonly", GRAINS)).getAll())) as Grain[];
}

async function putGrain(g: Grain) {
  await req((await store("readwrite", GRAINS)).put(g));
}

let migration: Promise<void> | undefined;
/**
 * Once per device: every installed app becomes a launcher with one grain,
 * whose id is the app's id, so its origin, data, tabs and /apps/<id> links
 * stay. Apps that were only open from a share link go to Recent.
 */
export function migrateToGrains(): Promise<void> {
  migration ??= (async () => {
    if (await req((await store("readonly", META)).get(MIGRATED_KEY))) return;
    const apps = await listApps();
    const have = new Set((await allGrains()).map((g) => g.app));
    for (const app of apps) {
      if (have.has(app.id)) continue;
      await putGrain({
        id: app.id,
        app: app.id,
        did: app.bundleId,
        kind: "local",
        from: "migrated",
        primary: true,
        kept: !app.temporary,
        createdAt: app.addedAt,
        ...(app.lastOpenedAt ? { openedAt: app.lastOpenedAt } : {}),
      });
    }
    const order = await getAppOrder();
    const rank = new Map(order.map((id, i) => [id, i]));
    const home: HomeEntry[] = apps
      .filter((a) => !a.temporary)
      .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.addedAt - b.addedAt)
      .map((a) => ({ type: "app", id: a.id }));
    const meta = await store("readwrite", META);
    if (!(await req(meta.get(HOME_KEY)))) meta.put(home, HOME_KEY);
    await req(meta.put(true, MIGRATED_KEY));
  })().catch((e) => {
    migration = undefined;
    throw e;
  });
  return migration;
}

/** Test hook: run the migration check again. */
export function resetGrainMigration() {
  migration = undefined;
}

export async function listGrains(): Promise<Grain[]> {
  await migrateToGrains();
  return allGrains();
}

export async function getGrain(id: string): Promise<Grain | undefined> {
  await migrateToGrains();
  return req((await store("readonly", GRAINS)).get(id));
}

/** An app's grains, most recently opened first. */
export async function grainsOf(appId: string): Promise<Grain[]> {
  return sortRecent((await listGrains()).filter((g) => g.app === appId));
}

export function sortRecent(grains: Grain[]): Grain[] {
  return [...grains].sort((a, b) => (b.openedAt ?? b.createdAt) - (a.openedAt ?? a.createdAt));
}

/** The title to show: the grain's own, else the app's name. */
export function grainTitle(g: Pick<Grain, "title">, app: Pick<AppSummary, "name"> | undefined): string {
  return g.title || app?.name || "Untitled";
}

const roomName = () =>
  `g-${[...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 14)}`;

/** Makes a grain of `app`. The first grain of an app takes the app's id. */
export async function createGrain(
  app: Pick<InstalledApp, "id" | "bundleId" | "name">,
  opts: {
    kind?: "local" | "cloud";
    room?: string;
    link?: string;
    live?: { id: string; key: string };
    from: Grain["from"];
    kept: boolean;
    title?: string;
  },
): Promise<Grain> {
  const existing = (await listGrains()).filter((g) => g.app === app.id);
  const first = existing.length === 0 && !(await getGrain(app.id));
  const kind = opts.kind ?? "local";
  const grain: Grain = {
    id: first ? app.id : crypto.randomUUID(),
    app: app.id,
    did: app.bundleId,
    kind,
    ...(kind === "cloud" ? { room: opts.room ?? roomName() } : opts.link ? { link: opts.link } : {}),
    ...(kind === "local" && opts.live ? { live: { id: opts.live.id, key: opts.live.key } } : {}),
    ...(opts.title ? { title: opts.title } : !first && opts.from === "new" ? { title: `${app.name} ${existing.length + 1}` } : {}),
    from: opts.from,
    ...(first ? { primary: true } : {}),
    kept: opts.kept,
    createdAt: Date.now(),
  };
  await putGrain(grain);
  if (opts.kept) await addToHome(app.id);
  notifyGrainsChanged();
  return grain;
}

/** The app's grain for a cloud room, if this device has one. */
export async function findRoomGrain(appId: string, room: string): Promise<Grain | undefined> {
  return (await listGrains()).find((g) => g.app === appId && g.kind === "cloud" && g.room === room);
}

/** The app's local grain made from the file link named `link`, if this device has one. */
export async function findLinkGrain(appId: string, link: string): Promise<Grain | undefined> {
  return (await listGrains()).find((g) => g.app === appId && g.kind === "local" && g.link === link);
}

/** The app's grain for a live file, if this device has one. */
export async function findLiveGrain(appId: string, fileId: string): Promise<Grain | undefined> {
  return (await listGrains()).find((g) => g.app === appId && g.live?.id === fileId);
}

export async function updateGrain(id: string, patch: Partial<Pick<Grain, "title" | "openedAt" | "kept" | "hash" | "live">>) {
  const g = await getGrain(id);
  if (!g) return;
  await putGrain({ ...g, ...patch });
  if (patch.kept && !g.kept) await addToHome(g.app);
  if ("title" in patch || "kept" in patch || "live" in patch) notifyGrainsChanged();
}

/** Keeps a grain from Recent: it goes into its app's launcher on Home. */
export function keepGrain(id: string) {
  return updateGrain(id, { kept: true });
}

/** True if the app's signed manifest declares a backend. */
export function hasBackend(app: Pick<InstalledApp, "bundle">): boolean {
  try {
    return Boolean(readManifest(parseSignedBundle(new Uint8Array(app.bundle)).bundle).backend);
  } catch {
    return false;
  }
}

/** "New" in a launcher: cloud when signed in and the app has a backend, else local. */
export function newGrain(app: InstalledApp, { signedIn, kept = true }: { signedIn: boolean; kept?: boolean }) {
  return createGrain(app, { kind: signedIn && hasBackend(app) ? "cloud" : "local", from: "new", kept });
}

// --- Removing

/** Erases an app origin's own data (localStorage, IndexedDB, caches, OPFS). */
export type Eraser = (app: AppSummary) => Promise<void>;

/**
 * Deletes a grain and its data. Local data: when it was the app's last local
 * grain, the app origin's storage is erased; otherwise the app is told at its
 * next launch (appos.onGrainRemoved), since grains share the origin. A cloud
 * grain leaves this device; the room stays for its other members.
 * App code no grain and no launcher references is removed.
 */
export async function deleteGrain(id: string, erase: Eraser): Promise<void> {
  const g = await getGrain(id);
  if (!g) return;
  await req((await store("readwrite", GRAINS)).delete(id));
  const rest = (await listGrains()).filter((o) => o.app === g.app);
  const app = (await listApps()).find((a) => a.id === g.app);
  if (g.kind === "local" && app) {
    if (rest.some((o) => o.kind === "local")) await noteRemoved(g.app, g.id);
    else await erase(app).catch((e) => console.warn("[appos] could not erase", app.name, e));
  }
  if (rest.length === 0 && !(await onHome(g.app))) await removeApp(g.app);
  notifyGrainsChanged();
}

/** Removes an app from Home with every grain of it, their data and its code. */
export async function removeFromHome(appId: string, erase: Eraser): Promise<void> {
  await setHome(dropEmpty(without(await getHome(), appId)));
  for (const g of await grainsOf(appId)) await deleteGrain(g.id, erase);
  if ((await listApps()).some((a) => a.id === appId)) {
    const app = (await listApps()).find((a) => a.id === appId)!;
    await erase(app).catch(() => {});
    await removeApp(appId);
  }
  notifyGrainsChanged();
}

async function noteRemoved(appId: string, grainId: string) {
  const s = await store("readwrite", META);
  const list = ((await req(s.get(REMOVED_PREFIX + appId))) as string[] | undefined) ?? [];
  await req(s.put([...new Set([...list, grainId])].slice(-200), REMOVED_PREFIX + appId));
}

/** Grains of this app deleted since it last ran; cleared once the app has them. */
export async function takeRemoved(appId: string): Promise<string[]> {
  const s = await store("readwrite", META);
  const list = ((await req(s.get(REMOVED_PREFIX + appId))) as string[] | undefined) ?? [];
  if (list.length) await req(s.delete(REMOVED_PREFIX + appId));
  return list;
}

// --- Home: launchers and folders

async function savedHome(): Promise<HomeEntry[]> {
  return ((await req((await store("readonly", META)).get(HOME_KEY))) as HomeEntry[] | undefined) ?? [];
}

const inEntries = (entries: HomeEntry[], appId: string) =>
  entries.some((e) => (e.type === "app" ? e.id === appId : e.type === "folder" && e.apps.includes(appId)));

/** Home as saved, without apps that are gone. Apps with a kept grain are always on it. */
export async function getHome(): Promise<HomeEntry[]> {
  await migrateToGrains();
  const saved = await savedHome();
  const apps = new Set((await listApps()).map((a) => a.id));
  const seen = new Set<string>();
  const out: HomeEntry[] = [];
  for (const e of saved) {
    if (e.type === "app") {
      if (apps.has(e.id) && !seen.has(e.id)) out.push(e);
      seen.add(e.id);
    } else if (e.type === "builtin") {
      if (!seen.has(e.id)) out.push(e);
      seen.add(e.id);
    } else {
      const inside = e.apps.filter((a) => apps.has(a) && !seen.has(a));
      inside.forEach((a) => seen.add(a));
      out.push({ ...e, apps: inside });
    }
  }
  for (const g of await allGrains()) {
    if (g.kept && apps.has(g.app) && !seen.has(g.app)) {
      out.push({ type: "app", id: g.app });
      seen.add(g.app);
    }
  }
  return out;
}

export async function setHome(entries: HomeEntry[]): Promise<void> {
  await req((await store("readwrite", META)).put(entries, HOME_KEY));
  notifyGrainsChanged();
}

export async function onHome(appId: string): Promise<boolean> {
  return inEntries(await getHome(), appId);
}

/** Puts an app's launcher on Home (at the end) if it isn't saved there yet. */
export async function addToHome(appId: string): Promise<void> {
  await migrateToGrains();
  const saved = await savedHome();
  if (inEntries(saved, appId)) return;
  await setHome([...saved, { type: "app", id: appId }]);
}

const without = (entries: HomeEntry[], appId: string): HomeEntry[] =>
  entries.map((e) => (e.type === "folder" ? { ...e, apps: e.apps.filter((a) => a !== appId) } : e)).filter((e) => !(e.type === "app" && e.id === appId));

/** Moves an app into a folder, or into a new one (named `name`) when `folderId` is undefined. */
export async function moveToFolder(appId: string, folderId: string | undefined, name = "Folder"): Promise<string> {
  const home = await getHome();
  const at = home.findIndex((e) => (e.type === "app" ? e.id === appId : e.type === "folder" && e.apps.includes(appId)));
  let next = without(home, appId);
  const id = folderId ?? `f-${crypto.randomUUID()}`;
  if (folderId) {
    next = next.map((e) => (e.type === "folder" && e.id === folderId ? { ...e, apps: [...e.apps, appId] } : e));
  } else {
    next.splice(at < 0 ? next.length : Math.min(at, next.length), 0, { type: "folder", id, name, apps: [appId] });
  }
  await setHome(dropEmpty(next));
  return id;
}

/** Drag an app onto another: both go into a new folder where the target was. */
export async function makeFolder(appId: string, targetId: string, name = "Folder"): Promise<string> {
  const home = await getHome();
  const at = home.findIndex((e) => e.type === "app" && e.id === targetId);
  let next = without(without(home, appId), targetId);
  const id = `f-${crypto.randomUUID()}`;
  const slot = Math.max(0, Math.min(at, next.length));
  next.splice(slot, 0, { type: "folder", id, name, apps: [targetId, appId] });
  await setHome(dropEmpty(next));
  return id;
}

/** Takes an app out of its folder, onto Home after the folder. */
export async function moveOutOfFolder(appId: string): Promise<void> {
  const home = await getHome();
  const at = home.findIndex((e) => e.type === "folder" && e.apps.includes(appId));
  if (at < 0) return;
  const next = without(home, appId);
  next.splice(at + 1, 0, { type: "app", id: appId });
  await setHome(dropEmpty(next));
}

export async function renameFolder(folderId: string, name: string): Promise<void> {
  const clean = name.trim().slice(0, 60) || "Folder";
  await setHome((await getHome()).map((e) => (e.type === "folder" && e.id === folderId ? { ...e, name: clean } : e)));
}

/** Saves a folder's own order. */
export async function setFolderApps(folderId: string, apps: string[]): Promise<void> {
  await setHome((await getHome()).map((e) => (e.type === "folder" && e.id === folderId ? { ...e, apps } : e)));
}

const dropEmpty = (entries: HomeEntry[]) => entries.filter((e) => e.type !== "folder" || e.apps.length > 0);
