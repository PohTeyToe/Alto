// What an app keeps in this browser for one person (alto-ui/kept), as what they said to its assistant: whoever uses the
// browser after them never gets it. It is under who they are to the app, by the app's token: the host that says so and
// their id there. As the app opens, what is here of anybody else of that host goes, and so does the person's as they sign
// out, in each page of the app that is open then (alto:signing-out). An app that isn't open doesn't hear of that: what it
// has stays on the device, where no page shows it, until it opens for the next person.
//
// Until it is known who they are, it is kept for as long as the page is there: after a first token that failed, asked for
// again until one comes, and after a sign-out that led nowhere, or was the same person's way back (alto:signed-in). Then it
// goes where theirs is. A page that somebody else signs in to is started again by Alto.
import { backend, CloudError } from "@alto-os/sdk";
import { forget, keep, kept } from "./kept";

export type Own = {
  kept<T>(key: string): T | undefined;
  /** As alto-ui/kept's. */
  keep(key: string, value: unknown, now?: "now"): void;
  /** Calls `fn` as the person signs out: nothing of theirs is kept any more, and what the page shows of it is to go. */
  onLeft(fn: () => void): () => void;
  /**
   * Calls `fn` once it is known who they are after all, with what was kept in the page meanwhile, by its key: `kept` then
   * answers what they had from before, for `fn` to keep both. What it keeps nothing under takes the place of that.
   */
  onKnown(fn: (meanwhile: ReadonlyMap<string, unknown>) => void): () => void;
};

const OWN = "own ";
/** Whose it is while nobody is signed in: somebody of their own. */
const NOBODY = `${OWN}nobody `;
/** From before it was kept by person: nobody knows whose it is, so nobody gets it. None is left after January 27, 2027 (kept.ts KEEP_DAYS). */
const OLD = /^((pages|registry|baseline)\.chat\.|(text|links|visit|blueprints:ask|bakeoff:new-run|codestorage:edit):|unsent$)/;
/** How long after a token that failed the next is asked for: twice as long each time, up to the second. */
const AGAIN_MS = [1000, 30_000] as const;

async function open(): Promise<Own> {
  forget((key) => OLD.test(key));
  /** Where theirs is, once it is known who they are, and whether they are signed in. */
  let place: string | undefined;
  let out = false;
  const at = () => (out ? undefined : place);
  let here = new Map<string, unknown>();
  const left = new Set<() => void>();
  const known = new Set<(meanwhile: ReadonlyMap<string, unknown>) => void>();
  /** The keys that `known` keeps something under, while it hears. */
  let settling: Set<string> | undefined;
  const settle = () => {
    const meanwhile = here;
    here = new Map();
    const both = (settling = new Set<string>());
    for (const fn of known) fn(meanwhile);
    settling = undefined;
    for (const [key, value] of meanwhile) if (!both.has(key)) keep(at()! + key, value);
  };
  const ask = async (wait: number = AGAIN_MS[0]) => {
    try {
      const { token } = await backend.token();
      // Asked for before they signed out: it says who they were.
      if (out) return;
      const { iss, sub } = JSON.parse(atob(token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/"))) as { iss: string; sub: string };
      const theirs = (place = `${OWN}${iss} ${sub} `);
      forget((key) => key.startsWith(NOBODY) || (key.startsWith(`${OWN}${iss} `) && !key.startsWith(theirs)));
      settle();
    } catch (e) {
      if (out) return;
      if (e instanceof CloudError && e.status === 401) {
        place = NOBODY;
        forget((key) => key.startsWith(OWN) && !key.startsWith(NOBODY));
        return settle();
      }
      // With these Alto has asked the person to sign in there, and would each time.
      if (e instanceof CloudError && (e.code === "login_required" || e.code === "consent_required")) return;
      setTimeout(() => !out && !place && void ask(Math.min(wait * 2, AGAIN_MS[1])), wait);
    }
  };
  addEventListener("message", (e: MessageEvent<{ type?: unknown } | null>) => {
    if (e.source !== window.parent) return;
    if (e.data?.type === "alto:signing-out") {
      out = true;
      here.clear();
      forget((key) => key.startsWith(OWN));
      for (const fn of left) fn();
    } else if (e.data?.type === "alto:signed-in" && out) {
      out = false;
      if (place) settle();
      else void ask();
    }
  });
  await ask();
  return {
    kept: <T>(key: string) => (at() ? kept<T>(at() + key) : (here.get(key) as T | undefined)),
    keep: (key, value, now) => {
      settling?.add(key);
      if (at()) keep(at() + key, value, now);
      else here.set(key, value);
    },
    onLeft: (fn) => (left.add(fn), () => void left.delete(fn)),
    onKnown: (fn) => (known.add(fn), () => void known.delete(fn)),
  };
}

let asked: Promise<Own> | undefined;
/** The person's own, once it is known who they are. A page is one person's: Alto starts it again for another. */
export const ownKept = (): Promise<Own> => (asked ??= open());
