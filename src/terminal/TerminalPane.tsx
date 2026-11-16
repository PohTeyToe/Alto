import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { getTabs, setTabInfo } from "../lib/tabs";
import { desktop } from "./bridge";

const LIGHT = {
  background: "#ffffff",
  foreground: "#1f1f1f",
  cursor: "#1f1f1f",
  cursorAccent: "#ffffff",
  selectionBackground: "#b4d5fe",
};
const DARK = {
  background: "#0a0a0a",
  foreground: "#e6e6e6",
  cursor: "#e6e6e6",
  cursorAccent: "#0a0a0a",
  selectionBackground: "#264f78",
};

const dark = () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;

/**
 * The built-in Terminal app: xterm.js on a shell the desktop main process
 * runs (node-pty). Only exists inside the Electron shell. Closing the tab or
 * window ends the shell; a reload or layout switch reattaches with the
 * output so far.
 */
export function TerminalPane({ id, active, windowed }: { id: string; active: boolean; windowed?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const [exited, setExited] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTabInfo(id, {
      name: "Terminal",
      icon: "/icons/terminal.svg",
      appKey: "terminal",
      origin: location.origin,
      publisher: "appOS",
      title: "Terminal\nA shell on this Mac (appOS desktop)",
    });
  }, [id]);

  useEffect(() => {
    const bridge = desktop();
    const el = host.current;
    if (!el) return;
    if (!bridge) {
      setError("Terminal needs the appOS desktop app.");
      return;
    }
    const t = new Terminal({
      fontFamily: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace',
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      allowProposedApi: true,
      macOptionIsMeta: true,
      scrollback: 10_000,
      theme: dark() ? DARK : LIGHT,
    });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, "_blank", "noopener")));
    t.open(el);
    term.current = t;
    try {
      fit.fit();
    } catch {
      // Not laid out yet; the observer fits it.
    }

    // Copy/paste are the native Cmd+C / Cmd+V (Edit menu): xterm handles the
    // copy and paste events itself, with bracketed paste. Ctrl+C stays ^C.
    // Cmd+K clears, as in Terminal.app.
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      const mod = e.metaKey && !e.ctrlKey && !e.altKey;
      if (mod && e.key === "k") {
        t.clear();
        return false;
      }
      return true;
    });

    let disposed = false;
    const offData = bridge.terminal.onData((tid, data) => tid === id && t.write(data));
    const offExit = bridge.terminal.onExit((tid, code) => tid === id && setExited(code));
    const input = t.onData((d) => bridge.terminal.write(id, d));
    const resize = t.onResize(({ cols, rows }) => bridge.terminal.resize(id, cols, rows));
    void bridge.terminal.open(id, t.cols, t.rows).then(
      (r) => {
        if (disposed) return;
        if (r.replay) t.write(r.replay);
        if (r.exited !== undefined) setExited(r.exited);
        bridge.terminal.resize(id, t.cols, t.rows);
      },
      (e: Error) => setError(e.message),
    );

    const ro = new ResizeObserver(() => {
      // Zero-size while hidden (another tab): keep the old size.
      if (el.clientWidth < 20 || el.clientHeight < 20) return;
      try {
        fit.fit();
      } catch {
        // Ignore transient layout states.
      }
    });
    ro.observe(el);
    const scheme = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onScheme = () => (t.options.theme = dark() ? DARK : LIGHT);
    scheme?.addEventListener("change", onScheme);
    return () => {
      disposed = true;
      ro.disconnect();
      scheme?.removeEventListener("change", onScheme);
      offData();
      offExit();
      input.dispose();
      resize.dispose();
      t.dispose();
      term.current = null;
      // Unmounted because its tab or window closed (not a layout switch or
      // reload): end the shell.
      if (!getTabs().includes(id)) bridge.terminal.close(id);
    };
  }, [id]);

  // The selected tab or focused window takes the keyboard.
  useEffect(() => {
    if (active) term.current?.focus();
  }, [active]);

  return (
    <div
      className={`app-pane terminal-pane${active ? " active" : ""}${windowed ? " windowed" : ""}`}
      data-app-id={id}
      inert={!active && !windowed}
    >
      {error ? (
        <div className="app-message" role="alert">
          <h2>Terminal can't open</h2>
          <p>{error}</p>
        </div>
      ) : null}
      <div className="terminal-host" ref={host} />
      {exited !== undefined && (
        <div className="terminal-exited" role="status">
          Shell exited{exited !== null ? ` (${exited})` : ""}. Close this window to clean up.
        </div>
      )}
    </div>
  );
}
