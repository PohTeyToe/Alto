// The changes that aren't committed yet, as this device keeps them (store.ts drafts): each person's own, for a repository on
// the server. Whoever uses the browser after them never sees them, and signing out deletes none: there may be hours of work
// in them, and no other copy. Whose they are is what alto-ui/own-kept says (who): the host and the person there.
//
//   "<repository>"             a repository on this device, whose changes are the device's too; or one from before Dec 28,
//                              2026, when nobody noted whose they are
//   "<repository>\n<who>"      a person's
//   "<repository>\nnobody"     somebody's who wasn't signed in
//   "<repository>\n?<page>"    a page's that didn't know yet who it is; its own again once it knows
//   any of them\r<page>        what a page still had to add to it as it went: the next to read it adds it
//
// Those that no person's name is on are never shown: the person is asked whether they are theirs, once, and hears nothing of
// what is in them.
import { inDrafts, PARTING, putParting, type Draft } from "./store";

/** Each changed path with what it is now (null: deleted). */
export type Staged = Map<string, Uint8Array | null>;
export interface Kept {
  changes: Staged;
  bases: Map<string, string | null>;
  message: string;
}
export const nothing = (): Kept => ({ changes: new Map(), bases: new Map(), message: "" });
const keptOf = (d: Draft | undefined): Kept => ({ changes: new Map(d?.changes), bases: new Map(d?.bases), message: d?.message ?? "" });
const holds = (d: Kept) => d.changes.size > 0 || !!d.message;
const put = (all: Map<string, Draft>, id: string, { changes, bases, message }: Kept) =>
  holds({ changes, bases, message }) ? all.set(id, { ...all.get(id), id, changes: [...changes], bases: [...bases].filter(([p]) => changes.has(p)), message }) : all.delete(id);
/** The same bytes, or both deleted. What comes from the device is a new copy each time, so never told by which object it is. */
export const same = (a: Uint8Array | null | undefined, b: Uint8Array | null | undefined) => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

/** What a page changed since it last read `was`: only that is written, so two windows' changes come together. */
export function since(was: Kept, now: Kept) {
  return {
    put: [...now.changes].filter(([p, data]) => !was.changes.has(p) || !same(was.changes.get(p), data) || was.bases.get(p) !== now.bases.get(p)).map(([p, data]) => [p, data, now.bases.get(p)] as const),
    /** With what was there: another window's later change to one stays. */
    drop: [...was.changes].filter(([p]) => !now.changes.has(p)),
    message: now.message !== was.message ? now.message : undefined,
  };
}
/** `committed`: what each path is on the head since a commit of this page's. Whatever is changed there again was changed on that. */
type Since = ReturnType<typeof since> & { committed?: ReadonlyMap<string, string | null> };
export const isNothing = (s: Since) => !s.put.length && !s.drop.length && s.message === undefined && !s.committed?.size;

/** The draft at `at`, with what pages that closed still had to add to it laid over it: the later words. */
function whole(all: Map<string, Draft>, at: string): Kept {
  const now = keptOf(all.get(at));
  for (const [id, d] of all) {
    if (!id.startsWith(at + PARTING)) continue;
    for (const [p, data] of d.changes) now.changes.set(p, data);
    for (const [p, base] of d.bases ?? []) now.bases.set(p, base);
    if (d.message) now.message = d.message;
    all.delete(id);
  }
  return now;
}

/** Writes `change` over what is at `at`, and reads what is there then. */
export const write = (repo: string, at: string, change: Since): Promise<Kept> =>
  inDrafts(repo, (all) => {
    const had = all.size;
    const now = whole(all, at);
    if (isNothing(change) && all.size === had) return now;
    for (const [p, data] of change.drop) if (same(now.changes.get(p), data)) now.changes.delete(p);
    for (const [p, data, base] of change.put) {
      now.changes.set(p, data);
      if (base === undefined) now.bases.delete(p);
      else now.bases.set(p, base);
    }
    for (const [p, base] of change.committed ?? []) if (now.changes.has(p)) now.bases.set(p, base);
    if (change.message !== undefined) now.message = change.message;
    put(all, at, now);
    return now;
  });

/** Keeps what of `change` adds something, as page `page` goes. */
export function part(at: string, page: string, change: Since) {
  if (!change.put.length && !change.message) return;
  putParting({ id: at + PARTING + page, changes: change.put.map(([p, data]) => [p, data]), bases: change.put.flatMap(([p, , base]) => (base === undefined ? [] : [[p, base] as [string, string | null]])), message: change.message ?? "" });
}

/** `along` is kept under another name by now: it leaves `at`, and whatever else is there stays. */
export const movedOut = (repo: string, at: string, along: Kept): Promise<void> =>
  inDrafts(repo, (all) => {
    const left = keptOf(all.get(at));
    for (const [p, data] of along.changes) if (left.changes.has(p) && same(left.changes.get(p), data)) left.changes.delete(p);
    if (left.message === along.message) left.message = "";
    put(all, at, left);
  });

/** Under which a page keeps them that doesn't know yet who it is. It holds a lock of that name while it is open. */
export const DOUBT = "?";
export const pageLock = (page: string) => `codestorage:page:${page}`;
/** Those of the repository that no person's name is on, but the ones of pages that are open: they may know soon. */
async function free(repo: string): Promise<(id: string) => boolean> {
  const open = new Set(((await navigator.locks?.query())?.held ?? []).map((l) => l.name));
  return (part) => {
    const [id] = part.split(PARTING) as [string];
    return id === repo || id === `${repo}\nnobody` || (id.startsWith(`${repo}\n${DOUBT}`) && !open.has(pageLock(id.slice(repo.length + 2))));
  };
}
/** Whether there are some to ask `who` about. */
export async function unclaimed(repo: string, who: string): Promise<boolean> {
  const isFree = await free(repo);
  return inDrafts(repo, (all) => [...all.values()].some((d) => isFree(d.id) && holds(keptOf(d)) && !d.not?.includes(who)));
}
/** `who` said that those aren't theirs, or takes that back. */
export async function notTheirs(repo: string, who: string, not: boolean): Promise<void> {
  const isFree = await free(repo);
  await inDrafts(repo, (all) => {
    for (const [id, d] of all) if (isFree(id)) all.set(id, { ...d, not: [...(d.not ?? []).filter((w) => w !== who), ...(not ? [who] : [])] });
  });
}
/**
 * They are `who`'s from now on (`only`: this one alone), beside what they have by now. A file changed in both keeps theirs
 * under its name, and the other beside it.
 */
export async function claim(repo: string, who: string, only?: string): Promise<void> {
  const isFree = await free(repo);
  await inDrafts(repo, (all) => {
    const to = `${repo}\n${who}`;
    const now = whole(all, to);
    // Each with its parting notes: those are its own later words, not another draft.
    const theirs = new Set([...all.values()].filter((d) => (only === undefined ? isFree(d.id) && !d.not?.includes(who) : d.id.split(PARTING)[0] === only)).map((d) => d.id.split(PARTING)[0]!));
    for (const id of theirs) {
      const more = whole(all, id);
      for (const [p, data] of more.changes) {
        if (now.changes.has(p) && same(now.changes.get(p), data)) continue;
        // One deleted there and changed here is changed.
        if (now.changes.has(p) && data === null) continue;
        const at = now.changes.has(p) ? beside(p, now.changes) : p;
        now.changes.set(at, data);
        if (at !== p) now.bases.set(at, null);
        else if (more.bases.has(p)) now.bases.set(p, more.bases.get(p)!);
      }
      if (more.message && !now.message.includes(more.message)) now.message = [now.message, more.message].filter(Boolean).join("\n");
      all.delete(id);
    }
    put(all, to, now);
  });
}
/** "notes (earlier).md", or the next of that name that is free. */
function beside(p: string, taken: Staged): string {
  const [, start, end] = /^(.*?[^/])(\.[^./]*)?$/s.exec(p)!;
  for (let n = 1; ; n++) {
    const to = `${start} (earlier${n > 1 ? ` ${n}` : ""})${end ?? ""}`;
    if (!taken.has(to)) return to;
  }
}
/** What git calls a file with these bytes: a commit's blob, known here without asking. */
export async function blobId(data: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${data.byteLength}\0`);
  const all = new Uint8Array(head.length + data.byteLength);
  all.set(head);
  all.set(data, head.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
