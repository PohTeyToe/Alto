// Home's files (01-spec/01-app-files.md): every actor the user has on every
// host the shell is signed in to, and the files on this device (grains). A
// file opens its app bound to it. An app opened without a file follows the
// home rule: an app with appos.home opens its home file on the default host,
// made on first open; others open their only file, or list their files.
import { CLOUD, parseActorId, type Role } from "./actors/model";
import { actorHosts, defaultActorHost, type ActorEntry } from "./actors/hosts";
import { getApp, listApps, type AppSummary, type InstalledApp } from "./apps";
import { actorCall, backendApp, listActors, listTrash, newActor, type TrashEntry } from "./backend";
import { CloudError, loadAccount } from "./cloud";
import { createGrain, deleteActorGrains, deleteGrain, findActorGrain, grainsOf, hideActor, newGrain, type Eraser, type Grain } from "./grains";
import { innerBundle } from "./swbn/integrity";
import { readManifest } from "./swbn/manifest";

/** Where a file lives, for Home: "device", "cloud" or a host's name. */
export type FileHost = string;
export const DEVICE = "device";

export interface HomeFile {
  /** Its actor's id, or its grain's id for a file on this device. */
  key: string;
  app: AppSummary;
  title: string;
  host: FileHost;
  /** The actor it is, if it is one. */
  actor?: string;
  /** The user's role in it, as its host lists it (unknown for one only this device remembers). */
  role?: Role;
  /** This device's grain for it, once opened here. */
  grain?: Grain;
  home?: true;
  /** A workspace: the actors it names (Home shows it instead of them). */
  workspace?: string[];
  /** When it was last opened here (or made). */
  at?: number;
}

export const hostLabel = (host: FileHost) => (host === DEVICE ? "This device" : host === CLOUD ? "appOS cloud" : host);

/**
 * Home's list: each app's actors (by app id) and this device's grains, one
 * entry per file, most recently opened first. A grain of an actor is that
 * actor's file; actors no host lists any more still show from their grain.
 */
export function homeFiles(apps: AppSummary[], grains: Grain[], actors: Map<string, ActorEntry[]>, hidden: ReadonlySet<string> = new Set()): HomeFile[] {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const out = new Map<string, HomeFile>();
  for (const g of grains) {
    const app = byId.get(g.app);
    if (!app) continue;
    const host = g.actor ? (parseActorId(g.actor)?.host ?? CLOUD) : g.live ? CLOUD : DEVICE;
    const key = g.actor ?? g.id;
    // Two grains of one actor: the most recent wins.
    const at = g.openedAt ?? g.createdAt;
    const had = out.get(key);
    if (had && (had.at ?? 0) >= at) continue;
    out.set(key, { key, app, title: g.title || app.name, host, ...(g.actor ? { actor: g.actor } : {}), ...(g.actors ? { workspace: g.actors } : {}), grain: g, at });
  }
  for (const [appId, entries] of actors) {
    const app = byId.get(appId);
    if (!app) continue;
    for (const e of entries) {
      const ref = parseActorId(e.id);
      if (!ref) continue;
      const had = out.get(e.id);
      out.set(e.id, {
        key: e.id,
        app,
        title: had?.grain?.title || app.name,
        host: ref.host,
        actor: e.id,
        role: e.role,
        ...(had?.grain ? { grain: had.grain, at: had.at } : {}),
        ...(e.home ? { home: true as const } : {}),
      });
    }
  }
  // A workspace's actors show as the workspace.
  const inWorkspace = new Set(grains.filter((g) => g.actors && byId.has(g.app)).flatMap((g) => g.actors!));
  // Removed from Home here, or in the cloud's Trash.
  return [...out.values()].filter((f) => !f.actor || (!inWorkspace.has(f.actor) && !hidden.has(f.actor))).sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
}

/** Every installed app's actors and its cloud Trash, by app id. Apps from a URL have none. */
export async function listAllActors(): Promise<{ actors: Map<string, ActorEntry[]>; trash: Map<string, TrashEntry[]> }> {
  const apps = await listApps();
  const lists = await Promise.all(
    apps
      .filter((a) => !a.remote)
      .map(async (a) => {
        const full = await getApp(a.id);
        const b = full && backendApp(full);
        return [a.id, b ? await listActors(b) : [], b ? await listTrash(b) : []] as const;
      }),
  );
  return { actors: new Map(lists.map(([id, l]) => [id, l])), trash: new Map(lists.map(([id, , t]) => [id, t])) };
}

// --- Delete (01-spec/01-app-files.md, "Delete")

/** What Delete does to a file: "trash" (the cloud), "delete" (for good: another host, this device), or "remove" (only from Home here). */
export function deleteKind(f: HomeFile): "trash" | "delete" | "remove" {
  if (!f.actor || f.workspace) return "delete";
  if (f.role && f.role !== "owner") return "remove";
  return f.host === CLOUD ? "trash" : "delete";
}

/** Whether the shell is signed in to a file's host. */
export async function signedInTo(host: FileHost): Promise<boolean> {
  if (host === DEVICE) return true;
  if (host === CLOUD) return (await loadAccount()).status === "signed-in";
  return actorHosts().some((h) => h.id === host);
}

/**
 * Deletes a Home file. A file on this device (or a workspace, or a live
 * file) goes from this device. An actor its user owns is deleted on its host
 * (the cloud's goes to Trash); one shared with them leaves this Home only.
 * Throws the host's refusal; the file stays.
 */
export async function deleteFile(f: HomeFile, erase: Eraser): Promise<void> {
  const kind = deleteKind(f);
  if (!f.actor || f.workspace) return f.grain ? deleteGrain(f.grain.id, erase) : undefined;
  if (kind === "remove") return hideActor(f.actor, erase);
  if (!(await signedInTo(f.host))) throw new Error(`Sign in to ${hostLabel(f.host)} to delete.`);
  const app = await getApp(f.app.id);
  if (!app) throw new Error("That app is gone.");
  try {
    await actorCall(backendApp(app), f.actor, "_delete", { title: f.title });
  } catch (e) {
    // Gone from its host already: only this device remembered it.
    if (!(e instanceof CloudError && e.code === "no-actor")) throw e;
  }
  await deleteActorGrains(f.actor, erase);
}

/** A file in the cloud's Trash. */
export interface TrashFile {
  key: string;
  app: AppSummary;
  title: string;
  deleted: number;
}

export function trashFiles(apps: AppSummary[], trash: Map<string, TrashEntry[]>): TrashFile[] {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const out: TrashFile[] = [];
  for (const [appId, entries] of trash) {
    const app = byId.get(appId);
    if (app) for (const e of entries) out.push({ key: e.id, app, title: e.title || app.name, deleted: e.deleted });
  }
  return out.sort((a, b) => b.deleted - a.deleted);
}

/** Restore: back on Home, with its title. */
export async function restoreFile(t: TrashFile): Promise<void> {
  const app = await getApp(t.app.id);
  if (!app) throw new Error("That app is gone.");
  await actorCall(backendApp(app), t.key, "_restore");
  await createGrain(app, { kind: "cloud", actor: t.key, from: "home", ...(t.title !== app.name ? { title: t.title } : {}) });
}

/** Delete now: gone for good, before its 30 days. */
export async function purgeFile(t: TrashFile): Promise<void> {
  const app = await getApp(t.app.id);
  if (!app) throw new Error("That app is gone.");
  await actorCall(backendApp(app), t.key, "_purge");
}

/** This device's grain for an actor file: the one it has, or a new one. Returns the grain's id to open. */
export async function grainForActor(app: Pick<InstalledApp, "id" | "bundleId" | "name">, actor: string, from: Grain["from"] = "home"): Promise<string> {
  return ((await findActorGrain(app.id, actor)) ?? (await createGrain(app, { kind: "cloud", actor, from }))).id;
}

/** Opens a Home file: the grain id to navigate to. */
export async function openHomeFile(f: HomeFile): Promise<string> {
  if (f.grain) return f.grain.id;
  return grainForActor(f.app, f.actor!);
}

export interface HomeDeps {
  /** The app's actors on every host. */
  list(): Promise<ActorEntry[]>;
  /** Its home file on the default host: the one there is, or a new one. */
  create(): Promise<{ id: string }>;
  /** "cloud" or a host's name. */
  defaultHost: string;
}

/**
 * The home rule: the app's home file on the default host, made there on
 * first open. When the default host can't make one (the app declares no
 * actors it runs), its home file on another host. Returns the actor id.
 */
export async function homeFile(deps: HomeDeps): Promise<string> {
  const homes = (await deps.list()).filter((e) => e.home);
  const here = homes.find((e) => parseActorId(e.id)?.host === deps.defaultHost);
  if (here) return here.id;
  try {
    return (await deps.create()).id;
  } catch (e) {
    if (homes[0]) return homes[0].id;
    throw e;
  }
}

/** The class an app's new actors are: the first its manifest declares. */
function firstClass(app: InstalledApp): string | undefined {
  try {
    return Object.keys(readManifest(innerBundle(new Uint8Array(app.bundle))).actors ?? {})[0];
  } catch {
    return undefined;
  }
}

/**
 * What opening an app (from Apps, or an install link) does: its home file
 * (appos.home), else its only file, else a new one. Several: undefined, and
 * Home lists them with New.
 */
export async function openApp(appId: string): Promise<string | undefined> {
  const app = await getApp(appId);
  if (!app) throw new Error("That app is gone.");
  const b = backendApp(app);
  const actors = app.remote ? [] : await listActors(b);
  if (app.home) {
    const cls = firstClass(app);
    const actor = await homeFile({
      list: async () => actors,
      create: () => (cls ? newActor(b, cls, { home: true }) : Promise.reject(new Error(`${app.name} has no home file on any host yet.`))),
      defaultHost: defaultActorHost(),
    });
    return grainForActor(app, actor);
  }
  const own = homeFiles([app], await grainsOf(app.id), new Map([[app.id, actors]]));
  if (own.length === 1) return openHomeFile(own[0]);
  if (own.length > 1) return undefined;
  return newFile(app);
}

/** New: an actor on the default host when the app has actors, else a file on this device. Returns the grain id. */
export async function newFile(app: InstalledApp): Promise<string> {
  const cls = app.remote ? undefined : firstClass(app);
  if (!cls) return (await newGrain(app)).id;
  try {
    return await grainForActor(app, (await newActor(backendApp(app), cls)).id, "new");
  } catch (e) {
    // No host to make it on (signed out of the cloud, or no cloud here): a file on this device, and the app says why.
    if (e instanceof CloudError && (e.code === "signed-out" || e.code === "unavailable")) return (await newGrain(app)).id;
    throw e;
  }
}
