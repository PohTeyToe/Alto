// A command that takes something away names what the person saw of it: it can arrive long after it was pressed (the
// connection stopped meanwhile), when somebody else has changed the thing, or added to it. What nobody saw stays. An
// agent, or a page from before this, names nothing, and it goes as it is.

/**
 * Whether a thing may go for somebody who saw it as `saw`: its text, its revision, how much was in it. `now` is the same
 * of the thing as it is. If not, the backend refuses with code "changed" and says in a sentence that it stays. The page
 * reads `saw` as it sends, with its own changes that are still on their way, and foresees the command with this too.
 */
export const asSeen = (now: string | number, saw: unknown): boolean => typeof saw !== typeof now || now === saw;

/** Of things that are there each for itself (a board's strokes), the ones that may go for somebody who saw those with the ids `saw`. */
export function thoseSeen<T extends { id: string | number }>(all: readonly T[], saw: unknown): T[] {
  if (!Array.isArray(saw)) return [...all];
  const ids = new Set(saw);
  return all.filter(({ id }) => ids.has(id));
}

/** The part of useStatewire read here: this package has no Statewire of its own. */
interface Page<S> {
  getState(): S | undefined;
}
/** What the page does to its state before the file answers (useStatewire's `optimistic`). */
type Foresees<S, C> = (draft: S, command: C, ...rest: never[]) => unknown;

/**
 * On the page: what the person sees of a thing, read as they take it away. `optimistic` is the page's own: without it
 * the state is short of what they did a moment ago, which would then count as somebody else's, or Undo would be for the
 * thing before. It has to foresee every command that changes what `look` reads.
 */
export const sawOf =
  <S, C>(page: Page<S>, _optimistic: Foresees<NonNullable<S>, C>) =>
  <T>(look: (state: NonNullable<S>) => T): T | undefined => {
    const state = page.getState();
    return state ? look(state) : undefined;
  };

/** For a page that shows only what the file has: `state` as `foresee` makes it with the commands on their way (useStatewire's `outbox`). */
export function foreseen<S, C>(state: S, entries: readonly { command: unknown }[], foresee: Foresees<NonNullable<S>, C>): S {
  if (!state || !entries.length) return state;
  const draft = structuredClone(state);
  for (const { command } of entries) foresee(draft, command as C);
  return draft;
}

/** A short mark of a value: 53 bits, enough to tell one text from its next version (cyrb53). */
export function markOf(what: unknown): string {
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
