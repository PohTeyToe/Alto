// A person's uncommitted changes in a repository on the server, there and on this device, brought together. The device's record
// (staged.ts) is what the page reads and writes, with or without a network. Here it goes to the server, and what another
// device did there comes back. The server decides where both changed one thing: it keeps both, the other beside it.
//
// Nothing of the device's that the server hasn't is dropped here. What it had goes only once the server says it is gone.
import { CloudError } from "@alto-os/sdk";
import type { ServerRepo } from "./server";
import { blobId, read, settle, type Kept } from "./staged";
import type { Sent } from "./store";
import { same } from "./versions";

/**
 * One run, for the record `at` of the person `as` (their id in the app's token). `writes`: whether they may change the
 * repository; one who may only read keeps, takes and drops what they had.
 */
export async function together(server: ServerRepo, repo: string, at: string, as: string, writes: boolean): Promise<void> {
  try {
    await run(server, repo, at, as, writes);
  } catch (e) {
    if (!(e instanceof CloudError && e.code === "taken-back")) throw e;
    // The repository was restored to before. Nothing it lacks now was dropped by the person: this device's copy stays, and all of
    // it goes again. It counts as there only once the server answered that it has it.
    await settle(repo, at, (now) => ({ now, sent: { files: [], message: { text: "", v: 0 }, last: 0 } }));
    await run(server, repo, at, as, writes);
  }
}

async function run(server: ServerRepo, repo: string, at: string, as: string, writes: boolean): Promise<void> {
  const was = await read(repo, at);
  const sent = new Map(was.sent?.files);
  let said = was.sent?.message ?? { text: "", v: 0 };
  let known = was.sent?.last ?? 0;
  const tried = was.sent?.tried;
  if (tried) {
    // An answer got lost, or the page went before it: what is there of that is what this device had sent.
    const has = await server.draftRead(as, known);
    for (const f of has.files) {
      if (sent.get(f.path)?.v === f.v || !tried.files.some(([p]) => p === f.path)) continue;
      const its = f.size === null ? null : await server.draftFile(as, f.path);
      // Gone since the list.
      if (its === undefined) continue;
      const oid = its && (await blobId(its.data));
      if (tried.files.some(([p, o]) => p === f.path && o === oid)) sent.set(f.path, { v: its?.v ?? f.v, oid, base: f.base });
    }
    if (tried.messages.includes(has.message.text)) said = has.message;
    known = has.v || known;
  }
  const oids = new Map(await Promise.all([...was.changes].map(async ([p, data]) => [p, data && (await blobId(data))] as const)));

  const changed = [...was.changes]
    .filter(([p]) => !sent.has(p) || sent.get(p)!.oid !== oids.get(p) || sent.get(p)!.base !== was.bases.get(p))
    .map(([path, data]) => ({ path, was: sent.get(path)?.v, base: was.bases.get(path), data, oid: oids.get(path)! }));
  const put = writes ? changed : [];
  const drop = [...sent].filter(([p]) => !was.changes.has(p)).map(([path, { v }]) => ({ path, was: v }));
  const typed = was.message !== said.text;
  const message = typed && (writes || !was.message) ? { text: was.message, was: said.v } : undefined;
  if (put.length || message)
    await settle(repo, at, (now) => ({
      now,
      sent: {
        files: [...sent],
        message: said,
        last: known,
        tried: {
          files: [...(tried?.files ?? []).filter(([p, o]) => !put.some((n) => n.path === p && n.oid === o)), ...put.map((p): [string, string | null] => [p.path, p.oid])],
          messages: [...new Set([...(tried?.messages ?? []), ...(message ? [message.text] : [])])],
        },
      },
    }));
  const { there, got } = put.length || drop.length || message ? await server.draftSave(as, known, { put, drop, message }) : { there: await server.draftRead(as, known), got: new Map<string, number>() };

  /** Changed here, and not taken by the server. */
  const unsent = new Set(writes ? [] : changed.map((p) => p.path));
  /** What is there now, with its bytes where this device hasn't them. */
  const now = new Map<string, { v: number; oid: string | null; base?: string | null; data?: Uint8Array | null }>();
  for (const f of there.files) {
    if (got.get(f.path) === f.v) now.set(f.path, { v: f.v, oid: oids.get(f.path)!, base: f.base });
    else if (sent.get(f.path)?.v === f.v) now.set(f.path, sent.get(f.path)!);
    else if (f.size === null) now.set(f.path, { v: f.v, oid: null, base: f.base, data: null });
    else {
      const its = await server.draftFile(as, f.path);
      // Gone since the list: the next run's.
      if (its) now.set(f.path, { v: its.v, oid: await blobId(its.data), base: f.base, data: its.data });
    }
  }

  await settle(repo, at, (local) => {
    const files: Sent["files"] = [];
    const next: Kept = { changes: new Map(local.changes), bases: new Map(local.bases), message: local.message };
    for (const p of new Set([...now.keys(), ...sent.keys(), ...local.changes.keys(), ...was.changes.keys()])) {
      const f = now.get(p);
      // Changed here since, or not sent: it stays as it is, over the version it was changed on.
      const own = local.changes.has(p) !== was.changes.has(p) || !same(local.changes.get(p), was.changes.get(p)) || local.bases.get(p) !== was.bases.get(p) || unsent.has(p);
      if (own) {
        const over = f && (f.data === undefined ? f : sent.get(p));
        if (over) files.push([p, { v: over.v, oid: over.oid, base: over.base }]);
        continue;
      }
      if (!f) {
        next.changes.delete(p);
        next.bases.delete(p);
        continue;
      }
      if (f.data !== undefined) {
        next.changes.set(p, f.data);
        if (f.base === undefined) next.bases.delete(p);
        else next.bases.set(p, f.base);
      }
      files.push([p, { v: f.v, oid: f.oid, base: f.base }]);
    }
    let text = there.message;
    if (local.message === was.message && (!typed || message)) next.message = text.text;
    // Typed on since: over what this device sent, or else over what it knew.
    else if (!(message && text.text === was.message)) text = said;
    return { now: next, sent: { files, message: text, last: there.v || known } };
  });
}
