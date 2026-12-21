// Starting the Alto Cloud sign-in, shared by the shell and the landing page (explore/), so it imports nothing.

export const RETURN_HASH = "alto:return-hash";

/**
 * Leaves this page, once: Safari starts a navigation for each tap, so a second tap while the first is on its way (a
 * double tap, or one more while accounts redirects back) started a second sign-in, which cut off the first after it
 * had signed in. Taps count again when the page comes back (Back, from the back-forward cache) or the way out was
 * stopped.
 */
let leaving = false;
addEventListener("pageshow", () => (leaving = false));
export function leave(url: string) {
  if (leaving) return;
  leaving = true;
  setTimeout(() => (leaving = false), 10_000);
  location.assign(url);
}

/** Starts the Alto Cloud sign-in (assistant-ui accounts); comes back to `path` (the #fragment survives in sessionStorage). */
export function signIn(path = location.pathname + location.search + location.hash) {
  const url = new URL(path, location.origin);
  try {
    if (url.hash) sessionStorage.setItem(RETURN_HASH, JSON.stringify({ path: url.pathname + url.search, hash: url.hash }));
  } catch {
    /* storage blocked: the fragment is lost */
  }
  leave(`${ownJar() ? "/api/auth/handoff/start" : "/api/auth/login"}?return=${encodeURIComponent(url.pathname + url.search)}`);
}

/**
 * An installed app with cookies of its own, apart from the browser's, where a sign-in finds no Google session: Safari's
 * (any Home Screen web app on iPhone and iPad, and a Mac's Dock web apps). It signs in through Safari instead
 * (workers/dashboard/handoff.ts). Chrome's installed apps share the browser's cookies, and a tab is the browser.
 */
function ownJar(): boolean {
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ua = navigator.userAgent;
  return standalone && /AppleWebKit\//.test(ua) && !/(Chrome|Chromium|Edg)\//.test(ua);
}

/**
 * Finishes an installed app's sign-in through Safari (workers/dashboard/handoff.ts) wherever the app is when it comes
 * back: iOS often starts a Home Screen app over at its start page, so the hand-off's own page may be gone. Its cookie
 * marks one pending (the hand-off itself is in an HttpOnly one); when Safari finished it, the app goes to take it.
 * Checks now, and each time the page is shown again.
 */
export function resumeHandoff() {
  const check = async () => {
    if (!/(^|;\s*)(__Host-)?alto\.handoff\.pending=1/.test(document.cookie)) return;
    try {
      const res = await fetch("/api/auth/handoff/status", { cache: "no-store", credentials: "same-origin" });
      if (((await res.json()) as { state?: string }).state === "ready") leave("/api/auth/handoff");
    } catch {
      /* offline: the next return checks again */
    }
  };
  void check();
  addEventListener("pageshow", () => void check());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void check());
}

/** After sign-in: puts back the #fragment the redirect dropped (a share link's key). */
export function restoreReturnHash() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RETURN_HASH) ?? "null") as { path: string; hash: string } | null;
    sessionStorage.removeItem(RETURN_HASH);
    if (saved && saved.path === location.pathname + location.search && !location.hash) {
      history.replaceState(history.state, "", saved.path + saved.hash);
    }
  } catch {
    /* nothing saved */
  }
}
