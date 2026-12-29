import { type Entry } from "../shared/git";
import { changes } from "./changes";
import { repo } from "./repository";
import { type Status } from "./state";

export let head: string | undefined;

// --- The committed tree, by folder, for the head being shown

export const treeAt = (commit: string | undefined, dir: string): Promise<Map<string, Entry>> =>
  commit ? repo.list(commit, dir).then((es) => new Map(es.map((e) => [e.name, e]))) : Promise.resolve(new Map());

let folders = new Map<string, Promise<Map<string, Entry>>>();
export function committed(dir: string): Promise<Map<string, Entry>> {
  let got = folders.get(dir);
  if (!got) {
    got = treeAt(head, dir);
    const mine = got;
    folders.set(dir, got);
    // One that couldn't be read is asked for again the next time.
    got.catch(() => folders.get(dir) === mine && folders.delete(dir));
  }
  return got;
}
export const parentDir = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
export const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** What the head shown has at `p`: its id, or null. */
export const oidAt = async (p: string) => (await committed(parentDir(p))).get(baseName(p))?.oid ?? null;

export async function isCommitted(p: string) {
  return (await committed(parentDir(p))).get(baseName(p))?.type === "blob";
}

export async function statusOf(p: string): Promise<Status | undefined> {
  if (!changes.has(p)) return undefined;
  if (changes.get(p) === null) return "deleted";
  return (await isCommitted(p)) ? "modified" : "added";
}

/** Shows `next` (a branch's head commit, or none before its first). */
export function moveTo(next: string | undefined) {
  head = next;
  folders = new Map();
}
