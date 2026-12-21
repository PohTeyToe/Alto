// The installed app's sign-in hand-off page's one script (workers/dashboard/handoff.ts HANDOFF_SCRIPT): Copy puts the
// code on the clipboard, and the page checks whether Safari finished as it comes back (iOS freezes a Home Screen app's
// timers while it is away), every two seconds while shown, and on Check now. Built with the landing page.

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

let checking = false;
async function check(asked = false) {
  if (checking) return;
  checking = true;
  try {
    const res = await fetch("/api/auth/handoff/status", { cache: "no-store", credentials: "same-origin" });
    const { state } = (await res.json()) as { state?: string };
    if (state === "ready" || state === "ended") return location.replace("/api/auth/handoff");
    if (asked) say("Not yet: paste the code in Safari and sign in there first.");
  } catch {
    if (asked) say("Couldn't check. Try again in a moment.");
  } finally {
    checking = false;
  }
}

document.getElementById("check")?.addEventListener("click", () => void check(true));
addEventListener("pageshow", () => void check());
addEventListener("focus", () => void check());
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void check());
setInterval(() => document.visibilityState === "visible" && void check(), 2000);
