// The messages of one stream as the page has them: its document (the newest, which the host keeps in step), and the older
// ones history answered, kept while the stream is open and in step by the page itself: what slides out of the document
// joins them, and one that changes is read again (State's `touched`).
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { STREAM_PROTOCOL, STREAM_SIZE, type Message, type State, type Stream } from "../backend/src/community";
import type { Send } from "./main";

export type Documents = { get: (protocol: string, key?: readonly string[]) => unknown; subscribe: (listener: () => void) => () => void };

export function useStream(id: string | undefined, documents: Documents | undefined, send: Send, touched: State["touched"], problem: (e: unknown) => void) {
  const stream = useSyncExternalStore(
    (listen) => documents?.subscribe(listen) ?? (() => {}),
    () => (id === undefined ? undefined : (documents?.get(STREAM_PROTOCOL, [id]) as Stream | undefined)),
  );
  const [kept, setKept] = useState<{ of?: string; older?: Stream }>({});
  const older = kept.of === id ? kept.older : undefined;
  /** Changes the older messages of this stream, if it is the one open still. */
  const change = (of: string | undefined, to: (older: Stream | undefined) => Stream | undefined) => setKept((now) => ({ of, older: to(now.of === of ? now.older : undefined) }));
  const now = useRef(id);
  now.current = id;

  const was = useRef<{ of?: string; stream?: Stream }>({});
  useLayoutEffect(() => {
    const before = was.current.of === id ? was.current.stream?.messages : undefined;
    was.current = { of: id, stream };
    const from = stream?.messages[0]?.n;
    if (!older || !before?.length || from === undefined) return;
    // Cut off for more than the document holds, there may be messages between: history reads them again.
    if (before.at(-1)!.n < from) return change(id, () => undefined);
    const out = before.filter((m) => m.n < from);
    if (out.length) change(id, (o) => o && { ...o, messages: [...o.messages.filter((m) => m.n < out[0]!.n), ...out] });
  }, [stream, id]);

  // Counted again from 1 by a host that started again, `v` may be lower than the last one seen: then every one is new.
  const latest = touched.at(-1)?.v ?? 0;
  const seen = useRef(latest);
  useEffect(() => {
    const since = latest < seen.current ? 0 : seen.current;
    seen.current = latest;
    if (id === undefined) return;
    for (const t of touched.filter((x) => x.v > since))
      void send.message(t.id).then(
        (m) => now.current === id && change(id, (o) => o && { ...o, messages: o.messages.flatMap((x) => (x.id === t.id ? (m ? [m] : []) : [requoted(x, t.id, m)])) }),
        () => {},
      );
  }, [latest]);

  /** Reads the messages before the one with id `before`; answers whether any came. */
  async function readOlder(before: string): Promise<boolean> {
    try {
      const got = await send.history(id!, before, STREAM_SIZE);
      if (now.current !== id) return false;
      change(id, (o) => {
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
