// Removing an installed app as the person asked, from Home's Remove or an app that can no longer open: one path for
// both. Each remove's time goes to the shell's perf reports, whole ("remove app") and step by step ("remove app: load"),
// in fixed words and times only; a failed one is filed as remove-failed.
//
// Remove answers at the tap and erases after (removeApps), so that work outlives the page that asked: which
// apps are being removed, and a failure not shown yet, live here, below any page, and Home reads them as it mounts
// (useRemovals). The requests are kept for this browser (localStorage), where every tab follows them: each hides the
// app, its installs over it wait (removalOf), and a removal cut short, by a reload or by its tab closing, goes on in the
// next tab there is. It goes on only on the install it was asked for, unused since: any other comes back, saying so.
import { useSyncExternalStore } from "react";
import { appWithBundleId, getApp, sameInstall, updateApp } from "./apps";
import { fileRemoveFailed, fileShellTiming } from "./error-filing";
import { liveFilesOf, removeAppWithFiles } from "./live-files";
import { eraseAppData, type EraseMark } from "./sandbox";

/** How many apps a Remove erases at once: each waits mostly on its own sandbox page, so ten take about as long as three. */
const REMOVE_AT_ONCE = 4;
/** The storage key prefix of a removal under way, by the app's id: its Kept request. */
const KEPT = "alto:removing:";

/** An app to remove: its files on this device its confirm counted, and which install of it that was (InstalledApp.install). */
export interface Removal {
  id: string;
  local: string[] | undefined;
  install: string | undefined;
}
/** `at`: when it was asked. Absent on one kept before Dec 22, 2026, which says neither when nor of which install. */
type Kept = Partial<Removal> & { at?: number };

/** Apps being removed. */
const pending = new Set<string>();
/** Removed in this page: still hidden, so a Home that hasn't reread its apps yet doesn't show them again (ids are never reused). */
const gone = new Set<string>();
/** Each app being removed, by its id: what resolves once its removal has ended, either way (untilRemoved). */
const ends = new Map<string, { done: Promise<void>; end: () => void }>();
/** The first failure since Home last showed one. */
let failure: unknown;
let snapshot = { removing: new Set() as ReadonlySet<string>, failure };
const listeners = new Set<() => void>();

function kept(id: string): Kept | undefined {
  try {
    const raw = localStorage.getItem(KEPT + id);
    if (raw === null) return undefined;
    const request = JSON.parse(raw) as unknown;
    return request && typeof request === "object" && !Array.isArray(request) ? request : {};
  } catch {
    return undefined;
  }
}

function keep({ id, local, install }: Removal) {
  try {
    localStorage.setItem(KEPT + id, JSON.stringify({ local, install, at: Date.now() }));
  } catch {
    // Storage blocked or full: a reload mid-erase shows the app again, as it is.
  }
}

function forget(id: string) {
  try {
    localStorage.removeItem(KEPT + id);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** One tab at a time removes an app: the others wait for it to end, or for its tab to go. */
const alone = <T>(id: string, fn: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(`${KEPT}${id}`, fn) : fn());

function changed() {
  snapshot = { removing: new Set([...pending.keys(), ...gone]), failure };
  for (const l of listeners) l();
}

/** The apps being removed or removed (hidden from Home), and the failure to show; Home clears it with takeRemoveFailure. */
export function useRemovals(): { removing: ReadonlySet<string>; failure: unknown } {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => snapshot,
  );
}

export function takeRemoveFailure(): void {
  failure = undefined;
  changed();
}

/**
 * Removes the apps the person confirmed: hidden at once (useRemovals), then each erased and its records
 * deleted (removeAppTimed), a few at once. Each still goes by its own counted files (`local`); one whose removal fails
 * comes back, with the first failure kept until Home shows it. Resolves once all have tried.
 */
export async function removeApps(apps: Removal[]): Promise<void> {
  const fresh = apps.filter((a) => !pending.has(a.id));
  fresh.forEach(keep);
  await each(fresh.map((a) => a.id), (id) => removeAppTimed(fresh.find((a) => a.id === id)!, false));
}

/** Goes on with removals another page asked for, each once no tab is at it, unless one saw it to its end. */
async function follow(ids: string[]): Promise<void> {
  await each(ids.filter((id) => !pending.has(id)), async (id) => {
    const request = kept(id);
    const app = await getApp(id);
    if (!app) return;
    if (!request) return false;
    if (request.at !== undefined && !sameInstall(app, { install: request.install })) return false;
    // In doubt, nothing is erased: the person says again. An Alto page from before installs had an identity may have
    // installed it over this one, which its files opened or made since tell.
    const used = (await liveFilesOf(id)).some((f) => Math.max(f.createdAt, f.openedAt ?? 0) > (request.at ?? 0));
    if (used || request.at === undefined) throw Object.assign(new Error(`Removing ${app.name} was cut short, and it may have been used again since, so it was kept. Some of its data may be gone. Remove it again to finish.`), { unfinished: true });
    await removeAppTimed({ id, local: request.local, install: request.install }, true);
  });
}

/** `remove` for each app, alone in this browser, with it hidden meanwhile. False: it is still here, and not by a failure. */
async function each(ids: string[], remove: (id: string) => Promise<void | false>): Promise<void> {
  for (const id of ids) {
    pending.add(id);
    let end = () => {};
    ends.set(id, { done: new Promise<void>((resolve) => (end = resolve)), end });
  }
  changed();
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < ids.length; i = next++) {
      const id = ids[i]!;
      await alone(id, async () => {
        try {
          if ((await remove(id)) !== false) gone.add(id);
        } finally {
          forget(id);
        }
      }).catch(async (e: unknown) => {
        const { code, unfinished } = (e as { code?: unknown; unfinished?: unknown } | null) ?? {};
        // Installed again since: the request is of an install that is gone, so it is dropped.
        if (code === "replaced") return;
        failure ??= e;
        // It is back on Home, maybe not whole: App info goes on saying so after Home's word is gone, until it opens again.
        if (unfinished) await updateApp(id, { problem: (e as Error).message }, { notify: true }).catch(() => {});
      });
      pending.delete(id);
      ends.get(id)?.end();
      ends.delete(id);
      changed();
    }
  };
  await Promise.all(Array.from({ length: Math.min(REMOVE_AT_ONCE, ids.length) }, worker));
}

/**
 * The removal of the app with this id, while it is being removed, by any tab: it resolves once that has ended, either
 * way. An install by bundle id reuses the app's record, which the removal erases and then deletes, so every such install
 * waits for it (apps.ts appToInstallOver), and then adds the app afresh, or takes back the one whose removal failed.
 */
export function removalOf(appId: string): Promise<void> | undefined {
  if (!ends.has(appId) && kept(appId)) void follow([appId]);
  return ends.get(appId)?.done;
}

/** Resolves once no app here with this bundle id (its DID) is being removed: at once when none is. */
export async function untilRemoved(bundleId: string): Promise<void> {
  const app = await appWithBundleId(bundleId);
  if (app) await removalOf(app.id);
}

/** At start: every removal kept in this browser goes on, and each asked for in another tab from now on is followed. */
export function resumeRemovals(): void {
  window.addEventListener("storage", (e) => {
    if (e.storageArea === localStorage && e.key?.startsWith(KEPT) && e.newValue !== null) void follow([e.key.slice(KEPT.length)]);
  });
  try {
    void follow(Object.keys(localStorage).flatMap((k) => (k.startsWith(KEPT) ? [k.slice(KEPT.length)] : [])));
  } catch {
    // Storage blocked: none are kept.
  }
}

/** removeAppWithFiles with the sandbox's erase, timed. `resumed`: it goes on with one cut short. */
async function removeAppTimed({ id, local, install }: Removal, resumed: boolean): Promise<void> {
  const started = performance.now();
  // Each step from its start to the next one's: "check" reads what goes, "records" deletes the app's and its files' rows.
  const marks: [EraseMark | "check" | "records", number][] = [["check", started]];
  const mark = (step: (typeof marks)[number][0]) => marks.push([step, performance.now()]);
  let failed = false;
  try {
    await removeAppWithFiles(id, async (app) => {
      await eraseAppData(app, mark);
      mark("records");
    }, { install }, local, resumed);
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === "replaced") throw e;
    failed = true;
    fileRemoveFailed(e, Math.round((performance.now() - started) / 1000));
    throw e;
  } finally {
    const ended = performance.now();
    marks.forEach(([step, at], i) => fileShellTiming(`remove app: ${step}`, (marks[i + 1]?.[1] ?? ended) - at));
    fileShellTiming(failed ? "remove app (failed)" : "remove app", ended - started);
  }
}
