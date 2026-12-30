// What Chat keeps for the person in this browser and nobody else (alto-ui/own-kept): the words not sent yet, and what goes
// with them. There from Chat's start on (main.tsx).
//
// The words in the box under an agent's conversation are nowhere else: whatever changes them does it here, and every box of
// that conversation shows what is here, in this window and in the others.
import type { Own } from "alto-ui/own-kept";
import { useCallback, useSyncExternalStore } from "react";

export let mine!: Own;
export const mineIs = (own: Own) => void (mine = own);

const boxes = new Set<() => void>();
/** The boxes look again: something in them changed, or it is known anew whose they are. */
export const look = () => boxes.forEach((again) => again());
// Another window wrote.
addEventListener("storage", look);
const listen = (again: () => void) => (boxes.add(again), () => void boxes.delete(again));

/** How often somebody signed out while the page is open: what was under way for them is nobody's after that. */
let leavings = 0;
export const leaves = () => (leavings++, going.clear(), look());

/** Whose words go off with a new agent in their conversation, once the person says yes. */
const going = new Set<string>();

/** What is in the box of an agent's conversation, and what may be done with it from wherever, also once the box is closed. */
export function boxOf(host: string, thread: string) {
  const key = `agent:${host} ${thread}`;
  const read = () => mine.kept<string>(key) ?? "";
  const write = (words: string) => (mine.keep(key, words || undefined), look());
  return {
    key,
    read,
    write,
    /** `words` are the agent's now: what was written after them stays. */
    sent(words: string) {
      const now = read().trimStart();
      if (now.startsWith(words)) write(now.slice(words.length).trimStart());
    },
    /** Takes the words out to send them. The answer puts them back, before what was written since: they couldn't be sent. */
    take(): { words: string; back: () => void } {
      const words = read().trim();
      const then = leavings;
      write("");
      return { words, back: () => void (then === leavings && write([words, read()].filter((one) => one.trim()).join("\n\n"))) };
    },
    isGoing: () => going.has(key),
    goes: (on: boolean) => (on ? going.add(key) : going.delete(key), look()),
  };
}
/** That box, as it is now. */
export function useBoxOf(host: string, thread: string) {
  const box = useCallback(() => boxOf(host, thread), [host, thread])();
  return { ...box, text: useSyncExternalStore(listen, box.read), going: useSyncExternalStore(listen, box.isGoing) };
}

// For an hour on December 29, 2026, the words to an agent were in the tab's own storage: gone with the tabs open then. This can go Jan 29, 2027.
try {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith("draft ")) sessionStorage.removeItem(key);
} catch {
  // Not allowed: nothing is there.
}
