// What an app keeps in this browser for one person (alto-ui/kept), as what they said to its assistant: whoever uses the
// browser after them never gets it. It is under who they are to the app, by the app's token: the host that says so and
// their id there. Signed out it is under nobody, who is somebody of their own.
//
// The shell says each change of the account while the page is open, and what is kept follows (workers/dashboard/src/lib/cloud.ts
// onSignIn):
//   alto:signing-out  theirs goes, from the device and the page. What is written until the next word is only in the page.
//   alto:signed-in    somebody is there: they are asked for again, and get what the page has. Also after a sign-out that led
//                     nowhere. For another person than before, Alto starts the page again.
//   alto:signed-out   it is nobody's from now on. Where nobody signed out, and only the sign-in ended, it stays theirs.
// As the app opens, what is here of anybody else of that host goes, and nobody's once somebody is there. An app that isn't
// open as they sign out doesn't hear of it: what it has stays on the device, where no page shows it to anybody else, until
// it opens for the next person. While it isn't known who it is (no token came), it is kept for as long as the page is there.
import { backend, CloudError } from "@alto-os/sdk";
import { forget, keep, kept } from "./kept";

export type Own = {
  kept<T>(key: string): T | undefined;
  /** As alto-ui/kept's. */
  keep(key: string, value: unknown, now?: "now"): void;
  /** Calls `fn` as the person signs out: nothing of theirs is kept any more, and what the page shows of it is to go. */
  onLeft(fn: () => void): () => void;
  /**
   * Calls `fn` once it is somebody's else than before (they signed in, or a token came after all), with what the page kept
   * meanwhile, by its key: `kept` then answers what they had from before, for `fn` to keep both. What it keeps nothing
   * under takes the place of that.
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
  /** Where it is kept: a person's place or nobody's. None while they sign out, or while it isn't known who it is. */
  let at: string | undefined;
  let here = new Map<string, unknown>();
  /** The keys this page kept something under. */
  const touched = new Set<string>();
  const left = new Set<() => void>();
  const known = new Set<(meanwhile: ReadonlyMap<string, unknown>) => void>();
  /** The keys that `known` keeps something under, while it hears. */
  let settling: Set<string> | undefined;
  /** It is kept at `place` from now on, with what the page has from where it was before. */
  const settle = (place: string) => {
    if (place === at) return;
    const was = at;
    const meanwhile = was ? new Map([...touched].map((key) => [key, kept(was + key)])) : here;
    at = place;
    here = new Map();
    const both = (settling = new Set<string>());
    for (const fn of known) fn(meanwhile);
    settling = undefined;
    for (const [key, value] of meanwhile) if (!both.has(key)) keep(place + key, value);
  };
  /** Counts what the shell said: an answer asked for before is of another time. */
  let turn = 0;
  const ask = async (wait: number = AGAIN_MS[0]) => {
    const now = turn;
    try {
      const { token } = await backend.token();
      if (now !== turn) return;
      const { iss, sub } = JSON.parse(atob(token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/"))) as { iss: string; sub: string };
      const theirs = `${OWN}${iss} ${sub} `;
      settle(theirs);
      forget((key) => key.startsWith(NOBODY) || (key.startsWith(`${OWN}${iss} `) && !key.startsWith(theirs)));
    } catch (e) {
      if (now !== turn) return;
      if (e instanceof CloudError && e.status === 401) return settle(NOBODY);
      // With these Alto has asked the person to sign in there, and would each time.
      if (e instanceof CloudError && (e.code === "login_required" || e.code === "consent_required")) return;
      setTimeout(() => now === turn && void ask(Math.min(wait * 2, AGAIN_MS[1])), wait);
    }
  };
  addEventListener("message", (e: MessageEvent<{ type?: unknown } | null>) => {
    if (e.source !== window.parent) return;
    const said = e.data?.type;
    if (said !== "alto:signing-out" && said !== "alto:signed-in" && said !== "alto:signed-out") return;
    const theirs = !!at && at !== NOBODY;
    if (said === "alto:signing-out") {
      turn++;
      at = undefined;
      here.clear();
      forget((key) => key.startsWith(OWN) && !key.startsWith(NOBODY));
      for (const fn of left) fn();
    } else if (!theirs) {
      turn++;
      if (said === "alto:signed-in") void ask();
      else settle(NOBODY);
    }
  });
  await ask();
  return {
    kept: <T>(key: string) => (at ? kept<T>(at + key) : (here.get(key) as T | undefined)),
    keep: (key, value, now) => {
      settling?.add(key);
      touched.add(key);
      if (at) keep(at + key, value, now);
      else here.set(key, value);
    },
    onLeft: (fn) => (left.add(fn), () => void left.delete(fn)),
    onKnown: (fn) => (known.add(fn), () => void known.delete(fn)),
  };
}

let asked: Promise<Own> | undefined;
/** The person's own, once it is known who they are. A page is one person's: Alto starts it again for another. */
export const ownKept = (): Promise<Own> => (asked ??= open());
