import { CloudError, LiveWorker } from "@alto-os/sdk";

// What a person made in this browser (signed out, or on a file still on this device), on its way into a file of theirs.
// It leaves this browser once the file has said yes to all of it. A move cut short goes on the next time the same file
// opens here, and only there: what went is remembered beside it, in this browser, until the move is done.

/** One thing that moves: its id, the same in the file, and what is compared to tell that it was changed here since it went. */
export type Part = { id: string; what: unknown };

/** What this browser keeps under one localStorage key, and how it gets into the file `to`. */
export interface MoveIn {
  key: string;
  /** The file's LiveWorker. */
  to: string;
  /** What is kept now: its parts, and what is the whole's own (a board's settings). Undefined when nothing is. */
  read(): { parts: Part[]; own?: unknown } | undefined;
  /** Whether these may go into this file, asked while no move of them has begun. */
  takes(parts: Part[]): boolean;
  /** Whether the file has this part now. */
  has(id: string): boolean;
  /** The parts that go in one step, of those left. Never none. */
  next(left: Part[]): Part[];
  /** Adds parts; one the file has already stays as it is there. */
  add(parts: Part[]): Promise<unknown>;
  /** Makes parts the file has as they are here: they were changed here after they went. */
  change(parts: Part[]): Promise<unknown>;
  /** Sends what is the whole's own. */
  addOwn?(own: unknown): Promise<unknown>;
  /** Takes it all out of this browser. */
  drop(): void;
}

/** A move under way: where to, a mark of each part as it went, those the file hasn't said yes to, and a mark of the whole's own. */
type Move = { to: string; sent: Record<string, string>; asked?: string[]; own?: string };
const recordKey = (key: string) => `moving:${key}`;

function recordOf(key: string): Move | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(recordKey(key)) ?? "") as Move;
    if (typeof record.to === "string" && record.sent) return record;
  } catch {
    // None.
  }
  return undefined;
}

function keep(key: string, record: Move) {
  try {
    localStorage.setItem(recordKey(key), JSON.stringify(record));
  } catch {
    // No room: a move cut short is then known by the parts the file has (MoveIn.takes).
  }
}

/** A short mark of a value: 53 bits, enough to tell one text from its next version (cyrb53). */
function markOf(what: unknown): string {
  const text = JSON.stringify(what) ?? "";
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The file a move began into: deleted, another account's, or there, as one that doesn't answer counts too. */
const whereIs = (id: string): Promise<"gone" | "theirs" | "there"> =>
  new LiveWorker(id).info().then(
    () => "there",
    (e: unknown) => (e instanceof CloudError && e.code === "no-actor" ? "gone" : e instanceof CloudError && e.code === "not-member" ? "theirs" : "there"),
  );

/**
 * Moves what is kept into its file, and out of this browser once the file has it all. Answers why it stays here, when it
 * does: "waits", as it isn't for this file, or "elsewhere", as part of it went into another file of the person's, where
 * the rest goes. (Nothing for one that began into another account's file: it waits for that account.) One window at a time: a second finds what the first left.
 */
export function moveIn(m: MoveIn): Promise<"waits" | "elsewhere" | undefined> {
  const move = async () => {
    let record = recordOf(m.key);
    const began = m.read();
    // One of something else that was kept here before says nothing of this.
    if (record && !began?.parts.some((p) => Object.hasOwn(record!.sent, p.id))) record = undefined;
    if (record && record.to !== m.to) {
      const at = await whereIs(record.to);
      if (at !== "gone") return at === "there" ? "elsewhere" : undefined;
      record = undefined;
    }
    if (!began) return localStorage.removeItem(recordKey(m.key)) as undefined;
    if (!record && !m.takes(began.parts)) return began.parts.length ? "waits" : undefined;
    record ??= { to: m.to, sent: {} };
    for (;;) {
      // Read again at each step: a page that still has it open may have changed it.
      const now = m.read();
      const parts = now?.parts.filter((p) => record.asked?.includes(p.id) || record.sent[p.id] !== markOf(p.what)) ?? [];
      const own = now?.own === undefined ? undefined : markOf(now.own);
      const owes = own !== record.own && !!m.addOwn;
      if (!now || (!parts.length && !owes)) {
        if (now) m.drop();
        localStorage.removeItem(recordKey(m.key));
        return undefined;
      }
      if (owes) {
        await m.addOwn!(now.own);
        record.own = own;
        keep(m.key, record);
        continue;
      }
      const step = m.next(parts);
      const changed = step.filter((p) => record.sent[p.id] !== undefined && record.sent[p.id] !== markOf(p.what) && m.has(p.id));
      const added = step.filter((p) => !changed.includes(p));
      // Remembered before they go: should the answer never come, they are asked for again, and add nothing if they are there.
      const ids = new Set(step.map((p) => p.id));
      const others = (record.asked ?? []).filter((id) => !ids.has(id));
      record.asked = [...others, ...added.map((p) => p.id)];
      for (const p of added) record.sent[p.id] = markOf(p.what);
      keep(m.key, record);
      if (added.length) await m.add(added);
      if (changed.length) await m.change(changed);
      for (const p of changed) record.sent[p.id] = markOf(p.what);
      record.asked = others;
      keep(m.key, record);
    }
  };
  return navigator.locks ? navigator.locks.request(recordKey(m.key), move) : move();
}
