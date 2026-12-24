/** What Alto Desktop (harness-sdk's apps/alto-desktop, src/alto-desktop.ts) gives this page, in its window only. It can open the app's own windows and start nothing. */
interface AltoDesktop {
  info(): Promise<{ version: string; host?: { id: string; name: string } }>;
  openThisComputer(section?: "sessions" | "settings"): Promise<void>;
}

export const altoDesktop = (): AltoDesktop | undefined => (window as Window & { altoDesktop?: AltoDesktop }).altoDesktop;
