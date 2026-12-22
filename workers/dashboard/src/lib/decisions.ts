// Every decision a person makes about an app's permissions (a yes, a no, "Ask again", an AI limit) goes through here,
// so the last click wins: in one tab, across tabs, and however slow or out of reach the account is.
//
// decide() writes the decision down in the click itself, before anything is awaited, with its time, one localStorage
// key each (so two tabs never overwrite each other's). Then the tabs, one at a time (a Web Lock), take the decisions
// oldest first and keep each where it lives (permissions.ts keep: the grant outbox, or this device). So nothing is
// kept out of order, and a page closed meanwhile leaves what it wrote for the next one. A no holds from the click
// (waiting), and one that couldn't be kept stays written down and is tried again; a yes or a limit that couldn't be is
// dropped, and the promise rejects so the person is told where they clicked.
import type { SpendLimit } from "./ai-spend";
import { accountNow } from "./cloud";
import type { Capability } from "./permissions";

export type Decision = {
  id: string;
  /** The click's time on this device's clock, for good. */
  at: number;
  /** Its place among this device's: above any it wrote before, even where its clock was set back. */
  seq: number;
  did: string;
  cap: Capability;
  /** Who was signed in, when that was known. */
  account?: string;
} & ({ kind: "yes"; scopes?: string[]; limit?: SpendLimit } | { kind: "no" | "ask-again" } | { kind: "limit"; limit: SpendLimit });
type NewDecision = Decision extends infer D ? (D extends Decision ? Omit<D, "id" | "at" | "seq" | "account"> : never) : never;

/** Taking something away: it holds from the click, and wins a tie. */
export const takesAway = (d: Pick<Decision, "kind">): boolean => d.kind === "no" || d.kind === "ask-again";

const KEY = "alto:decision:";
const LAST = "alto:decision-last";
const FAILED = "alto:decision-failed:";

/** localStorage, the one store written at once; where it can't be (full, or refused), this page's memory. */
const memory = new Map<string, string>();
function put(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}
function drop(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {}
}
function entries(prefix: string): [string, string][] {
  const all = new Map<string, string>();
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) all.set(key, localStorage.getItem(key) ?? "");
  } catch {}
  for (const [key, value] of memory) if (key.startsWith(prefix)) all.set(key, value);
  return [...all];
}
const get = (key: string) => entries(key).find(([k]) => k === key)?.[1];

/** The decisions not kept yet, oldest first. */
export function waiting(): Decision[] {
  return entries(KEY)
    .flatMap(([, value]) => {
      try {
        const d = JSON.parse(value) as Decision;
        return [{ ...d, seq: d.seq ?? d.at }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.seq - b.seq || Number(takesAway(a)) - Number(takesAway(b)));
}

type Heard = (d: Decision) => void;
const written = new Set<Heard>();
const done = new Set<Heard>();
/** A decision was written down, here or in another tab. */
export const onDecided = (fn: Heard): void => void written.add(fn);
/** One was crossed out, kept or not, whichever tab did it: the page's own part of it (what it shows, what it may ask). */
export const onDone = (fn: Heard): void => void done.add(fn);
const crossOut = (d: Decision) => {
  drop(KEY + d.id);
  done.forEach((fn) => fn(d));
};
if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (!e.key?.startsWith(KEY)) return;
    if (e.newValue) written.forEach((fn) => fn(JSON.parse(e.newValue!) as Decision));
    else if (e.oldValue) done.forEach((fn) => fn(JSON.parse(e.oldValue!) as Decision));
  });

let keep: ((d: Decision) => Promise<void>) | undefined;
/** Where decisions are kept (permissions.ts). */
export function setKeeper(fn: (d: Decision) => Promise<void>): void {
  keep = fn;
}

/** The decisions this page made and waits for: it tells the person itself when one fails. */
const mine = new Set<string>();

/** Writes `decision` down now; resolves once it is kept, and rejects, for the person to read, when it can't be. */
export async function decide(decision: NewDecision): Promise<void> {
  const account = accountNow();
  const at = Date.now();
  const seq = Math.max(at, Number(get(LAST) ?? 0) + 1, (waiting().at(-1)?.seq ?? 0) + 1);
  const d = { ...decision, id: crypto.randomUUID(), at, seq, ...(account.status === "signed-in" && { account: account.user.id }) } as Decision;
  put(KEY + d.id, JSON.stringify(d));
  put(LAST, String(seq));
  mine.add(d.id);
  written.forEach((fn) => fn(d));
  try {
    await keepDecisions();
    const failed = get(FAILED + d.id);
    if (failed === undefined) return;
    drop(FAILED + d.id);
    throw new Error((JSON.parse(failed) as Failure).message);
  } finally {
    mine.delete(d.id);
  }
}

/** One that couldn't be kept, noted for the page that made it. */
interface Failure {
  d: Decision;
  message: string;
  /** When it failed. */
  at: number;
}
/** How long the page that made one has to tell the person, before another does. */
const TELL_MS = 15_000;
let tell: ((failures: Failure[]) => void) | undefined;
/** From here on, `fn` hears of each decision that failed with no page waiting for it (closed, or gone): once. */
export function onUnsaved(fn: (failures: Failure[]) => void): void {
  tell = fn;
  void sweep();
}
async function sweep(): Promise<void> {
  const take = () => {
    if (!tell) return;
    const left: Failure[] = [];
    let soon = false;
    for (const [key, value] of entries(FAILED)) {
      let f: Failure | undefined;
      try {
        f = JSON.parse(value) as Failure;
      } catch {}
      if (f && mine.has(f.d.id)) continue;
      if (f && Date.now() - f.at < TELL_MS) {
        soon = true;
        continue;
      }
      drop(key);
      if (f?.d) left.push(f);
    }
    if (left.length) tell(left);
    if (soon) setTimeout(() => void sweep(), TELL_MS);
  };
  if (navigator.locks) await navigator.locks.request("alto-decisions-unsaved", take);
  else take();
}

// Refusals written down for the few minutes before every decision was (Dec 22, 2026). Remove after Jan 22, 2027.
try {
  for (const [key, old] of entries("alto:refusals")) {
    for (const { answer, ...r } of Object.values(JSON.parse(old) as Record<string, { did: string; cap: Capability; answer: string; at: number; account?: string }>)) {
      const id = `${r.did} ${r.cap}`;
      put(KEY + id, JSON.stringify({ ...r, id, kind: answer === "denied" ? "no" : "ask-again" }));
    }
    drop(key);
  }
} catch {
  // Not ours to read: left.
}

let queue: Promise<void> = Promise.resolve();
/** Keeps what is written down, oldest first; at start, what a page that closed or failed left. */
export function keepDecisions(): Promise<void> {
  if (navigator.locks) return navigator.locks.request("alto-decisions", keepAll);
  return (queue = queue.then(keepAll));
}

async function keepAll(): Promise<void> {
  const tried = new Set<string>();
  for (;;) {
    const d = waiting().find((d) => !tried.has(d.id));
    if (!d) return;
    tried.add(d.id);
    try {
      if (!keep) throw new Error("Nothing keeps decisions yet.");
      await keep(d);
    } catch (e) {
      put(FAILED + d.id, JSON.stringify({ d, message: e instanceof Error ? e.message : String(e), at: Date.now() } satisfies Failure));
      if (!mine.has(d.id)) setTimeout(() => void sweep(), TELL_MS);
      // A no stays, to be tried again; the rest never happened.
      if (!takesAway(d)) crossOut(d);
      continue;
    }
    // An older answer still here failed to be kept: this one stands in its place.
    if (d.kind !== "limit") for (const old of waiting()) if (old.did === d.did && old.cap === d.cap && old.kind !== "limit" && old.seq < d.seq) crossOut(old);
    crossOut(d);
  }
}
