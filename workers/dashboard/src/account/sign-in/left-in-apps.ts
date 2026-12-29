// What a person left in the apps of this device, as they sign out. An open app hears of the sign-out and clears its own
// (alto-ui/own-kept); one that is closed can't, so Alto erases it there, on the app's erase page, with no app opened.
// Before that, what an open app is still sending to its file goes first: it would be lost with the sign-in.
import { listApps } from "../../apps/records/store";
import { lastWord, saysUnsaved, unsentIn } from "../../apps/updates/build-moves";
import { liveFileTitle } from "../../files/livefile/names";
import { personNow } from "../session";
import { signOut } from "./sign-out";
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
  const missed: string[] = user ? await import("../../files/drafts/local-drafts").then((m) => m.unsentOfLeaverGone(user, before)).catch(() => apps.map((app) => app.id)) : [];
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
    const frames = () => [...openFrames().values()].flatMap((its) => [...its]);
    await lastWord(frames());
    // What a page sent that no host has yet, or what its app holds back itself and says so.
    const owed = async () => (await Promise.all([unsentIn(frames()), saysUnsaved(frames())])).some(Boolean);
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
    const kept = await import("../../files/drafts/local-drafts").then((m) => m.unsentOf(user)).catch(() => []);
    if (kept.length) {
      const apps = await listApps();
      const names = kept.map((g) => `“${liveFileTitle(g, apps.find((a) => a.id === g.app))}”`);
      const which = names.length === 1 ? names[0]! : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more files`;
      const by = Date.now() + ANSWER_MS;
      noteSigningOut({ user, by });
      const go = await askSure({ title: "Sign out without saving?", text: `Your last changes to ${which} may not be saved: they are on this device only. If you sign out now, they're gone. To save them, cancel and open ${names.length === 1 ? "it" : "them"} while you're connected.`, by, action: "Sign out", goesOn: true });
      if (!go) return noteSigningOut(undefined);
    }
    signOut();
  } finally {
    window.removeEventListener("pagehide", closes);
    leaving = false;
  }
}
