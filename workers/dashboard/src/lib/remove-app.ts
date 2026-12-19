// Removing an installed app as the person asked, from Home's Remove or an app that can no longer open: one path for
// both. Each remove's time goes to the shell's perf reports, whole ("remove app") and step by step ("remove app: load"),
// in fixed words and times only; a failed one is filed as remove-failed. A slow one (5 s or more) is filed as
// remove-slow only where the person waits for it (an app that can no longer open): Home's Remove hides the app at the
// tap and erases behind it, so a slow erase there is the perf reports' to show, not an error anyone saw.
//
// Home's Remove answers at the tap and erases after (removeApps), so that work outlives the page that asked: which
// apps are being removed, and a failure not shown yet, live here, below any page, and Home reads them as it mounts
// (useRemovals). They are kept for the tab (sessionStorage) too: a reload mid-erase still hides the app, and goes on
// erasing it (resumeRemovals).
import { useSyncExternalStore } from "react";
import { appWithBundleId } from "./apps";
import { fileRemoveFailed, fileShellError, fileShellTiming } from "./error-filing";
import { removeAppWithFiles } from "./live-files";
import { eraseAppData, type EraseMark } from "./sandbox";

/** How many apps a Remove erases at once: each waits mostly on its own sandbox page, so ten take about as long as three. */
const REMOVE_AT_ONCE = 4;
const KEPT = "alto:removing";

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
    const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? "[]") as unknown;
    return Array.isArray(kept) ? (kept as [string, string[] | undefined][]) : [];
  } catch {
    return [];
  }
}

function changed() {
  try {
    if (pending.size) sessionStorage.setItem(KEPT, JSON.stringify([...pending]));
    else sessionStorage.removeItem(KEPT);
  } catch {
    // Storage blocked: a reload mid-erase shows the app again, as it is.
  }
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
 * Removes the apps the person confirmed from Home: hidden at once (useRemovals), then each erased and its records
 * deleted (removeAppTimed), a few at once. Each still goes by its own counted files (`local`); one whose removal fails
 * comes back, with the first failure kept until Home shows it. Resolves once all have tried.
 */
export async function removeApps(apps: { id: string; local: string[] | undefined }[]): Promise<void> {
  const fresh = apps.filter((a) => !pending.has(a.id));
  for (const a of fresh) {
    pending.set(a.id, a.local);
    let end = () => {};
    ends.set(a.id, { done: new Promise<void>((resolve) => (end = resolve)), end });
  }
  changed();
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < fresh.length; i = next++) {
      const { id, local } = fresh[i]!;
      await removeAppTimed(id, local, "an app from Home").then(
        () => gone.add(id),
        (e: unknown) => (failure ??= e),
      );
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
  void removeApps(cut);
}

/**
 * removeAppWithFiles with the sandbox's erase, timed. `local`: the files on this device its confirm counted
 * (removeAppConfirm). `what` says which remove in the slow and failed reports.
 */
export async function removeAppTimed(appId: string, local: string[] | undefined, what: "an app from Home" | "an app that can no longer open"): Promise<void> {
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
    fileRemoveFailed(what, e, Math.round((performance.now() - started) / 1000));
    throw e;
  } finally {
    const ended = performance.now();
    marks.forEach(([step, at], i) => fileShellTiming(`remove app: ${step}`, (marks[i + 1]?.[1] ?? ended) - at));
    fileShellTiming(failed ? "remove app (failed)" : "remove app", ended - started);
    const seconds = Math.round((ended - started) / 1000);
    if (!failed && seconds >= 5 && what !== "an app from Home") fileShellError("remove-slow", `Removing ${what} took ${seconds} s`);
  }
}
