// Letting go of an app for a moment, in every tab and window of this browser. An app that moves to another DID
// (did-moves.ts) runs on another origin after, and its old copy hands its data over only while no page of it is open
// (workers/sandbox/src/carry.ts). A person who keeps an app open all day would never move, so each frame of it says
// here how it goes and comes back: a tab's pane (AppView), a page another app shows and a widget on Home (sandbox.ts).
//
//   freeEverywhere(app)   the tab that is to move it asks: is each frame of it one nobody would miss? A frame is, once
//                         nothing in it waits (build-moves.ts, in-use.ts) and nobody looks at it, or nobody touched it
//                         for LOOKED_MS. A frame that says no, or that nothing here knows, holds the move.
//   letGo(app)            they all go; each comes back on its own page, as the app then is, once the move lets its
//                         lock go (did-moves.ts moveLock), done or not.
import { blockedBy } from "./build-moves";
import { framesOf } from "./logs";

/** A frame of an app here, as it goes and comes back. */
export interface Held {
  appId: string;
  /** Whether it runs now: an app's pane may show an error, or be gone already. */
  running(): boolean;
  /** What build-moves.ts asks of it, or none for one that only shows a file (a widget). */
  use?: { frames: () => HTMLIFrameElement[]; working: () => boolean; looked: () => boolean };
  pause(): void;
  resume(): void;
}

/** One nobody looks at goes once what was typed last had this long to be saved. */
const AWAY_MS = 2000;
/** One on a screen goes only after nobody touched it for this long: someone may be reading it, or showing it. */
const LOOKED_MS = 10 * 60 * 1000;
/** How long the other tabs have to say a frame of theirs is needed: a page answers its shell within a second. */
const ASK_MS = 1500;

const held = new Set<Held>();

/** Names a frame here, until the answer is called. */
export function holds(frame: Held): () => void {
  held.add(frame);
  return () => void held.delete(frame);
}

const runningHere = (appId: string) => [...held].filter((h) => h.appId === appId && h.running());

async function freeHere(appId: string): Promise<boolean> {
  const mine = runningHere(appId);
  if (framesOf(appId) > mine.length) return false;
  const blocked = await Promise.all(mine.map((h) => h.use && blockedBy(h.use, h.use.looked() ? LOOKED_MS : AWAY_MS)));
  return blocked.every((why) => !why) && framesOf(appId) <= runningHere(appId).length;
}

function goHere(appId: string): void {
  const mine = runningHere(appId);
  if (!mine.length) return;
  for (const h of mine) h.pause();
  void import("./did-moves")
    .then(({ moveLock }) => navigator.locks.request(moveLock(appId), { mode: "shared" }, () => {}))
    .finally(() => {
      for (const h of mine) if (held.has(h)) h.resume();
    });
}

type Word = { ask: string } | { needed: string } | { go: string };
const words = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("alto-let-go");
words?.addEventListener("message", ({ data }: MessageEvent<Word>) => {
  if ("ask" in data) void freeHere(data.ask).then((free) => !free && words.postMessage({ needed: data.ask } satisfies Word));
  else if ("go" in data) goHere(data.go);
});

/** Whether no frame of the app, in any tab or window, is one somebody would miss. A tab that says nothing in time counts as free: if it isn't, the carry finds its page open and is tried again. */
export async function freeEverywhere(appId: string): Promise<boolean> {
  const others = new Promise<boolean>((resolve) => {
    if (!words) return resolve(true);
    const end = (free: boolean) => {
      clearTimeout(timer);
      words.removeEventListener("message", heard);
      resolve(free);
    };
    const heard = ({ data }: MessageEvent<Word>) => "needed" in data && data.needed === appId && end(false);
    const timer = setTimeout(() => end(true), ASK_MS);
    words.addEventListener("message", heard);
    words.postMessage({ ask: appId } satisfies Word);
  });
  return (await freeHere(appId)) && others;
}

/** Every frame of the app goes, in every tab and window, for the move whose lock the caller holds. Their pages end a moment later. */
export function letGo(appId: string): void {
  goHere(appId);
  words?.postMessage({ go: appId } satisfies Word);
}
