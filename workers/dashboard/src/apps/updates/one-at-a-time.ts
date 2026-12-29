import { updateApp } from "../records/store";
import { type InstalledApp } from "../records/model";
import { message, type CheckResult } from "./feed";
import { NetworkHeld } from "./checks";

export const running = new Map<string, Promise<CheckResult>>();

/** One update operation per app at a time; a second call joins the first. */
export function once(id: string, fn: () => Promise<CheckResult>): Promise<CheckResult> {
  const current = running.get(id);
  if (current) return current;
  const next = fn().finally(() => running.delete(id));
  running.set(id, next);
  return next;
}

/**
 * One update operation that must run itself: joining a feed check that is running would answer with that check's
 * result (App info's Update button would do nothing), so it waits for it, then runs.
 */
export async function after(id: string, fn: () => Promise<CheckResult>): Promise<CheckResult> {
  await idle(id);
  return once(id, fn);
}

/** Resolves once no update operation runs for the app. */
export async function idle(id: string) {
  for (let r = running.get(id); r; r = running.get(id)) await r.catch(() => undefined);
}

/** `check`: a feed check's start and its test that its answer is still the latest (checkForUpdate). */
export async function recordFailure(id: string, error: unknown, check?: { started: number; current: (app: InstalledApp) => boolean }): Promise<CheckResult> {
  if (error instanceof NetworkHeld) {
    const { held } = error;
    await updateApp(id, { updates: { held, lastError: undefined, lastCheck: check?.started ?? Date.now() } }, { notify: true, when: check?.current }).catch(() => {});
    return { status: "held", version: held.version, build: held.build, hosts: held.hosts };
  }
  const text = message(error);
  // A feed check stamps its start, as its success does, so a check that started after it still counts.
  await updateApp(id, { updates: { lastError: text, lastCheck: check?.started ?? Date.now() } }, { notify: true, when: check?.current }).catch(() => {});
  return { status: "failed", error: text };
}
