import { sha256Hex, updateApp, type InstalledApp, type VerifiedSummary } from "./apps";
import { logFromMessage, markRunning, pushLog } from "./logs";

export const SANDBOX_FLAGS =
  "allow-scripts allow-same-origin allow-forms allow-popups";

/**
 * The origin an app runs on. Production uses `<key>.<sandbox-domain>`: set
 * VITE_APPOS_SANDBOX_ORIGIN="https://{key}.apps.auiusercontent.com".
 * On localhost each app gets `<key>.localhost:10032`. Elsewhere, such as the
 * tailnet, there is no wildcard host, so every app shares port 10032.
 * VITE_APPOS_SANDBOX_PORT moves the dev sandbox to another port.
 */
export function sandboxOrigin(key: string): string {
  const template = import.meta.env.VITE_APPOS_SANDBOX_ORIGIN as
    | string
    | undefined;
  if (template) return template.replace("{key}", key);
  const port = (import.meta.env.VITE_APPOS_SANDBOX_PORT as string | undefined) || "10032";
  const { protocol, hostname } = location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return `http://${key}.localhost:${port}`;
  }
  return `${protocol}//${hostname}:${port}`;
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
  /** `code` "keys-changed": relaunch with `takeover` if the user agrees. */
  onError: (message: string, code?: string) => void;
  /** The app's own document has loaded; safe to show the frame. */
  onAppLoaded: (timing: OpenTiming) => void;
  /** The frame must be hidden again (a direct open fell back to booting). */
  onHide: () => void;
  /** The app's page moved (load, pushState, hash change). */
  onLocation?: (path: string) => void;
  /** The sandbox verified the app's signature and identity. */
  onIdentity?: (identity: VerifiedSummary) => void;
}

export interface LaunchOptions {
  /** Land on this path instead of the primary document. */
  startPath?: string;
  /** Remember what the sandbox holds (installed apps only). Default true. */
  persist?: boolean;
  /** Accept new signing keys and erase the app's data on its origin. */
  takeover?: boolean;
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
  { onError, onAppLoaded, onHide, onLocation, onIdentity }: LaunchHandlers,
  { startPath, persist = true, takeover = false }: LaunchOptions = {},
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
      code?: string;
      hash?: string;
      primaryPath?: string;
      path?: unknown;
      identity?: VerifiedSummary;
    };
    const post = (msg: unknown, transfer: Transferable[] = []) =>
      iframe.contentWindow?.postMessage(msg, origin, transfer);

    switch (data?.type) {
      case "appos:ready":
        hash ??= await sha256Hex(app.bundle);
        if (disposed) return;
        if (takeover) {
          path = "boot-transfer";
          const bundle = app.bundle.slice(0);
          post({ type: "appos:load", bundle, hash, path: startPath, takeover: true }, [bundle]);
        } else {
          post({ type: "appos:open", hash, path: startPath });
        }
        break;
      case "appos:need-bundle": {
        path = "boot-transfer";
        // Copy, so the stored bundle is not detached by the transfer.
        const bundle = app.bundle.slice(0);
        post({ type: "appos:load", bundle, hash, path: startPath }, [bundle]);
        break;
      }
      case "appos:loaded":
        // The boot page is about to navigate to the app.
        expectAppLoad = true;
        if (data.identity) onIdentity?.(data.identity);
        if (persist && data.hash && data.primaryPath) {
          void updateApp(app.id, {
            hash: data.hash,
            problem: undefined,
            sandbox: {
              origin,
              hash: data.hash,
              primaryPath: data.primaryPath,
              identity: data.identity,
            },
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
        if (persist) void updateApp(app.id, { sandbox: undefined });
        boot();
        break;
      case "appos:error":
        pushLog(app.id, { level: "error", text: data.message ?? "Unknown error", time: Date.now() });
        if (persist) void updateApp(app.id, { problem: data.message ?? "Unknown error", sandbox: undefined });
        onError(data.message ?? "Unknown error", data.code);
        reveal();
        break;
      case "appos:log": {
        const entry = logFromMessage(data as Parameters<typeof logFromMessage>[0]);
        if (entry) pushLog(app.id, entry);
        break;
      }
      case "appos:location":
        if (typeof data.path === "string") onLocation?.(data.path);
        break;
    }
  };
  window.addEventListener("message", onMessage);
  iframe.addEventListener("load", onLoad);
  iframe.setAttribute("sandbox", SANDBOX_FLAGS);

  const known = app.sandbox;
  if (
    !startPath &&
    !takeover &&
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

  const unmark = markRunning(app.id);
  return () => {
    disposed = true;
    unmark();
    clearTimeout(timer);
    window.removeEventListener("message", onMessage);
    iframe.removeEventListener("load", onLoad);
  };
}
