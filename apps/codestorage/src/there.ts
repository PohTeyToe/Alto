// A person's uncommitted changes in a repository on the server, there and on this device, brought together. The device's record
// (staged.ts) is what the page reads and writes, with or without a network. Here it goes to the server, and what another
// device did there comes back. The server decides where both changed one thing: it keeps both, the other beside it.
//
// Nothing of the device's that the server hasn't is dropped here. What it had goes only once the server says it is gone.
import type { DraftThere, ServerRepo } from "./server";
import { blobId, read, settle, type Kept } from "./staged";
import type { Sent } from "./store";
import { same } from "./versions";

/** One run, for the record `at` of the person `as` (their id in the app's token). `writes`: whether the person may change the repository; one who may only read keeps, takes and discards what they had. */
export async function together(server: ServerRepo, repo: string, at: string, as: string, writes: boolean): Promise<void> {
  const was = await read(repo, at);
  const sent = new Map(was.sent?.files);
  const said = was.sent?.message ?? { text: "", v: 0 };
  const oids = new Map(await Promise.all([...was.changes].map(async ([p, data]) => [p, data && (await blobId(data))] as const)));

  const put = [...was.changes]
    .filter(([p]) => !sent.has(p) || sent.get(p)!.oid !== oids.get(p) || sent.get(p)!.base !== was.bases.get(p))
    .map(([path, data]) => ({ path, was: sent.get(path)?.v, base: was.bases.get(path), data }));
  const drop = [...sent].filter(([p]) => !was.changes.has(p)).map(([path, { v }]) => ({ path, was: v }));
  const message = was.message !== said.text ? { text: was.message, was: said.v } : undefined;
  const owes = put.length + drop.length > 0 || !!message;
  let there: DraftThere;
  let saved = false;
  if (owes && writes) {
    there = await server.draftSave(as, { put, drop, message });
    saved = true;
  } else if (owes && !was.changes.size && !was.message) there = await server.draftDiscard(as);
  else there = await server.draftRead(as);

  const mine = new Set(put.map((p) => p.path));
  /** What is there now, with its bytes where this device hasn't them. */
  const now = new Map<string, { v: number; oid: string | null; base?: string | null; data?: Uint8Array | null }>();
  for (const f of there.files) {
    if (saved && mine.has(f.path)) now.set(f.path, { v: f.v, oid: oids.get(f.path)!, base: f.base });
    else if (sent.get(f.path)?.v === f.v) now.set(f.path, sent.get(f.path)!);
    else if (f.size === null) now.set(f.path, { v: f.v, oid: null, base: f.base, data: null });
    else {
      const got = await server.draftFile(as, f.path);
      // Gone since the list: the next run's.
      if (got) now.set(f.path, { v: got.v, oid: await blobId(got.data), base: f.base, data: got.data });
    }
  }

  await settle(repo, at, (local) => {
    const files: Sent["files"] = [];
    const next: Kept = { changes: new Map(local.changes), bases: new Map(local.bases), message: local.message };
    for (const p of new Set([...now.keys(), ...sent.keys(), ...local.changes.keys(), ...was.changes.keys()])) {
      const f = now.get(p);
      // Changed here since, or not sent: it stays as it is, over the version it was changed on.
      const own = local.changes.has(p) !== was.changes.has(p) || !same(local.changes.get(p), was.changes.get(p)) || local.bases.get(p) !== was.bases.get(p) || (!saved && mine.has(p));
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
    if (local.message === was.message && (saved || !message)) next.message = text.text;
    // Typed on since: over what this device sent, or else over what it knew.
    else if (!(saved && text.text === was.message)) text = said;
    return { now: next, sent: { files, message: text } };
  });
}
