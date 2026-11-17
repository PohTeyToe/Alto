import type { Page } from "@playwright/test";
import type { BrowserPlace, BrowserState } from "../../src/terminal/bridge";

// A mock of the appOS Desktop bridge (window.apposDesktop) for the built-in
// Terminal and Browser and the View menu's layout: records calls, echoes
// terminal input, and reports browser pages the way main would.

export interface DesktopLog {
  opened: string[];
  written: string[];
  closed: string[];
  browser: {
    opened: { id: string; url: string | null | undefined }[];
    navigated: { id: string; input: string }[];
    places: ({ id: string } & BrowserPlace)[];
    snapshots: string[];
    closed: string[];
  };
  /** Layouts the page reported to the View menu (its checkmark). */
  layouts: string[];
  /** Each opened terminal's cwd (null: home). */
  cwds: Record<string, string | null>;
  /** Paths whose context menu was shown. */
  menus: string[];
}

declare global {
  interface Window {
    __desktop: DesktopLog;
    /** Pretend a page in Browser `id` changed, or opened a window. */
    __browserState: (id: string, state: Partial<BrowserState>) => void;
    __browserNewWindow: (url: string) => void;
    /** Pick View → Tabs / Canvas in the menu bar. */
    __viewLayout: (mode: "tabs" | "canvas") => void;
    /** What the next native context menu picks. */
    __menuChoice: "terminal" | "reveal" | "remove" | null;
  }
}

/** View → Canvas from the menu bar (needs mockBridge). */
export async function useCanvasLayout(page: Page) {
  await page.evaluate(() => window.__viewLayout("canvas"));
  await page.getByTestId("canvas").waitFor();
}

/** `view: false` is a Desktop build from before the View menu. */
export async function mockBridge(page: Page, { browser = true, view = true } = {}) {
  await page.addInitScript(({ withBrowser, withView }) => {
    const log: DesktopLog = {
      opened: [],
      written: [],
      closed: [],
      browser: { opened: [], navigated: [], places: [], snapshots: [], closed: [] },
      layouts: [],
      cwds: {},
      menus: [],
    };
    window.__menuChoice = "terminal";
    const layoutFns = new Set<(mode: "tabs" | "canvas") => void>();
    window.__viewLayout = (mode) => layoutFns.forEach((fn) => fn(mode));
    const listeners = new Set<(id: string, data: string) => void>();
    const emit = (id: string, data: string) => setTimeout(() => listeners.forEach((fn) => fn(id, data)), 0);
    const stateFns = new Set<(id: string, s: BrowserState) => void>();
    const newWindowFns = new Set<(url: string) => void>();
    const states = new Map<string, BrowserState>();
    const setState = (id: string, patch: Partial<BrowserState>) => {
      const s = { url: "about:blank", title: "", canGoBack: false, canGoForward: false, loading: false, ...states.get(id), ...patch };
      states.set(id, s);
      setTimeout(() => stateFns.forEach((fn) => fn(id, s)), 0);
    };
    window.__desktop = log;
    window.__browserState = setState;
    window.__browserNewWindow = (url) => newWindowFns.forEach((fn) => fn(url));
    window.apposDesktop = {
      version: 1,
      platform: "darwin",
      view: !withView ? undefined : {
        layout(mode) {
          log.layouts.push(mode);
        },
        onLayout(fn) {
          layoutFns.add(fn);
          return () => layoutFns.delete(fn);
        },
      },
      terminal: {
        async open(id, _cols, _rows, cwd) {
          log.opened.push(id);
          log.cwds[id] = cwd ?? null;
          emit(id, "hello world foo\r\n$ ");
          return { replay: "", created: true, shell: "zsh" };
        },
        write(id, data) {
          log.written.push(data);
          emit(id, data);
        },
        resize() {},
        close(id) {
          log.closed.push(id);
        },
        onData(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        onExit() {
          return () => {};
        },
      },
      files: {
        // A dropped File's "real path": /Users/me/<name>, a folder unless it has an extension.
        async dropped(file) {
          return { path: `/Users/me/${file.name}`, name: file.name, dir: !file.name.includes(".") };
        },
        async menu(path) {
          log.menus.push(path);
          return window.__menuChoice;
        },
      },
      browser: withBrowser
        ? {
            async open(id, url) {
              log.browser.opened.push({ id, url });
              const s = { url: url ?? "about:blank", title: "", canGoBack: false, canGoForward: false, loading: false };
              states.set(id, s);
              return { created: true, ...s };
            },
            navigate(id, input) {
              log.browser.navigated.push({ id, input });
              setState(id, { url: input, title: input, canGoBack: true });
            },
            go() {},
            place(id, place) {
              log.browser.places.push({ id, ...place });
            },
            async snapshot(id) {
              log.browser.snapshots.push(id);
              // A 1x1 grey pixel.
              return "data:image/gif;base64,R0lGODlhAQABAIAAAMzMzAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";
            },
            close(id) {
              log.browser.closed.push(id);
            },
            onState(fn) {
              stateFns.add(fn);
              return () => stateFns.delete(fn);
            },
            onNewWindow(fn) {
              newWindowFns.add(fn);
              return () => newWindowFns.delete(fn);
            },
          }
        : undefined,
    };
  }, { withBrowser: browser, withView: view });
}
