// How an app is set on this device: its panels, columns, a picked model. Whoever uses this browser next has it the same.
// What a person wrote, asked or looked for is theirs alone, and goes in alto-ui/own-kept, never here.
//
// It is in the app's own storage (its origin's localStorage), so it comes back when Alto puts a background tab to sleep and
// later wakes it, or the page reloads. Each is kept a moment after the last change (and at once as the page goes away),
// until the app drops it. One left behind (its page never opened again) goes after KEEP_DAYS.
import { onPageAway } from "./on-page-away";
import { KEPT } from "./kept-names";

const WAIT_MS = 300;
const KEEP_DAYS = 30;

/**
 * What this page kept or read, by key, for as long as it lives: storage that is blocked, full or cleared from outside takes
 * nothing from it. `timer`: it is written once that runs. `refused`: storage didn't take it. It isn't tried again by itself,
 * as another window may have written since: the next change here is. So what was refused is lost with a page that closes
 * without one, even where there is room again by then. `changes`: what `change` made of it here that storage doesn't have
 * yet. They are made again of what is there as it is written, so nothing another window wrote meanwhile goes.
 */
const here = new Map<string, { value: unknown; timer?: ReturnType<typeof setTimeout>; refused?: true; changes?: Change[] }>();
type Change = (was: unknown) => unknown;
const waits = (own: { timer?: unknown; refused?: true }) => own.timer !== undefined || !!own.refused;

function applyChanges(key: string, changes: Change[]) {
  return changes.reduce<unknown>((value, apply) => apply(value), kept(key));
}

function write(key: string, value: unknown, changes?: Change[]): void {
  if (changes) {
    here.delete(key);
    value = applyChanges(key, changes);
    if (value === undefined) return keep(key, undefined);
  }
  try {
    localStorage.setItem(KEPT + key, JSON.stringify({ value, at: Date.now() }));
    here.set(key, { value });
  } catch {
    here.set(key, { value, refused: true, changes });
  }
}

/** What is kept under `key`, or undefined. */
export function kept<T>(key: string): T | undefined {
  const own = here.get(key);
  if (own && waits(own)) return own.value as T;
  try {
    // Another window may have written since.
    const raw = localStorage.getItem(KEPT + key);
    if (!raw) return own?.value as T | undefined;
    const { value } = JSON.parse(raw) as { value: T };
    here.set(key, { value });
    return value;
  } catch {
    return own?.value as T | undefined;
  }
}

/** Keeps `value` under `key`, a moment after the last call, or `now`, for what another tab must find; undefined drops it, at once. */
export function keep(key: string, value: unknown, now?: "now") {
  clearTimeout(here.get(key)?.timer);
  here.delete(key);
  if (value === undefined) {
    try {
      localStorage.removeItem(KEPT + key);
    } catch {
      /* nothing kept */
    }
    return;
  }
  if (now) return write(key, value);
  here.set(key, { value, timer: setTimeout(() => write(key, value), WAIT_MS) });
}

/**
 * Keeps what `to` makes of what is kept under `key`, where several windows each add their own to one list: `to` gets what
 * is stored by then, another window's too, and may run again. undefined drops it.
 */
export function change<T>(key: string, to: (was: T | undefined) => T | undefined) {
  const own = here.get(key);
  const waiting = own && waits(own);
  const changes = [...(waiting ? (own.changes ?? [() => own.value]) : []), to as Change];
  clearTimeout(own?.timer);
  if (waiting) here.delete(key);
  const value = applyChanges(key, changes);
  if (value === undefined) return keep(key, undefined);
  here.set(key, { value, changes, timer: setTimeout(() => write(key, value, changes), WAIT_MS) });
}

/** The keys that start with `prefix` and have something kept under them, without it. */
export function keysOf(prefix: string): string[] {
  const all = [...here].flatMap(([key, { value }]) => (value === undefined ? [] : [key]));
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEPT)) all.push(key.slice(KEPT.length));
  } catch {
    /* storage blocked */
  }
  return [...new Set(all)].flatMap((key) => (key.startsWith(prefix) ? [key.slice(prefix.length)] : []));
}

/** Drops all that is kept under a key that `is` says, at once. */
export function forget(is: (key: string) => boolean) {
  for (const key of [...here.keys()]) if (is(key)) keep(key, undefined);
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEPT) && is(key.slice(KEPT.length))) localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

function flush() {
  for (const [key, { value, timer, changes }] of here) {
    if (timer === undefined) continue;
    clearTimeout(timer);
    write(key, value, changes);
  }
}

if (typeof window !== "undefined") {
  onPageAway(flush);
  // Another window dropped it: it is gone here too. All of storage cleared (no key) isn't that.
  addEventListener("storage", (e) => {
    const { key, newValue } = e as StorageEvent;
    if (!key?.startsWith(KEPT) || newValue !== null) return;
    const own = here.get(key.slice(KEPT.length));
    if (own && !waits(own)) here.delete(key.slice(KEPT.length));
  });
  // Back from the browser's back cache, it wasn't told what others dropped.
  addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted) for (const [key, own] of here) if (!waits(own)) here.delete(key);
  });
  try {
    const old = Date.now() - KEEP_DAYS * 86_400_000;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(KEPT)) continue;
      const at = (JSON.parse(localStorage.getItem(key) ?? "null") as { at?: number } | null)?.at ?? 0;
      if (at < old) localStorage.removeItem(key);
    }
  } catch {
    /* storage blocked */
  }
}
