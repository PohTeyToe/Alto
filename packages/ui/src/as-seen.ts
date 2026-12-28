// A command that takes something away names what the person saw of it: it can arrive long after it was pressed (the
// connection stopped meanwhile), when somebody else has changed the thing, or added to it. What nobody saw stays. A
// page from before this names nothing, and it goes as it is. An agent reads, thinks, and changes what may be another thing
// by then: its tools take the `rev` it read of whatever has words to lose, and refuse without it (mayGo).
//
// The page reads `saw` as it sends, from getState(), with its own changes that are still on their way: it foresees every
// command that changes the thing (`optimistic`), with the function the backend has for it. Without that, what the person
// did a moment ago counts as somebody else's. And once a command is foreseen, the ones pressed after it name what they
// saw as well: when the backend refuses it, they were meant for a thing that isn't there.
//
// What a page sent itself and got no answer for counts as seen: it may have arrived, and the page can't name what it made.
// The backend finds that by the id the press carried (once-host's made).
//
// A command whose `saw` only the backend can say (the stamp of a picture that is on its way) waits for that answer. Where
// the one before it wasn't carried out, it goes on with what the page showed at the press. It isn't sent when the one
// before was refused as "changed", or when it may still be carried out, or was, and nobody knows.

/**
 * Whether a thing may go for somebody who saw it as `saw`: its text, its revision, how much was in it. `now` is the same
 * of the thing as it is. If not, the backend refuses with code "changed" and says in a sentence that it stays.
 */
export const asSeen = (now: string | number, saw: unknown): boolean => typeof saw !== typeof now || now === saw;

/** Of things that are there each for itself (a board's strokes), the ones that may go for somebody who saw those with the ids `saw`. */
export function thoseSeen<T extends { id: string | number }>(all: readonly T[], saw: unknown): T[] {
  if (!Array.isArray(saw)) return [...all];
  const ids = new Set(saw);
  return all.filter(({ id }) => ids.has(id));
}

/** What is left of them then: for the backend, and for the page, which shows it at once. */
export function leftOf<T extends { id: string | number }>(all: readonly T[], saw: unknown): T[] {
  const gone = new Set(thoseSeen(all, saw));
  return all.filter((one) => !gone.has(one));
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

/** The words of a thing that stays, for the refusal an agent gets: enough to know them by. */
export const beginning = (text: string, most = 4000): string => (text.length > most ? `${text.slice(0, most)}\n… (${text.length - most} more characters: read has them)` : text);

/** Why an agent's change of a thing with something to lose was refused: its `rev` (or `version`: `by`) is another by then, or the call named none (`named`). */
export const whyNot = (what: string, named: unknown, by: "rev" | "version" = "rev"): string => (named === undefined ? `${what} may have changed since you read it, and this call has no ${by}.` : `${what} isn't as you read it: somebody has changed it since.`);
/** The same, with what there is now and its rev, so the agent can go on without another read. */
export const notAsRead = (what: string, named: unknown, now: string, text: string): string => `${whyNot(what, named)} It has rev ${now} now, and says:\n\n${beginning(text)}`;

/**
 * Whether an agent's change of a thing may go: nothing can be lost there (no `text`, nor `more` than that), or `rev` is the
 * one it has, so it was read as it is. Or its words are there already: its own call, sent again after its answer was lost.
 * `kept`: those words as the app would keep them, not as they were sent (it may trim them).
 */
export const mayGo = (there: { text: string; rev: string; more?: boolean }, rev: unknown, kept?: string): boolean => (!there.text && !there.more) || there.text === kept || there.rev === rev;

/** One thing an agent's call would have changed unread: `what` it is, the rev the call `named` for it, the one it has `now`, and its words. */
export type Unread = { what: string; named: unknown; now: string; text: string };
/** Why a call was refused that changes several: none of it is done. The first ones with their words, the rest by their revs alone. */
export function notDone(all: readonly Unread[]): string {
  const shown = all.slice(0, 5);
  const said = shown.map(({ what, named, now, text }) => `${whyNot(what, named)} It has rev ${now} now${text ? `, and says:\n\n${beginning(text, Math.floor(4000 / shown.length))}` : "."}`);
  const rest = all.slice(5, 55).map(({ what, now }) => `${what} (rev ${now})`);
  const more = all.length - shown.length - rest.length;
  return `Nothing was done. ${[...said, ...(rest.length ? [`The same goes for ${rest.join(", ")}${more ? ` and ${more} more` : ""}: read them first.`] : [])].join("\n\n")}`;
}
