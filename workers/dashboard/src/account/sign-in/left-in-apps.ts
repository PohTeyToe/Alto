// What a person left in the apps of this device, as they sign out. An open app hears of the sign-out and clears its own
// (alto-ui/own-kept); one that is closed can't, so Alto erases it there, on the app's erase page, with no app opened.
// Before that, what an open app is still sending to its file goes first: it would be lost with the sign-in.
import { listApps } from "../../apps/records/store";
import { lastWord, saysUnsaved, unsentIn } from "../../apps/updates/build-moves";
import { liveFileTitle } from "../../files/livefile/names";
import { personNow } from "../session";
import { signOut, THIS_WINDOW, UNSAVED_ASK, WINDOW_LOCK } from "./sign-out";
import { unsentOf, unsentOfLeaverGone } from "../../files/drafts/local-drafts";
import { askSure } from "../../files/trash/delete-question";
import { eraseOwn, openFrames } from "../../runtime/sandbox/erase";
import { sayWhile } from "../../shell/panels/say";
import { noteSigningOut } from "./signing-out";

/** Pages at once: each is a site of its own to load, beside the page the person sees. */
const AT_ONCE = 3;
/**
 * Erases what the apps that ran here (`only`: these of them) keep for a person alone, up to `before`. The ids of those that
 * couldn't be reached. `user`: who signed out, where it is still theirs to lose: what the pages of their files kept here that
 * the files don't have goes too, in every app (files/drafts/local-drafts.ts unsentOfLeaverGone).
 */
export async function forgetInApps(before: number, only?: readonly string[], user?: string): Promise<string[]> {
  const apps = (await listApps()).filter((app) => app.sandbox && (!only || only.includes(app.id)));
  const missed: string[] = user ? await unsentOfLeaverGone(user, before).catch(() => apps.map((app) => app.id)) : [];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let app = apps.shift(); app; app = apps.shift()) {
        const { id } = app;
        await eraseOwn(app, before).catch(() => missed.push(id));
      }
    }),
  );
  return [...new Set(missed)];
}

const frames = () => [...openFrames().values()].flatMap((its) => [...its]);
/** Whether an app open in this window has something no host has: what its page sent that wasn't taken yet, or what it holds back itself and says so. */
export const owedHere = async (): Promise<boolean> => (await Promise.all([unsentIn(frames()), saysUnsaved(frames())])).some(Boolean);

/** How long the other windows have to answer. One that is asleep says nothing: what its pages had, they kept as they were hidden (unsentOf finds it). */
const OTHERS_MS = 1_500;
/** Whether an app open in another window of this browser has: each is asked (sign-out.ts answerUnsaved). */
async function owedElsewhere(): Promise<boolean> {
  if (typeof BroadcastChannel !== "function" || !navigator.locks?.query) return false;
  const others = ((await navigator.locks.query()).held ?? []).filter((lock) => lock.name === WINDOW_LOCK).length - 1;
  if (others <= 0) return false;
  const ask = crypto.randomUUID();
  const channel = new BroadcastChannel(UNSAVED_ASK);
  try {
    return await new Promise<boolean>((done) => {
      let heard = 0;
      const timer = setTimeout(() => done(false), OTHERS_MS);
      channel.onmessage = (e: MessageEvent<{ answer?: unknown; unsaved?: unknown }>) => {
        if (e.data?.answer !== ask) return;
        if (e.data.unsaved === true) return void (clearTimeout(timer), done(true));
        if (++heard >= others) (clearTimeout(timer), done(false));
      };
      channel.postMessage({ ask, from: THIS_WINDOW });
    });
  } finally {
    channel.close();
  }
}

/** How long what is on its way may take before the person is asked. */
const SAVE_MS = 8_000;
/** How long they have to answer. Nobody who walked away stays signed in, nor does an app keep them so. */
const ANSWER_MS = 20_000;
let leaving = false;
/**
 * Signs out, as the person pressed. What an open app has not saved yet is waited for, and they are asked before it is lost.
 * From the press on it has an end, which every tab goes by, and a tab that closes meanwhile makes it now.
 * Only Cancel keeps them signed in.
 */
export async function signOutOnceSaved(): Promise<void> {
  const user = personNow();
  if (leaving) return;
  if (!user) return signOut();
  leaving = true;
  const closes = () => noteSigningOut({ user, by: Date.now() });
  window.addEventListener("pagehide", closes);
  try {
    // Apps that don't answer take some seconds of their own.
    noteSigningOut({ user, by: Date.now() + SAVE_MS + ANSWER_MS });
    await lastWord(frames());
    // In this window, or in another of this browser.
    const owed = async () => (await Promise.all([owedHere(), owedElsewhere()])).some(Boolean);
    if (await owed()) {
      let stopped = false;
      const until = Date.now() + SAVE_MS;
      const said = sayWhile("Saving your last changes before you sign out", () => (stopped = true));
      let unsent = true;
      while (!stopped && unsent && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 500));
        unsent = await owed();
      }
      said();
      if (!stopped && unsent) {
        const by = Date.now() + ANSWER_MS;
        noteSigningOut({ user, by });
        stopped = !(await askSure({ title: "Sign out without saving?", text: "Your last changes in an open app aren't saved yet. If you sign out now, they're lost.", by, action: "Sign out", goesOn: true }));
      }
      if (stopped) return noteSigningOut(undefined);
    }
    // And what a page that is closed left on this device of a file of theirs: it goes with the sign-out, so they hear of it first.
    const { kept, unknown } = await unsentOf(user);
    if (kept.length || unknown.length) {
      const apps = await listApps();
      const named = (files: typeof kept) => {
        const names = files.map((g) => `“${liveFileTitle(g, apps.find((a) => a.id === g.app))}”`);
        return names.length === 1 ? names[0]! : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more files`;
      };
      const it = (files: typeof kept) => (files.length === 1 ? "it" : "them");
      const by = Date.now() + ANSWER_MS;
      noteSigningOut({ user, by });
      // Known to have something, and not known (the check got no answer, as with no network): each said as what it is.
      const has = kept.length ? `Your last changes to ${named(kept)} may not be saved: they are on this device only. If you sign out now, they're gone. To save them, cancel and open ${it(kept)} while you're connected.` : "";
      const may = unknown.length ? `Alto couldn't check ${named(unknown)} for changes that are on this device only. If there are any and you sign out now, they're gone. To be sure, cancel, connect and open ${it(unknown)}.` : "";
      const go = await askSure({ title: kept.length ? "Sign out without saving?" : "Sign out without checking?", text: [has, may].filter(Boolean).join(" "), by, action: "Sign out", goesOn: true });
      if (!go) return noteSigningOut(undefined);
    }
    signOut();
  } finally {
    window.removeEventListener("pagehide", closes);
    leaving = false;
  }
}
