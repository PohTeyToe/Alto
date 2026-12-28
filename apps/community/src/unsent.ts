// What the person wrote in a community that its file doesn't have yet: messages on their way, the composers' drafts, words
// typed over a message, a new post. All of it is here, by the channel or thread it is in, so that nothing is left out where
// that is deleted (main.tsx), or the person removed (Out).
import { KEPT, OWN } from "alto-ui/kept-names";
import { ownKept } from "alto-ui/own-kept";

/** What the person writes in the streams of this community, by stream, as this page has it. */
let drafts: Drafts = {};
type Drafts = Record<string, string>;
let file = "";
/** Two drafts of one stream as one: neither twice. */
const both = (one: string, two: string) => (one.includes(two) ? one : two.includes(one) ? two : `${one}\n${two}`);
const joined = (one: Drafts, two: Drafts) => Object.entries(two).reduce((all, [stream, text]) => ({ ...all, [stream]: both(all[stream] ?? "", text) }), one);
let changed = () => {};
/** Calls `fn` when the drafts are others than the composers show: read back, or gone with a sign-out. */
export const onDrafts = (fn: () => void) => void (changed = fn);
// This browser keeps them too, so a restart of the page loses none, for the person alone (alto-ui/own-kept): a community's
// together, under its file.
const key = () => `drafts:${file}`;
const own = ownKept({
  left() {
    drafts = {};
    // Read again, so what is typed from here on is kept again.
    own.kept(key());
    changed();
  },
  known(before, now) {
    if (!file) return;
    const typed = now.get(key()) as Drafts | undefined;
    if (typed) own.keep(key(), joined(before<Drafts>(key()) ?? {}, typed));
    drafts = own.kept<Drafts>(key()) ?? {};
    changed();
  },
});
/** The page is the community `id`'s: before it is drawn. */
export function openDrafts(id: string) {
  file = id;
  drafts = own.kept<Drafts>(key()) ?? {};
}
export const draftOf = (stream: string) => drafts[stream] ?? "";
export function setDraft(stream: string, text: string) {
  const put = ({ [stream]: _, ...rest }: Drafts): Drafts => (text ? { ...rest, [stream]: text } : rest);
  drafts = put(drafts);
  // Another window's, in other streams, stay.
  own.change<Drafts>(key(), (was) => {
    const next = put(was ?? {});
    return Object.keys(next).length ? next : undefined;
  });
}
type Typed = "edit" | "post";
/** What is in a box of its own until it is saved: words typed over a message, and a new post's, which are their forum's. */
const typed: Record<Typed, Drafts> = { edit: {}, post: {} };
/** Everything the person wrote on this page that the file doesn't have, by the channel or thread it is in. */
export const unsent = {
  /** The messages on their way. */
  sending: [] as { stream: string; text: string }[],
  /** What such a box says now; nothing once it was saved or given up. */
  type(kind: Typed, stream: string, text = "") {
    if (text) typed[kind][stream] = text;
    else delete typed[kind][stream];
  },
  /** The words in a stream that is gone, once: they go with it. */
  take(stream: string): string {
    const words = [...unsent.sending.filter((m) => m.stream === stream).map((m) => m.text), draftOf(stream), typed.edit[stream] ?? "", typed.post[stream] ?? ""];
    unsent.sending = unsent.sending.filter((m) => m.stream !== stream);
    setDraft(stream, "");
    unsent.type("edit", stream);
    unsent.type("post", stream);
    return words.filter((t) => t.trim()).join("\n");
  },
  /** All of it, for somebody who was removed. */
  all: (): string[] => [...unsent.sending.map((m) => m.text), ...Object.values(drafts), ...Object.values(typed.edit), ...Object.values(typed.post)].filter((t) => t.trim()),
};
/**
 * Drafts from before Dec 28, 2026, under the person (`me`) as the community knows them: theirs come along, anybody else's
 * go. None is left after January 28, 2027.
 */
export function olderDrafts(me: string) {
  try {
    for (const was of ["community:draft:", `${KEPT}${OWN}draft `])
      for (const at of Object.keys(localStorage).filter((k) => k.startsWith(was))) {
        const [of, person, ...stream] = at.slice(was.length).split(":");
        if (person === me && of !== file) continue;
        const raw = localStorage.getItem(at)!;
        if (person === me) setDraft(stream.join(":"), both(was.startsWith(KEPT) ? String((JSON.parse(raw) as { value: unknown }).value) : raw, draftOf(stream.join(":"))));
        localStorage.removeItem(at);
      }
  } catch {
    // Storage blocked: there are none.
  }
}
/** Before the page restarts: whether this browser has every draft of this page. */
export function keepDrafts(): boolean {
  const written = Object.entries(drafts).filter(([, text]) => text.trim());
  if (!written.length) return true;
  // At once, and looked for: it isn't kept while it isn't known whose it is, nor where storage is full or blocked.
  own.keep(key(), joined(own.kept<Drafts>(key()) ?? {}, drafts), "now");
  try {
    return Object.keys(localStorage).some((k) => {
      if (!k.startsWith(KEPT + OWN) || !k.endsWith(` ${key()}`)) return false;
      const there = (JSON.parse(localStorage.getItem(k)!) as { value?: Drafts }).value;
      return written.every(([stream, text]) => there?.[stream]?.includes(text));
    });
  } catch {
    return false;
  }
}
