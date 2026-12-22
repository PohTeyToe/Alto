// The messages of one stream as the page has them: its document (the newest, which the host keeps in step), and the older
// ones history answered, kept while the stream is open and in step by the page itself: what slides out of the document
// joins them, and one that changes is read again (State's `touched`). After each reconnect there is no document until
// view answers: the last one stays in view till then, and the older ones are read again, for what changed meanwhile.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { STREAM_PROTOCOL, STREAM_SIZE, type Message, type State, type Stream } from "../backend/src/community";
import type { Send } from "./main";

export type Documents = { get: (protocol: string, key?: readonly string[]) => unknown; subscribe: (listener: () => void) => () => void };

/** Stream `id`'s messages, for its own view alone: made anew (keyed by it) each time the stream opens, so nothing kept from the last time is shown beside a newer document. */
export function useStream(id: string, documents: Documents | undefined, send: Send, touched: State["touched"], problem: (e: unknown) => void) {
  const doc = useSyncExternalStore(
    (listen) => documents?.subscribe(listen) ?? (() => {}),
    () => documents?.get(STREAM_PROTOCOL, [id]) as Stream | undefined,
  );
  const [older, setOlder] = useState<Stream>();
  const was = useRef<Stream>(undefined);
  const stream = doc ?? was.current;
  const cut = useRef(false);
  useLayoutEffect(() => {
    if (!doc) return void (cut.current = !!was.current);
    const before = was.current?.messages ?? [];
    was.current = doc;
    const again = cut.current;
    cut.current = false;
    const [first] = doc.messages;
    if (!older || !first) return;
    const out = before.filter((m) => m.n < first.n);
    if (out.length) setOlder((o) => o && { ...o, messages: [...o.messages.filter((m) => m.n < out[0]!.n), ...out] });
    if (again) void reread(first, older.messages[0]?.n ?? first.n).catch(() => {});
  }, [doc]);
  /** Reads what is before the document's `first` again, back to n `back`. */
  async function reread(first: Message, back: number) {
    let read: Stream = { messages: [], more: true };
    while (read.more && (read.messages[0]?.n ?? first.n) > back) {
      const got = await send.history(id, (read.messages[0] ?? first).id, STREAM_SIZE);
      read = { messages: [...got.messages, ...read.messages], more: got.more };
    }
    // What slid out of the document while this was read stays.
    setOlder((o) => ({ ...read, messages: [...read.messages, ...(o?.messages ?? []).filter((m) => m.n >= first.n)] }));
  }

  // Counted again from 1 by a host that started again, `v` may be lower than the last one seen: then every one is new.
  const latest = touched.at(-1)?.v ?? 0;
  const seen = useRef(latest);
  useEffect(() => {
    const since = latest < seen.current ? 0 : seen.current;
    seen.current = latest;
    for (const t of touched.filter((x) => x.v > since))
      void send.message(t.id).then(
        (m) => setOlder((o) => o && { ...o, messages: o.messages.flatMap((x) => (x.id === t.id ? (m ? [m] : []) : [requoted(x, t.id, m)])) }),
        () => {},
      );
  }, [latest]);

  /** Reads the messages before the one with id `before`; answers whether any came. */
  async function readOlder(before: string): Promise<boolean> {
    try {
      const got = await send.history(id, before, STREAM_SIZE);
      setOlder((o) => {
        const all = new Map([...got.messages, ...(o?.messages ?? [])].map((m) => [m.id, m]));
        return { messages: [...all.values()].sort((a, b) => a.n - b.n), more: got.more };
      });
      return got.messages.length > 0;
    } catch (e) {
      problem(e);
      return false;
    }
  }
  return { stream, older, readOlder };
}

/** A message whose reply quotes message `id`, with that one as it is now. */
function requoted(m: Message, id: string, now: Message | null): Message {
  if (m.reply?.id !== id) return m;
  const { text: _, files: __, deleted: ___, ...quote } = m.reply;
  return { ...m, reply: !now || now.deleted ? { ...quote, text: "", deleted: true } : { ...quote, text: now.text, ...(now.files ? { files: now.files.length } : {}) } };
}
