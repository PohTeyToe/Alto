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
