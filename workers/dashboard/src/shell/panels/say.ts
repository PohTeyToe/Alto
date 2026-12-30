/** The shell's own words about something just done, or what went wrong with it: the shell's toasts show them for a moment. */
export const SAY = "alto:say";

type Word = { text: string; problem: boolean };
/** The last one nobody heard: said as the page starts, before its toasts are there (said.tsx), which take it as they come. The one place that holds it, for an app by itself too (mini/wanted.ts). */
let unheard: Word | undefined;
export const takeUnheard = (): Word | undefined => {
  const it = unheard;
  unheard = undefined;
  return it;
};

export function say(text: string, problem = false): void {
  const word: Word = { text, problem };
  // The toasts prevent it: heard.
  if (window.dispatchEvent(new CustomEvent(SAY, { detail: word, cancelable: true }))) unheard = word;
}

/** Says what went wrong. */
export const failed = (e: unknown): void => say(e instanceof Error ? e.message : String(e), true);

/** Says what is going on until the returned function is called, with a Cancel where it can be stopped. */
export const SAY_WHILE = "alto:say-while";
export interface Going {
  text: string;
  cancel?: () => void;
  signal: AbortSignal;
}

export function sayWhile(text: string, cancel?: () => void): () => void {
  const over = new AbortController();
  window.dispatchEvent(new CustomEvent<Going>(SAY_WHILE, { detail: { text, cancel, signal: over.signal } }));
  return () => over.abort();
}
