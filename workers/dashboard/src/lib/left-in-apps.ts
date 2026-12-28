// What a person left in the apps of this device, as they sign out. An open app hears of the sign-out and clears its own
// (alto-ui/own-kept); one that is closed can't, so Alto erases it there, on the app's erase page, with no app opened.
// Before that, what an open app is still sending to its file goes first: it would be lost with the sign-in.
import { listApps } from "./apps";
import { lastWord, unsentIn } from "./build-moves";
import { signOut } from "./cloud";
import { askSure } from "./delete-question";
import { eraseOwn, openFrames } from "./sandbox";
import { sayWhile } from "./say";

/** Pages at once: each is a site of its own to load, beside the page the person sees. */
const AT_ONCE = 3;
/** Erases what the apps that ran here keep for a person alone, up to `before`. One that can't be reached now does it as it opens. */
export async function forgetInApps(before: number): Promise<void> {
  const apps = (await listApps()).filter((app) => app.sandbox);
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let app = apps.shift(); app; app = apps.shift()) await eraseOwn(app, before).catch(() => {});
    }),
  );
}

/** How long what is on its way may take before the person is asked. */
const SAVE_MS = 8_000;
let leaving = false;
/** Signs out, as the person pressed. What an open app has not saved yet is waited for, and they are asked before it is lost. */
export async function signOutOnceSaved(): Promise<void> {
  if (leaving) return;
  leaving = true;
  try {
    const frames = () => [...openFrames().values()].flatMap((its) => [...its]);
    await lastWord(frames());
    if (await unsentIn(frames())) {
      let stopped = false;
      const until = Date.now() + SAVE_MS;
      const said = sayWhile("Saving your last changes before you sign out", () => (stopped = true));
      let unsent = true;
      while (!stopped && unsent && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 500));
        unsent = await unsentIn(frames());
      }
      said();
      if (stopped) return;
      if (unsent && !(await askSure({ title: "Sign out without saving?", text: "Your last changes in an open app aren't saved yet. If you sign out now, they're lost.", action: "Sign out" }))) return;
    }
    signOut();
  } finally {
    leaving = false;
  }
}
