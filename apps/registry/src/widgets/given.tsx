// What an app gives a widget to show and change. The app's own is drawn as it is now, however late or often it comes:
// a widget with a copy would show old words, and write them over what somebody else wrote since.
import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";

/**
 * `given` as it is, for an app that hears of each change (`onChange`). Without that, or while nothing is given, changes
 * stay here, until the app gives something else. `first`: what there is when nothing is given.
 */
export function useGiven<T>(given: T | undefined, onChange: unknown, first: T) {
  const [own, setOwn] = useState<{ over?: string; value: T }>();
  const over = JSON.stringify(given);
  // Gone for good: after a sign-out, what was written before must not come back.
  if (own && own.over !== over) setOwn(undefined);
  const theirs = given !== undefined && !!onChange;
  const value = !theirs && own && own.over === over ? own.value : (given ?? first);
  const now = useRef({ value, over, theirs });
  now.current = { value, over, theirs };
  const put = (next: (was: T) => T) => {
    const at = now.current;
    if (at.theirs) return;
    at.value = next(at.value);
    setOwn({ over: at.over, value: at.value });
  };
  return [value, put] as const;
}

/** Where `was` became `now`: from `from`, up to `end` letters before the end of both. */
function change(was: string, now: string) {
  const most = Math.min(was.length, now.length);
  let [from, end] = [0, 0];
  while (from < most && was[from] === now[from]) from++;
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return { from, end };
}
/** Where the place `at` in `was` is in `now`. */
function moved(at: number, was: string, now: string): number {
  const { from, end } = change(was, now);
  return at <= from ? at : now.length - Math.min(end, was.length - at);
}
/** `theirs`, with what was written here since `was`. */
function joined(was: string, mine: string, theirs: string): string {
  const { from, end } = change(was, mine);
  const at = moved(from, was, theirs);
  return theirs.slice(0, at) + mine.slice(from, mine.length - end) + theirs.slice(Math.max(at, moved(was.length - end, was, theirs)));
}

/** What is written here and the app hasn't given back yet: over which words, and each text it was told. */
type Mine = { over: string; text: string; sent: string[] };
function follow(mine: Mine, value: string): Mine | undefined {
  // The app has it, or it was emptied: then nothing stays.
  if (!value || value === mine.text) return;
  const sent = mine.sent.slice(mine.sent.indexOf(value) + 1);
  if (mine.sent.includes(value)) return sent.length ? { ...mine, over: value, sent } : undefined;
  return { ...mine, over: value, text: joined(mine.over, mine.text, value) };
}

/** A textarea whose words may change while somebody writes: the caret stays where it is in them, and the letters the app doesn't have yet stay too. */
export function Words({ value: given, onWrite, ...rest }: Omit<ComponentProps<"textarea">, "value" | "onChange"> & { value: string; onWrite: (text: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [kept, setKept] = useState<Mine>();
  /** The words as a letter began to be put together from several keys: another text would break that off. */
  const [held, setHeld] = useState<string>();
  const value = held ?? given;
  const mine = kept && kept.over !== value ? follow(kept, value) : kept;
  if (mine !== kept) setKept(mine);
  const shown = mine ? mine.text : value;
  const at = area.current;
  const caret = at && at.value !== shown && document.activeElement === at ? ([moved(at.selectionStart, at.value, shown), moved(at.selectionEnd, at.value, shown)] as const) : undefined;
  useLayoutEffect(() => {
    if (caret) area.current!.setSelectionRange(...caret);
  });
  return (
    <textarea
      {...rest}
      ref={area}
      value={shown}
      onCompositionStart={() => setHeld(value)}
      onCompositionEnd={() => setHeld(undefined)}
      onChange={(e) => {
        const text = e.target.value;
        setKept({ over: value, text, sent: [...(mine?.sent ?? []), text] });
        onWrite(text);
      }}
    />
  );
}
