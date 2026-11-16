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

/**
 * Opens the app's sandbox in `iframe` and hands it the bundle once the boot
 * page says it is ready. Returns a cleanup function.
 */
export function launch(
  iframe: HTMLIFrameElement,
  app: InstalledApp,
  onError: (message: string) => void,
): () => void {
  const origin = sandboxOrigin(app.key);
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
    } else if (data?.type === "appos:error") {
      onError(data.message ?? "Unknown error");
    }
  };
  window.addEventListener("message", onMessage);
  iframe.setAttribute("sandbox", SANDBOX_FLAGS);
  iframe.src = `${origin}/__appos/boot.html`;
  return () => window.removeEventListener("message", onMessage);
}
