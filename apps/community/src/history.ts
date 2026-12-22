// The messages of one stream as its view has them: its document (the newest, which the host keeps in step), and the older
// ones history answered as the person scrolled up. Older ones are kept only while each new document goes on from the last:
// then what slides out of it joins them, and one that changes is read again (State's `touched`). After any break they are
// dropped, so scrolling up reads them as they are by then. After each reconnect there is no document until view answers:
// the last one stays in view till then.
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
  /** The last break: `after` is the newest message shown before it. */
  const [broke, setBroke] = useState<{ after: number }>();
  const was = useRef<Stream>(undefined);
  const cut = useRef(false);
  useLayoutEffect(() => {
    if (!doc) return void (cut.current = true);
    const before = was.current?.messages ?? [];
    const newest = before.at(-1)?.n;
    const from = doc.messages[0]?.n ?? 0;
    const goesOn = !cut.current && newest !== undefined && newest >= from;
    was.current = doc;
    cut.current = false;
    if (goesOn) return setOlder((o) => o && { ...o, messages: [...o.messages, ...before.filter((m) => m.n < from && m.n > (o.messages.at(-1)?.n ?? 0))] });
    setOlder(undefined);
    if (newest !== undefined) setBroke({ after: newest });
  }, [doc]);

  const latest = touched.at(-1)?.v ?? 0;
  const seen = useRef(latest);
  useEffect(() => {
    for (const t of touched.filter((x) => x.v > seen.current))
      void send.message(t.id).then(
        (m) => setOlder((o) => o && { ...o, messages: o.messages.flatMap((x) => (x.id === t.id ? (m ? [m] : []) : [requoted(x, t.id, m)])) }),
        () => setOlder(undefined),
      );
    seen.current = latest;
  }, [latest]);

  /** Reads the messages before `before`, the oldest shown; answers whether any came. One that is no longer the oldest by then adds nothing. */
  async function readOlder(before: string): Promise<boolean> {
    try {
      const got = await send.history(id, before, STREAM_SIZE);
      setOlder((o) => ((o ?? was.current)?.messages[0]?.id === before ? { messages: [...got.messages, ...(o?.messages ?? [])], more: got.more } : o));
      return got.messages.length > 0;
    } catch (e) {
      problem(e);
      return false;
    }
  }
  return { stream: doc ?? was.current, older, readOlder, broke };
}

/** A message whose reply quotes message `id`, with that one as it is now. */
function requoted(m: Message, id: string, now: Message | null): Message {
  if (m.reply?.id !== id) return m;
  const { text: _, files: __, deleted: ___, ...quote } = m.reply;
  return { ...m, reply: !now || now.deleted ? { ...quote, text: "", deleted: true } : { ...quote, text: now.text, ...(now.files ? { files: now.files.length } : {}) } };
}
