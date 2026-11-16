// The desktop bridge: what the appOS Electron shell (apps/desktop) exposes to
// the dashboard page, and nothing else.
//
// Security model (see apps/desktop/README.md):
// - The bridge exists only in the shell's own top-level page. Electron's
//   preload checks the page's origin against the configured appOS origin
//   before exposing anything, and the main process checks every IPC call's
//   sender frame again (main frame, appOS origin) before it touches a pty.
// - Apps run in sandboxed iframes on their own origins. The preload never
//   runs in subframes, and cross-origin frames cannot read window.parent's
//   globals, so no app can reach the bridge, even by postMessage: the
//   dashboard never forwards app messages to it.
// - Terminals are built-in shell UI (src/terminal/TerminalPane.tsx), not an
//   app bundle, so no third-party code ever holds a pty.

export interface TerminalOpen {
  /** Output so far, when reattaching to a running terminal (reload, layout switch). */
  replay: string;
  /** True when this call started a new shell. */
  created: boolean;
  /** The shell's name, e.g. "zsh". */
  shell: string;
  /** Already exited (reattach after the shell ended). */
  exited?: number | null;
}

export interface DesktopBridge {
  version: 1;
  platform: string;
  terminal: {
    /** Starts the terminal `id` (login shell, home directory), or reattaches to it. */
    open(id: string, cols: number, rows: number): Promise<TerminalOpen>;
    write(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    /** Ends the shell (closing its window or tab). */
    close(id: string): void;
    onData(fn: (id: string, data: string) => void): () => void;
    onExit(fn: (id: string, code: number | null) => void): () => void;
  };
}

declare global {
  interface Window {
    apposDesktop?: DesktopBridge;
  }
}

/** The bridge, when running in the appOS desktop shell. */
export function desktop(): DesktopBridge | undefined {
  return typeof window === "undefined" ? undefined : window.apposDesktop;
}

export const TERMINAL_PREFIX = "terminal-";

export const isTerminalId = (id: string) => id.startsWith(TERMINAL_PREFIX);

export function newTerminalId(): string {
  return `${TERMINAL_PREFIX}${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
