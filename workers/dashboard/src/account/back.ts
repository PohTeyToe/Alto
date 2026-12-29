// What a page of Alto's does first, as it starts: the ways back into this tab from a page that isn't this one. Alto's
// window (main.tsx) and an app by itself (mini/main.tsx) both start with it, so a new way back is in both.
import { resumeHandoff } from "./sign-in/sign-in";
import { backFromSignIn } from "./sign-in/sign-in-problem";

export function backInTab(): void {
  // Back from a sign-in, the #fragment the redirect dropped (a link's key, #k=…) comes back before any page reads it.
  // One that failed is said, with Sign in.
  backFromSignIn();
  // An installed app back from signing in through Safari, which iOS started over here, goes back to paste its code (handoff.ts).
  resumeHandoff();
  // Back from the page a key was typed on (key-ask.ts): what it left in this tab is taken at once, by whatever page this
  // is, and thrown away where nobody asked for it. Loaded only then.
  let left = false;
  try {
    left = Object.keys(sessionStorage).some((name) => name.startsWith("alto:key-"));
  } catch {
    // No storage here: nothing was left.
  }
  if (left) void import("./key-ask").then((m) => m.keyBack());
}
