// What an app keeps in this browser for one person (alto-ui/kept), as what they said to its assistant: whoever uses the
// browser after them never gets it. It is under who they are to the app, by the app's token: the host that says so and
// their id there. As the app opens, what is here of anybody else of that host goes, and so does the person's as they sign
// out, in each page of the app that is open then (alto:signing-out). An app that isn't open doesn't hear of that: what it
// has stays on the device, where no page shows it, until it opens for the next person.
import { backend } from "@alto-os/sdk";
import { forget, keep, kept } from "./kept";

export type Own = {
  kept<T>(key: string): T | undefined;
  /** As alto-ui/kept's. */
  keep(key: string, value: unknown, now?: "now"): void;
  /** Calls `fn` as the person signs out: nothing of theirs is kept any more, and what the page shows of it is to go. */
  onLeft(fn: () => void): void;
};

const OWN = "own ";
/** From before it was kept by person: nobody knows whose it is, so nobody gets it. None is left after January 27, 2027 (kept.ts KEEP_DAYS). */
const OLD = /^((pages|registry|baseline)\.chat\.|(text|links):|unsent$)/;

async function open(): Promise<Own> {
  forget((key) => OLD.test(key));
  /** Where theirs is. None signed out, or while nobody can say who it is: then it is kept for as long as the page is there. */
  let at: string | undefined;
  try {
    const { token } = await backend.token();
    const { iss, sub } = JSON.parse(atob(token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/"))) as { iss: string; sub: string };
    const theirs = (at = `${OWN}${iss} ${sub} `);
    forget((key) => key.startsWith(`${OWN}${iss} `) && !key.startsWith(theirs));
  } catch {
    // No token.
  }
  const here = new Map<string, unknown>();
  const left = new Set<() => void>();
  addEventListener("message", (e: MessageEvent<{ type?: unknown } | null>) => {
    if (e.source !== window.parent || e.data?.type !== "alto:signing-out") return;
    at = undefined;
    here.clear();
    forget((key) => key.startsWith(OWN));
    for (const fn of left) fn();
  });
  return {
    kept: <T>(key: string) => (at ? kept<T>(at + key) : (here.get(key) as T | undefined)),
    keep: (key, value, now) => (at ? keep(at + key, value, now) : void here.set(key, value)),
    onLeft: (fn) => void left.add(fn),
  };
}

let asked: Promise<Own> | undefined;
/** The person's own, once it is known who they are. A page is one person's: Alto starts it again for another. */
export const ownKept = (): Promise<Own> => (asked ??= open());
