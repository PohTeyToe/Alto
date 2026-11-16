import { sha256Hex, updateApp, type InstalledApp } from "./apps";

export const SANDBOX_FLAGS =
  "allow-scripts allow-same-origin allow-forms allow-popups";

/**
 * The origin an app runs on. Production would use `<key>.<sandbox-domain>`
 * (set VITE_APPOS_SANDBOX_ORIGIN to e.g. "https://{key}.sandbox.example").
 * On localhost each app gets `<key>.localhost:10032`. Elsewhere, such as the
 * tailnet, there is no wildcard host, so every app shares port 10032.
 */
export function sandboxOrigin(key: string): string {
  const template = import.meta.env.VITE_APPOS_SANDBOX_ORIGIN as
    | string
    | undefined;
  if (template) return template.replace("{key}", key);
  const { protocol, hostname } = location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return `http://${key}.localhost:10032`;
  }
  return `${protocol}//${hostname}:10032`;
}

/** True when the origin belongs to this app alone, so what it holds is ours. */
function isPrivateOrigin(origin: string, key: string) {
  return new URL(origin).hostname.split(".")[0] === key;
}

/** How an open reached the app. */
export type OpenPath =
  | "direct" // iframe pointed straight at the app; no boot page
  | "boot-cached" // boot page, bundle already in the sandbox
  | "boot-transfer"; // boot page, bundle sent over postMessage

export interface OpenTiming {
  ms: number;
  path: OpenPath;
}

export interface LaunchHandlers {
  onError: (message: string) => void;
  /** The app's own document has loaded; safe to show the frame. */
  onAppLoaded: (timing: OpenTiming) => void;
  /** The frame must be hidden again (a direct open fell back to booting). */
  onHide: () => void;
}

/** Show the frame anyway if the app never reports back. */
const REVEAL_TIMEOUT_MS = 8000;

let openStart: number | undefined;

/** Call when the user asks to open an app; the open is timed from here. */
export function markOpenStart() {
  openStart = performance.now();
  performance.mark("appos:open-start");
}

function takeOpenStart() {
  const start = openStart ?? performance.now();
  openStart = undefined;
  return start;
}

/**
 * Opens the app in `iframe`.
 *
 * If the app's private sandbox origin already holds this exact bundle, the
 * iframe goes straight to the app's URL and the service worker serves it.
 * Otherwise it loads the boot page, which skips the bundle transfer when the
 * stored hash matches. Either way the frame stays hidden until the app's own
 * document has loaded. Returns a cleanup function.
 */
export function launch(
  iframe: HTMLIFrameElement,
  app: InstalledApp,
  { onError, onAppLoaded, onHide }: LaunchHandlers,
): () => void {
  const origin = sandboxOrigin(app.key);
  const start = takeOpenStart();
  let disposed = false;
  let expectAppLoad = false;
  let path: OpenPath = "boot-cached";
  let revealed = false;
  let hash = app.hash;

  const reveal = () => {
    if (revealed || disposed) return;
    revealed = true;
    clearTimeout(timer);
    const ms = Math.round(performance.now() - start);
    performance.measure("appos:open", { start, end: performance.now() });
    console.info(`[appos] ${app.name} ready in ${ms} ms (${path})`);
    onAppLoaded({ ms, path });
  };
  let timer = setTimeout(reveal, REVEAL_TIMEOUT_MS);

  const boot = () => {
    expectAppLoad = false;
    path = "boot-cached";
    iframe.src = `${origin}/__appos/boot.html`;
  };

  const onLoad = () => {
    if (expectAppLoad) reveal();
  };
  const onMessage = async (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== iframe.contentWindow) {
      return;
    }
    const data = event.data as {
      type?: string;
      message?: string;
      hash?: string;
      primaryPath?: string;
    };
    const post = (msg: unknown, transfer: Transferable[] = []) =>
      iframe.contentWindow?.postMessage(msg, origin, transfer);

    switch (data?.type) {
      case "appos:ready":
        hash ??= await sha256Hex(app.bundle);
        if (disposed) return;
        post({ type: "appos:open", hash });
        break;
      case "appos:need-bundle": {
        path = "boot-transfer";
        // Copy, so the stored bundle is not detached by the transfer.
        const bundle = app.bundle.slice(0);
        post({ type: "appos:load", bundle, hash }, [bundle]);
        break;
      }
      case "appos:loaded":
        // The boot page is about to navigate to the app.
        expectAppLoad = true;
        if (data.hash && data.primaryPath) {
          void updateApp(app.id, {
            hash: data.hash,
            sandbox: { origin, hash: data.hash, primaryPath: data.primaryPath },
          });
        }
        break;
      case "appos:empty":
        // The direct URL found nothing stored; boot the long way. The empty
        // page may have been revealed already, so hide the frame again.
        if (revealed) {
          revealed = false;
          onHide();
          timer = setTimeout(reveal, REVEAL_TIMEOUT_MS);
        }
        void updateApp(app.id, { sandbox: undefined });
        boot();
        break;
      case "appos:error":
        onError(data.message ?? "Unknown error");
        reveal();
        break;
    }
  };
  window.addEventListener("message", onMessage);
  iframe.addEventListener("load", onLoad);
  iframe.setAttribute("sandbox", SANDBOX_FLAGS);

  const known = app.sandbox;
  if (
    known &&
    known.origin === origin &&
    known.hash === app.hash &&
    isPrivateOrigin(origin, app.key)
  ) {
    path = "direct";
    expectAppLoad = true;
    iframe.src = `${origin}${known.primaryPath}`;
  } else {
    boot();
  }

  return () => {
    disposed = true;
    clearTimeout(timer);
    window.removeEventListener("message", onMessage);
    iframe.removeEventListener("load", onLoad);
  };
}
