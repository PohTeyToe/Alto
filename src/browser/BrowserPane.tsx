import { useEffect, useRef, useState, type FormEvent } from "react";
import { getTabs, setTabInfo } from "../lib/tabs";
import { OPEN_GRAIN } from "../lib/sandbox";
import { forwardPinch } from "../canvas/pinch";
import { desktop, newBrowserId, type BrowserState } from "../terminal/bridge";
import "./browser.css";

/**
 * The built-in Browser: a toolbar here, the page in a native view main lays
 * over this pane's content box (apps/desktop/main.cjs). Only inside appOS
 * Desktop. Native views don't take CSS transforms, so:
 *
 * - Live: the pane's on-screen rect (after the canvas's scale) becomes the
 *   view's bounds, and the canvas zoom its zoom factor, followed every frame.
 * - Otherwise a still: another tab, an unfocused canvas window, a window
 *   pushed up under the header, under 25% zoom, or a menu or dialog open (native
 *   views draw above the page). The pane shows a snapshot taken as the live
 *   view hid.
 *
 * Closing the tab or window ends the page; a reload or layout switch
 * reattaches.
 */

const START_URL = "https://www.google.com/";
const MIN_LIVE_ZOOM = 0.25;
const saveKey = (id: string) => `appos:browser:${id}`;

/** URLs for Browser windows a page opened, until their pane opens them. */
const pending = new Map<string, string>();

// A page opened a window (target=_blank, window.open): a new Browser.
desktop()?.browser?.onNewWindow((url) => {
  const id = newBrowserId();
  pending.set(id, url);
  window.dispatchEvent(new CustomEvent(OPEN_GRAIN, { detail: id }));
});

function savedUrl(id: string): string | null {
  try {
    return localStorage.getItem(saveKey(id));
  } catch {
    return null;
  }
}

function saveUrl(id: string, url: string | null) {
  try {
    if (url) localStorage.setItem(saveKey(id), url);
    else localStorage.removeItem(saveKey(id));
  } catch {
    // Not remembered; the page still works.
  }
}

/** Something in the shell that must draw over the page. */
const overlayOpen = () => !!document.querySelector('[role="menu"], dialog[open], .menu, .canvas-launcher-backdrop');

export function BrowserPane({ id, active, windowed }: { id: string; active: boolean; windowed?: boolean }) {
  const view = useRef<HTMLDivElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<BrowserState | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [still, setStill] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const windowedRef = useRef(!!windowed);
  windowedRef.current = !!windowed;

  const title = state?.title || hostOf(state?.url) || "Browser";
  useEffect(() => {
    setTabInfo(id, {
      name: title,
      icon: "/icons/browser.svg",
      appKey: "browser",
      origin: location.origin,
      publisher: "appOS",
      title: `${title}\n${state?.url ?? ""}`,
    });
  }, [id, title, state?.url]);

  // Open (or reattach to) the page, and follow its state.
  useEffect(() => {
    const bridge = desktop()?.browser;
    if (!bridge) {
      setError("Browser needs the appOS desktop app.");
      return;
    }
    let disposed = false;
    const off = bridge.onState((bid, s) => {
      if (bid !== id) return;
      setState(s);
      if (s.url && s.url !== "about:blank") saveUrl(id, s.url);
    });
    const url = pending.get(id) ?? savedUrl(id) ?? START_URL;
    // Remembered, so a remount (reload, layout switch) opens the same page.
    saveUrl(id, url);
    pending.delete(id);
    bridge.open(id, url).then(
      (s) => {
        if (!disposed) setState(s);
      },
      (e: Error) => setError(e.message),
    );
    return () => {
      disposed = true;
      off();
      bridge.place(id, { visible: false });
      // Unmounted because its tab or window closed (not a layout switch or
      // reload): end the page.
      if (!getTabs().includes(id)) {
        bridge.close(id);
        saveUrl(id, null);
      }
    };
  }, [id]);

  // Place the live view over the content box every frame while it can be
  // live; take a still when it stops.
  useEffect(() => {
    const bridge = desktop()?.browser;
    const el = view.current;
    if (!bridge || !el) return;
    let raf = 0;
    let last = "";
    let isLive = false;
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      raf = requestAnimationFrame(tick);
      const r = el.getBoundingClientRect();
      const zoom = el.offsetWidth ? r.width / el.offsetWidth : 1;
      const main = el.closest(".main")?.getBoundingClientRect();
      // The OS window clips a view that runs off its sides or bottom; only
      // the header above the main area must stay uncovered.
      const inside =
        !!main && r.top >= main.top - 1 && r.left < main.right && r.right > main.left && r.top < main.bottom;
      const can =
        activeRef.current &&
        r.width > 20 &&
        r.height > 20 &&
        zoom >= MIN_LIVE_ZOOM &&
        inside &&
        el.checkVisibility({ visibilityProperty: true }) &&
        !overlayOpen();
      if (can) {
        const key = [r.left, r.top, r.width, r.height, zoom].map((v) => v.toFixed(2)).join();
        if (key !== last || !isLive) {
          const focus = !isLive && document.activeElement !== address.current;
          bridge.place(id, { visible: true, x: r.left, y: r.top, width: r.width, height: r.height, zoom, focus, pinch: windowedRef.current });
          last = key;
        }
        if (!isLive) {
          isLive = true;
          setLive(true);
        }
      } else if (isLive) {
        isLive = false;
        last = "";
        // Keep the live view until the still is ready, so nothing flashes.
        void bridge.snapshot(id).then((png) => {
          if (png) setStill(png);
          if (!isLive) bridge.place(id, { visible: false, pinch: windowedRef.current });
          if (!stopped) setLive(false);
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
  }, [id]);

  // In the canvas, a pinch over the page zooms the canvas (main maps it to
  // this page's coordinates; src/canvas/pinch.ts).
  useEffect(() => {
    if (!windowed) return;
    return desktop()?.browser?.onPinch?.((bid, p) => {
      if (bid !== id || !Number.isFinite(p?.clientX) || !Number.isFinite(p?.clientY) || !Number.isFinite(p?.deltaY)) return;
      forwardPinch({ clientX: p.clientX, clientY: p.clientY, deltaY: p.deltaY, deltaMode: p.deltaMode });
    });
  }, [id, windowed]);

  const go = (action: "back" | "forward" | "reload" | "stop") => desktop()?.browser?.go(id, action);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = typed ?? "";
    if (!input.trim()) return;
    desktop()?.browser?.navigate(id, input);
    setTyped(null);
    address.current?.blur();
  };

  return (
    <div
      className={`app-pane browser-pane${active ? " active" : ""}${windowed ? " windowed" : ""}`}
      data-app-id={id}
      inert={!active && !windowed}
    >
      <form className="browser-bar" onSubmit={submit}>
        <button type="button" className="ghost" aria-label="Back" disabled={!state?.canGoBack} onClick={() => go("back")}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
            <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="ghost" aria-label="Forward" disabled={!state?.canGoForward} onClick={() => go("forward")}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
            <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          type="button"
          className="ghost"
          aria-label={state?.loading ? "Stop" : "Reload"}
          onClick={() => go(state?.loading ? "stop" : "reload")}
        >
          {state?.loading ? (
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
              <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
              <path d="M12.5 8a4.5 4.5 0 1 1-1.3-3.2M12.5 3v2.6H9.9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
        <input
          ref={address}
          className="browser-address"
          aria-label="Address"
          placeholder="Search or enter address"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={typed ?? displayUrl(state?.url)}
          onChange={(e) => setTyped(e.target.value)}
          onFocus={(e) => {
            setTyped(state?.url && state.url !== "about:blank" ? state.url : "");
            requestAnimationFrame(() => e.target.select());
          }}
          onBlur={() => setTyped(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
      </form>
      <div className="browser-view" ref={view} data-live={live || undefined}>
        {error ? (
          <div className="app-message" role="alert">
            <h2>Browser can't open</h2>
            <p>{error}</p>
          </div>
        ) : !live && still ? (
          <img className="browser-still" src={still} alt="" draggable={false} />
        ) : !live ? (
          <div className="browser-placeholder">{title}</div>
        ) : null}
      </div>
    </div>
  );
}

function hostOf(url?: string): string {
  try {
    return url && url !== "about:blank" ? new URL(url).host : "";
  } catch {
    return "";
  }
}

function displayUrl(url?: string): string {
  if (!url || url === "about:blank") return "";
  return url;
}
