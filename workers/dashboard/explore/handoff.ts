// The installed app's sign-in hand-off page's one script (workers/dashboard/handoff.ts HANDOFF_SCRIPT), built with the
// landing page: Copy puts the code on the clipboard; the page checks whether Safari finished as the shell does
// (resumeHandoff: now and as the page comes back), every two seconds while shown, and on Check now.
import { checkHandoff, resumeHandoff } from "../src/lib/sign-in";

resumeHandoff();

const status = document.getElementById("status");
const say = (text: string) => status && (status.textContent = text);

document.getElementById("copy")?.addEventListener("click", async (e) => {
  const button = e.currentTarget as HTMLButtonElement;
  try {
    await navigator.clipboard.writeText(document.getElementById("pin")?.textContent?.trim() ?? "");
    button.textContent = "Copied";
  } catch {
    button.textContent = "Select the code to copy it";
  }
});

document.getElementById("check")?.addEventListener("click", async () => {
  const state = await checkHandoff();
  if (state === "waiting") say("Not yet: paste the code in Safari and sign in there first.");
  else if (state === undefined) say("Couldn't check. Try again in a moment.");
});
setInterval(() => document.visibilityState === "visible" && void checkHandoff(), 2000);
