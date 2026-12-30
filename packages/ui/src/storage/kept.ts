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
 * nothing from it. `timer`: it is written once that runs. `over`: storage didn't take it, and had this then (null: nothing).
 */
const here = new Map<string, { value: unknown; timer?: ReturnType<typeof setTimeout>; over?: string | null }>();
const waits = (own: { timer?: unknown; over?: string | null }) => own.timer !== undefined || own.over !== undefined;

function stored(key: string) {
  try {
    return localStorage.getItem(KEPT + key);
  } catch {
    return null;
  }
}
/** Another window wrote since storage didn't take this page's: that is newer, and stays. This page's stays in this page. */
function overtaken(key: string, over: string | null | undefined) {
  const now = over === undefined ? null : stored(key);
  return now !== null && now !== over;
}

function write(key: string, value: unknown, over?: string | null) {
  if (overtaken(key, over)) return void here.set(key, { value, over });
  try {
    localStorage.setItem(KEPT + key, JSON.stringify({ value, at: Date.now() }));
    here.set(key, { value });
  } catch {
    here.set(key, { value, over: over === undefined ? stored(key) : over });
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
  const { timer, over } = here.get(key) ?? {};
  clearTimeout(timer);
  here.delete(key);
  if (value === undefined) {
    if (overtaken(key, over)) return;
    try {
      localStorage.removeItem(KEPT + key);
    } catch {
      /* nothing kept */
    }
    return;
  }
  if (now) return write(key, value, over);
  here.set(key, { value, over, timer: setTimeout(() => write(key, value, over), WAIT_MS) });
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
  for (const [key, own] of here) {
    if (!waits(own)) continue;
    clearTimeout(own.timer);
    write(key, own.value, own.over);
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
