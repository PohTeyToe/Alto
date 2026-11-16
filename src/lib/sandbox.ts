import type { InstalledApp } from "./apps";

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

export interface LaunchHandlers {
  onError: (message: string) => void;
  /** The app's own document has loaded; safe to show the frame. */
  onAppLoaded: () => void;
}

/** Show the frame anyway if the app never reports back. */
const REVEAL_TIMEOUT_MS = 8000;

/**
 * Opens the app's sandbox in `iframe` and hands it the bundle once the boot
 * page says it is ready. The frame goes through two documents: the boot page,
 * then the app. `onAppLoaded` fires on the load event of the second one, so
 * the caller can keep the frame hidden until then. Returns a cleanup function.
 */
export function launch(
  iframe: HTMLIFrameElement,
  app: InstalledApp,
  { onError, onAppLoaded }: LaunchHandlers,
): () => void {
  const origin = sandboxOrigin(app.key);
  let navigating = false;
  let revealed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    clearTimeout(timer);
    onAppLoaded();
  };
  const timer = setTimeout(reveal, REVEAL_TIMEOUT_MS);

  const onLoad = () => {
    if (navigating) reveal();
  };
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== iframe.contentWindow) {
      return;
    }
    const data = event.data as { type?: string; message?: string };
    if (data?.type === "appos:ready") {
      // Copy, so the stored bundle is not detached by the transfer.
      const bundle = app.bundle.slice(0);
      iframe.contentWindow!.postMessage(
        { type: "appos:load", bundle },
        origin,
        [bundle],
      );
    } else if (data?.type === "appos:loaded") {
      // The boot page is about to navigate to the app.
      navigating = true;
    } else if (data?.type === "appos:error") {
      onError(data.message ?? "Unknown error");
      reveal();
    }
  };
  window.addEventListener("message", onMessage);
  iframe.addEventListener("load", onLoad);
  iframe.setAttribute("sandbox", SANDBOX_FLAGS);
  iframe.src = `${origin}/__appos/boot.html`;
  return () => {
    clearTimeout(timer);
    window.removeEventListener("message", onMessage);
    iframe.removeEventListener("load", onLoad);
  };
}
