/** What Alto Desktop (harness-sdk's apps/alto-desktop, src/alto-desktop.ts) gives this page, in its window only. It can open the app's own windows and prove a request to a host with the app's key, and start nothing. */
interface AltoDesktop {
  info(): Promise<{ version: string; host?: { id: string; name: string } }>;
  openThisComputer(section?: "sessions" | "settings"): Promise<void>;
  /**
   * A DPoP proof for one request to a host, by a key the app keeps and never shows (its src/host-keys.ts); undefined when
   * it has none for that host. `tokenHash`: the token's SHA-256, base64url; none on the request that fetches the token.
   * Not there in a copy of the app that can't keep keys.
   */
  hostProof?(ask: { host: string; method: string; url: string; tokenHash?: string }): Promise<string | undefined>;
}

export const altoDesktop = (): AltoDesktop | undefined => (window as Window & { altoDesktop?: AltoDesktop }).altoDesktop;
