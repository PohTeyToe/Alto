// A field of words that more than one person may write in at once (a sticky, a note): what others write shows in it
// while its person types, laid together with theirs (lay.ts), and what they typed is saved with the words it was changed
// from, so the file can lay it together too.
import { useEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type FocusEvent } from "react";
import { baseOf, has, lay, layInto, type Unsure } from "./lay";

type Field = HTMLInputElement | HTMLTextAreaElement;

/** How long a pause in typing is, before what was typed is saved. */
const PAUSE_MS = 600;

/**
 * Spread what it answers on an input or a textarea. `value`: the file's words, with this page's own changes the file
 * hasn't answered yet already in them. `save` gets the field's words and the file's they were changed from, and answers
 * whether they are kept; ones that aren't stay in the field. It is also called as the field goes from the page while
 * somebody writes in it, since what they write in may just have been removed. `required`: a blank field isn't saved.
 */
export function useSharedDraft(value: string, save: (text: string, from: string) => Promise<boolean>, { required = false } = {}) {
  /** What the field shows while somebody is in it, or while it has words the file hasn't; the file's own else. */
  const [draft, setDraft] = useState<string>();
  // Read and set by events, which may come between two draws: the field's words and the file's they were changed from never part.
  const [at] = useState(() => ({ file: value, text: value, from: value, held: false, typed: false, composing: false, sent: undefined as Unsure | undefined, field: null as Field | null, pause: undefined as ReturnType<typeof setTimeout> | undefined }));
  at.file = value;
  const put = (text: string) => setDraft((at.text = text));
  const hold = () => {
    if (at.held) return;
    at.held = true;
    at.sent = undefined;
    at.from = at.file;
    put(at.file);
  };
  /** What came from the file since, laid under what is in the field. Not into words being composed (Japanese, an accent). */
  const hear = () => {
    if (!at.held || at.composing || at.file === at.from) return;
    const from = baseOf(at.from, at.sent, at.file);
    const text = at.field ? layInto(at.field, from, at.field.value, at.file) : lay(from, at.text, at.file).text;
    at.sent = undefined;
    at.from = at.file;
    put(text);
  };
  const commit = async (going = false): Promise<boolean> => {
    clearTimeout(at.pause);
    const [text, from] = [at.text.trim(), at.from];
    if (!at.held || (required && !text) || (text === from.trim() && !going)) return true;
    at.from = text;
    if (await save(text, from)) return true;
    // Not kept, so the file's words may be without them again, and the field's too by now.
    if (at.from === text) at.from = baseOf(from, (at.sent = { from, text }), at.file);
    else if (at.file !== text && !has(at.file, text)) {
      at.sent = { from: at.from, text: lay(from, text, at.from).text };
      const again = lay(from, text, at.text).text;
      if (at.field) at.field.value = again;
      put(again);
    }
    return false;
  };
  const latest = useRef({ hear, commit });
  latest.current = { hear, commit };
  useEffect(() => latest.current.hear(), [value]);
  useEffect(() => {
    // Neither a pause nor the caret leaving comes when the tab is closed, reloaded or follows a link, or a phone puts it away.
    const leave = () => void latest.current.commit();
    const hidden = () => document.visibilityState === "hidden" && leave();
    // Before what else hears the page go (capture), which sends or keeps what the file has by then.
    addEventListener("pagehide", leave, true);
    document.addEventListener("visibilitychange", hidden, true);
    return () => {
      removeEventListener("pagehide", leave, true);
      document.removeEventListener("visibilitychange", hidden, true);
      void latest.current.commit(!!at.field && at.typed);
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
      const text = at.text;
      void latest.current.commit().then((kept) => {
        if (!kept || at.field || at.text !== text) return;
        at.held = false;
        setDraft(undefined);
      });
    },
  };
}
