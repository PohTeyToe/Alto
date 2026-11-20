// The shell's file picker (01-spec/01-app-files.md, "Open and New"): an
// app asks with appos.files.open(); the shell shows its one Open sheet with
// this app's files on every host the shell is signed in to, and New on a
// host (the default one picked). The app gets only what the user picked or
// made there. Apps with appos.multiple may pick several: the shell saves
// them as a workspace, a file on this device that names them.
// One request at a time; FilePicker (src/components) answers it.
import type { InstalledApp } from "./apps";
import { CLOUD } from "./actors/model";
import { actorHosts, defaultActorHost } from "./actors/hosts";
import { backendApp, listActors, newActor } from "./backend";
import { createGrain, findActorGrain, grainsOf, type Grain } from "./grains";
import { innerBundle } from "./swbn/integrity";
import { readManifest } from "./swbn/manifest";
import { CloudError } from "./cloud";

export interface PickRequest {
  id: number;
  app: InstalledApp;
  multiple: boolean;
  resolve: (ids: string[] | null) => void;
}

let current: PickRequest | undefined;
const queue: PickRequest[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());
let seq = 0;

export const currentPick = () => current;
export function onPicks(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Shows the picker for `app`; the actor ids the user picked or made, or null when they cancelled. */
export function requestPick(app: InstalledApp, { multiple = false } = {}): Promise<string[] | null> {
  return new Promise((resolve) => {
    queue.push({ id: ++seq, app, multiple: multiple && app.multiple === true, resolve });
    if (!current) next();
  });
}

function next() {
  current = queue.shift();
  changed();
}

/** The picker's answer (FilePicker calls it once). */
export function answerPick(id: number, ids: string[] | null) {
  if (current?.id !== id) return;
  current.resolve(ids && ids.length ? ids : null);
  next();
}

/** The hosts New can make a file on: the cloud and every host the shell is signed in to; the default first. */
export function newHosts(): string[] {
  const all = [CLOUD, ...actorHosts().map((h) => h.id)];
  const def = defaultActorHost();
  return [def, ...all.filter((h) => h !== def)];
}

/** This app's actors on every host, for the picker. */
export const pickable = (app: InstalledApp) => listActors(backendApp(app));

/** A new file of the app on `host` (its first declared actor class). */
export async function newOnHost(app: InstalledApp, host: string): Promise<string> {
  let cls: string | undefined;
  try {
    cls = Object.keys(readManifest(innerBundle(new Uint8Array(app.bundle))).actors ?? {})[0];
  } catch {
    cls = undefined;
  }
  if (!cls) throw new CloudError("no-class", `${app.name} has no files on hosts.`);
  return (await newActor(backendApp(app), cls, { host })).id;
}

/**
 * What appos.files.open() answers: the ids, each now a file on this device
 * too (so it is on Home), and with several, the workspace that names them.
 */
export async function pickFiles(app: InstalledApp, { multiple = false } = {}): Promise<{ ids: string[]; workspace?: string } | null> {
  const ids = await requestPick(app, { multiple });
  if (!ids) return null;
  if (ids.length === 1) {
    if (!(await findActorGrain(app.id, ids[0]))) await createGrain(app, { kind: "cloud", actor: ids[0], from: "new" });
    return { ids };
  }
  return { ids, workspace: (await saveWorkspace(app, ids)).id };
}

/** A workspace: a file on this device naming several actors of the app; the same set reuses the one there is. */
export async function saveWorkspace(app: Pick<InstalledApp, "id" | "bundleId" | "name">, actors: string[]): Promise<Grain> {
  const key = [...actors].sort().join(" ");
  const had = (await grainsOf(app.id)).find((g) => g.actors && [...g.actors].sort().join(" ") === key);
  return had ?? createGrain(app, { kind: "cloud", actors, from: "new", title: `${app.name} workspace` });
}
