// Removing an installed app as the person asked, from Home's Remove or an app that can no longer open: one path for
// both. Each remove's time goes to the shell's perf reports, whole ("remove app") and step by step ("remove app: load"),
// in fixed words and times only; a failed one is filed as remove-failed.
//
// Remove answers at the tap and erases after (removeApps), so that work outlives the page that asked: which
// apps are being removed, and a failure not shown yet, live here, below any page, and Home reads them as it mounts
// (useRemovals). They are kept for the tab too: a reload mid-erase still hides the app, and goes on erasing it
// (resumeRemovals).
import { useSyncExternalStore } from "react";
import { appWithBundleId } from "./apps";
import { fileRemoveFailed, fileShellTiming } from "./error-filing";
import { removeAppWithFiles } from "./live-files";
import { eraseAppData, type EraseMark } from "./sandbox";

/** How many apps a Remove erases at once: each waits mostly on its own sandbox page, so ten take about as long as three. */
const REMOVE_AT_ONCE = 4;
/** The storage key prefix of a removal under way, by the app's id: the files its confirm counted. */
const KEPT = "alto:removing:";

/** Apps being removed, each with the files on this device its confirm counted. */
let pending = new Map<string, string[] | undefined>(readKept());
/** Removed in this page: still hidden, so a Home that hasn't reread its apps yet doesn't show them again (ids are never reused). */
const gone = new Set<string>();
/** Each app being removed, by its id: what resolves once its removal has ended, either way (untilRemoved). */
const ends = new Map<string, { done: Promise<void>; end: () => void }>();
/** The first failure since Home last showed one. */
let failure: unknown;
let snapshot = { removing: new Set(pending.keys()) as ReadonlySet<string>, failure };
const listeners = new Set<() => void>();

function readKept(): [string, string[] | undefined][] {
  try {
    return Object.keys(localStorage)
      // Only in the tab that asked: in any other, the app may have been installed again since, over the same record.
      .filter((k) => k.startsWith(KEPT) && sessionStorage.getItem(k) !== null)
      .map((k) => {
        const local = JSON.parse(localStorage.getItem(k)!) as unknown;
        return [k.slice(KEPT.length), Array.isArray(local) ? (local as string[]) : undefined];
      });
  } catch {
    return [];
  }
}

function keep(id: string, local: string[] | undefined) {
  try {
    localStorage.setItem(KEPT + id, JSON.stringify(local ?? null));
    sessionStorage.setItem(KEPT + id, "");
  } catch {
    // Storage blocked or full: a reload mid-erase shows the app again, as it is.
  }
}

function forget(id: string) {
  try {
    localStorage.removeItem(KEPT + id);
    sessionStorage.removeItem(KEPT + id);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** Another tab saw this removal to its end while this one waited for it, one way or the other. */
function ended(id: string): boolean {
  try {
    return localStorage.getItem(KEPT + id) === null;
  } catch {
    return false;
  }
}

/** One tab at a time removes an app: a reload, or a second tab, that goes on with a removal waits for the one at it. */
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
 * comes back, with the first failure kept until Home shows it. Resolves once all have tried. `resumed`: ones begun
 * before this page (resumeRemovals), which another tab may be at.
 */
export async function removeApps(apps: { id: string; local: string[] | undefined }[], resumed = false): Promise<void> {
  const fresh = apps.filter((a) => !pending.has(a.id));
  for (const a of fresh) {
    pending.set(a.id, a.local);
    if (!resumed) keep(a.id, a.local);
    let end = () => {};
    ends.set(a.id, { done: new Promise<void>((resolve) => (end = resolve)), end });
  }
  changed();
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < fresh.length; i = next++) {
      const { id, local } = fresh[i]!;
      await alone(id, async () => {
        if (resumed && ended(id)) return;
        await removeAppTimed(id, local).finally(() => forget(id));
        gone.add(id);
      }).catch((e: unknown) => (failure ??= e));
      pending.delete(id);
      ends.get(id)?.end();
      ends.delete(id);
      changed();
    }
  };
  await Promise.all(Array.from({ length: Math.min(REMOVE_AT_ONCE, fresh.length) }, worker));
}

/**
 * The removal of the app with this id, while it is being removed: it resolves once that has ended, either way. An install
 * by bundle id reuses the app's record, which the removal erases and then deletes, so every such install waits for
 * it (apps.ts appToInstallOver), and then adds the app afresh, or takes back the one whose removal failed.
 */
export function removalOf(appId: string): Promise<void> | undefined {
  return ends.get(appId)?.done;
}

/** Resolves once no app here with this bundle id (its DID) is being removed: at once when none is. */
export async function untilRemoved(bundleId: string): Promise<void> {
  const app = await appWithBundleId(bundleId);
  if (app) await removalOf(app.id);
}

/** At start: removals a reload cut short go on, by the files their confirm counted. */
export function resumeRemovals(): void {
  const cut = [...pending].map(([id, local]) => ({ id, local }));
  if (!cut.length) return;
  pending = new Map();
  void removeApps(cut, true);
}

/**
 * removeAppWithFiles with the sandbox's erase, timed. `local`: the files on this device its confirm counted
 * (removeAppConfirm).
 */
async function removeAppTimed(appId: string, local: string[] | undefined): Promise<void> {
  const started = performance.now();
  // Each step from its start to the next one's: "check" reads what goes, "records" deletes the app's and its files' rows.
  const marks: [EraseMark | "check" | "records", number][] = [["check", started]];
  const mark = (step: (typeof marks)[number][0]) => marks.push([step, performance.now()]);
  let failed = false;
  try {
    await removeAppWithFiles(appId, async (app) => {
      await eraseAppData(app, mark);
      mark("records");
    }, local);
  } catch (e) {
    failed = true;
    fileRemoveFailed(e, Math.round((performance.now() - started) / 1000));
    throw e;
  } finally {
    const ended = performance.now();
    marks.forEach(([step, at], i) => fileShellTiming(`remove app: ${step}`, (marks[i + 1]?.[1] ?? ended) - at));
    fileShellTiming(failed ? "remove app (failed)" : "remove app", ended - started);
  }
}
