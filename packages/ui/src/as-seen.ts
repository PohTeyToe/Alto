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

/** A mark of `text`, 64 bits: enough to tell it from another, and none of its words are in it. For a `saw` that would be long. */
export function markOf(text: string): string {
  return [0x811c9dc5, 0x9e3779b9]
    .map((seed) => {
      let h = seed;
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) ^ (h >>> 15);
      return (h >>> 0).toString(16).padStart(8, "0");
    })
    .join("");
}
