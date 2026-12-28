// A field of words that more than one person may write in at once (a sticky, a note): what others write shows in it
// while its person types, laid together with theirs (lay.ts), and what they typed is saved with the words it was changed
// from, so the file can lay it together too.
import { useEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type FocusEvent } from "react";
import { Base, lay, layInto, type Save } from "./lay";

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Whether the file has the words. "below": they were the first of their writer in an empty text, and somebody else's stood there by then, above them. */
export type Kept = boolean | "below";

/** How long a pause in typing is, before what was typed is saved. */
const PAUSE_MS = 600;

/**
 * Spread what it answers on an input or a textarea. `value`: the file's words, with this page's own changes the file
 * hasn't answered yet already in them. `save` gets the field's words and the file's they were changed from, and answers
 * whether they are kept; ones that aren't stay in the field. It is also called as the field goes from the page while
 * somebody writes in it, since what they write in may just have been removed. `required`: a blank field isn't saved.
 */
export function useSharedDraft(value: string, save: (text: string, from: string) => Promise<Kept>, { required = false } = {}) {
  /** What the field shows while somebody is in it, or while it has words the file hasn't; the file's own else. */
  const [draft, setDraft] = useState<string>();
  const [, drawAgain] = useState(0);
  // Read and set by events, which may come between two draws: the field's words and the file's they were changed from never part.
  const [at] = useState(() => ({ file: value, text: value, base: new Base(value), failed: [] as Save[], waits: false, begins: false, below: false, held: false, typed: false, composing: false, field: null as Field | null, pause: undefined as ReturnType<typeof setTimeout> | undefined }));
  at.file = value;
  const put = (text: string) => setDraft((at.text = text));
  const hold = () => {
    if (at.held) return;
    at.held = true;
    // The same Base: a save sent before the caret left can still fail.
    at.base.heard(at.file);
    put(at.file);
  };
  /** What came from the file since, laid under what is in the field. Not into words being composed (Japanese, an accent). */
  const hear = () => {
    if (!at.held || at.composing || at.begins || at.file === at.base.from) return;
    const from = at.base.heard(at.file);
    const below = at.below;
    at.below = false;
    const text = at.field ? layInto(at.field, from, at.field.value, at.file, below) : lay(from, at.text, at.file, false, below).text;
    put(text);
  };
  /** `going`: the field goes from the page. `now`: the page goes, so nothing waits. */
  const commit = async (going = false, now = going): Promise<boolean> => {
    clearTimeout(at.pause);
    // Until the next draw nobody knows what the last save's words are changed from now (settle). And until the first words
    // in an empty text are answered, nobody knows whether somebody else's stand above them, maybe alike: only the file does.
    if ((at.failed.length || at.begins) && !now) return (at.waits = true), false;
    const [text, base] = [at.text.trim(), at.base];
    if (!at.held || (required && !text) || (text === base.from.trim() && !going)) return true;
    const sent = base.sent(text);
    const begins = !sent.from.trim();
    if (begins) at.begins = true;
    const kept = await save(text, sent.from);
    if (begins) at.begins = false;
    if (kept === "below") at.below = true;
    if (kept) base.kept(sent);
    else at.failed.push(sent);
    if (!kept || begins) drawAgain((n) => n + 1);
    return !!kept;
  };
  /** Saves that failed, once the page is drawn without them: until then `value` still has their words, as if the file did. */
  const settle = () => {
    for (const sent of at.failed.splice(0)) {
      if (!at.base.failed(sent, at.file)) continue;
      // The file's words were heard without them, and so the field's are too by now.
      const again = lay(sent.from, sent.text, at.text).text;
      if (at.field) at.field.value = again;
      put(again);
    }
    if (at.begins) return;
    // What came while the first words were on their way.
    hear();
    if (!at.waits) return;
    at.waits = false;
    if (at.field) void commit();
    else leave();
  };
  /** Saves what is in a field nobody is in, which then shows the file's words again. */
  const leave = () => {
    const text = at.text;
    void commit().then((kept) => {
      if (!kept || at.field || at.text !== text) return;
      at.held = false;
      setDraft(undefined);
    });
  };
  const latest = useRef({ hear, commit, settle, leave });
  latest.current = { hear, commit, settle, leave };
  useEffect(() => latest.current.settle());
  useEffect(() => latest.current.hear(), [value]);
  useEffect(() => {
    // Neither a pause nor the caret leaving comes when the tab is closed, reloaded or follows a link, or a phone puts it away.
    const away = () => (latest.current.settle(), void latest.current.commit(false, true));
    const hidden = () => document.visibilityState === "hidden" && away();
    // Before what else hears the page go (capture), which sends or keeps what the file has by then.
    addEventListener("pagehide", away, true);
    document.addEventListener("visibilitychange", hidden, true);
    return () => {
      removeEventListener("pagehide", away, true);
      document.removeEventListener("visibilitychange", hidden, true);
      latest.current.settle();
      void latest.current.commit(!!at.field && at.typed, true);
    };
  }, []);
  return {
    value: draft ?? value,
    onFocus: (e: FocusEvent<Field>) => {
      at.field = e.currentTarget;
      at.typed = false;
      hold();
    },
    onChange: (e: ChangeEvent<Field>) => {
      hold();
      at.typed = true;
      put(e.target.value);
      clearTimeout(at.pause);
      at.pause = setTimeout(() => void latest.current.commit(), PAUSE_MS);
    },
    onCompositionStart: () => void (at.composing = true),
    onCompositionEnd: (e: CompositionEvent<Field>) => {
      at.composing = false;
      if (e.currentTarget.value !== at.text) put(e.currentTarget.value);
      latest.current.hear();
    },
    onBlur: () => {
      at.composing = false;
      at.field = null;
      latest.current.hear();
      latest.current.leave();
    },
  };
}
