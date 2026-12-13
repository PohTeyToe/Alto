// appOS Desktop: the appOS dashboard in an Electron window, plus terminals.
//
// SECURITY. The one privileged thing here is a shell (node-pty). It is
// reachable only from the appOS shell page itself:
//   1. The preload (preload.cjs) exposes window.apposDesktop only when the
//      top-level page is on SHELL_ORIGIN. It never runs in subframes
//      (nodeIntegrationInSubFrames is off), and apps run in sandboxed,
//      cross-origin iframes that cannot read the parent's globals.
//   2. Every IPC handler below checks the sender again: the main frame of a
//      window we created, on SHELL_ORIGIN. Anything else is dropped.
//   3. contextIsolation and the renderer sandbox are on, nodeIntegration is
//      off; pages never see Node or ipcRenderer, only the small bridge.
//   4. window.open and links to other sites go to the default browser.
// The dashboard never relays app messages to the bridge, so a sandboxed app
// cannot ask for a terminal. Terminals are shell UI, not apps.
//
// BROWSER. The built-in Browser shows web pages in WebContentsViews laid over
// the shell page where its pane is. They use their own session partition
// (BROWSER_PARTITION: cookies and storage apart from the shell), never get
// the shell's preload (so never the bridge), and run with contextIsolation
// and the sandbox on. Their own preload (browser-preload.cjs) exposes
// nothing; it only sends trackpad pinches to main for the canvas. Only the shell's main frame can create, move or drive them,
// through the same trusted() check as terminals.

const { app, BrowserWindow, Menu, WebContentsView, dialog, ipcMain, nativeTheme, session, shell } = require("electron");
const os = require("node:os");
const path = require("node:path");

function argValue(name) {
  const hit = process.argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : undefined;
}

// Where appOS Desktop opens: --url=<origin>, then APPOS_URL, then the deployed page for a packaged app or the local
// dev server for `electron .`.
const DEV_URL = "http://localhost:10031";
const START_URL = new URL(argValue("--url") ?? process.env.APPOS_URL ?? (app.isPackaged ? "https://appos.assistant-ui.workers.dev" : DEV_URL));
const SHELL_ORIGIN = START_URL.origin;
// Every sandboxed app runs on <label>.apps.auiusercontent.com (one Cloudflare wildcard zone).
// Resolve one host via DNS and reuse that lookup across all app subdomains while keeping real SNI, cert and origin isolation.
const SANDBOX_RESOLVER_RULES = "EXCLUDE appos-keep.apps.auiusercontent.com, MAP *.apps.auiusercontent.com appos-keep.apps.auiusercontent.com";
const existingResolverRules = app.commandLine.getSwitchValue("host-resolver-rules");
app.commandLine.appendSwitch(
  "host-resolver-rules",
  existingResolverRules ? `${existingResolverRules}, ${SANDBOX_RESOLVER_RULES}` : SANDBOX_RESOLVER_RULES,
);

// Updates (update.cjs). The release script stamps `appBuild` into the packaged
// package.json; dev runs are build 0 and never update (they would swap Electron.app).
const BUILD = Number(require("./package.json").appBuild) || 0;
/** @type {{ check(manual?: boolean): Promise<void> } | null} */
let updater = null;

/** Bytes of output kept per terminal, replayed when the page reattaches. */
const REPLAY_MAX = 512 * 1024;

/** @type {Map<string, { pty: import("node-pty").IPty | null, out: string, exited?: number | null, owner: Electron.WebContents, shell: string }>} */
const terminals = new Map();
/** The one window (quitting closes it); only its main frame may use the bridge. */
/** @type {Electron.BrowserWindow | null} */
let mainWindow = null;
const ours = (wc) => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.id === wc.id;
/** True when the window's page (its main frame) is the shell's. */
const shellShown = (wc) => {
  try {
    return new URL(wc.getURL()).origin === SHELL_ORIGIN;
  } catch {
    return false;
  }
};

/** When the person last pressed a key or a mouse button in the main window: a link out opens only just after one. */
let lastInputAt = 0;
const INPUT_WINDOW_MS = 5_000;

function trusted(event) {
  const frame = event.senderFrame;
  if (!frame || !ours(event.sender)) return false;
  if (frame !== event.sender.mainFrame) return false;
  return frame.origin === SHELL_ORIGIN;
}

function validId(id) {
  return typeof id === "string" && /^terminal-[0-9a-f]{4,32}$/.test(id);
}

function loginShell() {
  try {
    return process.env.SHELL || os.userInfo().shell || "/bin/zsh";
  } catch {
    return "/bin/zsh";
  }
}

function shellEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("ELECTRON_")) delete env[k];
  return { ...env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "appOS", LANG: env.LANG || "en_US.UTF-8" };
}

// --- Dropped files and folders (canvas icons)
//
// The shell page gets a real path only from a drop: the preload asks
// webUtils for the dropped File's path and reports it here, and main keeps
// it (in userData, so icons work after a restart). A terminal's cwd and
// "Reveal in Finder" accept only those paths (a file's folder for a file),
// and only when they still exist. A path is never run, only used as a cwd.

const fs = require("node:fs");
/** @type {Set<string> | null} */
let droppedSet = null;
const droppedFile = () => path.join(app.getPath("userData"), "dropped-paths.json");

function dropped() {
  if (droppedSet) return droppedSet;
  try {
    const list = JSON.parse(fs.readFileSync(droppedFile(), "utf8"));
    droppedSet = new Set(Array.isArray(list) ? list.filter((p) => typeof p === "string") : []);
  } catch {
    droppedSet = new Set();
  }
  return droppedSet;
}

function addDropped(...paths) {
  const set = dropped();
  for (const p of paths) set.add(p);
  try {
    fs.writeFileSync(droppedFile(), JSON.stringify([...set].slice(-500)));
  } catch {
    // Kept for this run only.
  }
}

/** A path from a real drop, as an existing directory, else null. */
function droppedDir(p) {
  if (typeof p !== "string" || !path.isAbsolute(p) || !dropped().has(p)) return null;
  try {
    return fs.statSync(p).isDirectory() ? p : null;
  } catch {
    return null;
  }
}

ipcMain.handle("files:dropped", (event, p) => {
  if (!trusted(event) || typeof p !== "string" || !path.isAbsolute(p)) return null;
  let st;
  try {
    st = fs.statSync(p);
  } catch {
    return null;
  }
  const dir = st.isDirectory();
  addDropped(...(dir ? [p] : [p, path.dirname(p)]));
  return { path: p, name: path.basename(p) || p, dir };
});

ipcMain.handle("files:menu", (event, p, opts) => {
  if (!trusted(event) || typeof p !== "string" || !dropped().has(p)) return null;
  const win = BrowserWindow.fromWebContents(event.sender);
  return new Promise((resolve) => {
    let done = false;
    const pick = (choice) => {
      if (done) return;
      done = true;
      resolve(choice);
    };
    const m = Menu.buildFromTemplate([
      { label: "Open in Terminal", click: () => pick("terminal") },
      {
        label: "Reveal in Finder",
        click: () => {
          if (fs.existsSync(p)) shell.showItemInFolder(p);
          pick("reveal");
        },
      },
      { type: "separator" },
      { label: "Remove from Canvas", click: () => pick("remove") },
    ]);
    const x = Number(opts?.x);
    const y = Number(opts?.y);
    m.popup({
      window: win ?? undefined,
      ...(Number.isFinite(x) && Number.isFinite(y) ? { x: Math.round(x), y: Math.round(y) } : {}),
      // Clicks can land after the close callback on some platforms.
      callback: () => setTimeout(() => pick(null), 150),
    });
  });
});

function spawnTerminal(id, cols, rows, owner, cwd) {
  require("./fix-pty.cjs").fixPty();
  const pty = require("node-pty");
  const sh = loginShell();
  const p = pty.spawn(sh, ["-l"], {
    name: "xterm-256color",
    cols: Math.max(2, cols | 0),
    rows: Math.max(2, rows | 0),
    cwd: cwd ?? os.homedir(),
    env: shellEnv(),
  });
  const t = { pty: p, out: "", owner, shell: path.basename(sh) };
  terminals.set(id, t);
  p.onData((data) => {
    t.out = (t.out + data).slice(-REPLAY_MAX);
    if (!t.owner.isDestroyed()) t.owner.send("term:data", id, data);
  });
  p.onExit(({ exitCode }) => {
    t.exited = exitCode ?? null;
    t.pty = null;
    if (!t.owner.isDestroyed()) t.owner.send("term:exit", id, t.exited);
  });
  return t;
}

ipcMain.handle("term:open", (event, id, cols, rows, cwd) => {
  if (!trusted(event) || !validId(id)) throw new Error("Not allowed");
  // An optional working directory: only a dropped folder that still exists.
  const dir = cwd == null || cwd === "" ? undefined : droppedDir(cwd);
  if (dir === null) throw new Error("That folder is no longer available");
  const existing = terminals.get(id);
  if (existing) {
    existing.owner = event.sender;
    return { replay: existing.out, created: false, shell: existing.shell, exited: existing.exited };
  }
  const t = spawnTerminal(id, cols, rows, event.sender, dir);
  return { replay: "", created: true, shell: t.shell };
});

ipcMain.on("term:write", (event, id, data) => {
  if (!trusted(event) || typeof data !== "string") return;
  terminals.get(id)?.pty?.write(data);
});

ipcMain.on("term:resize", (event, id, cols, rows) => {
  if (!trusted(event)) return;
  const c = cols | 0;
  const r = rows | 0;
  if (c < 2 || r < 2 || c > 1000 || r > 1000) return;
  try {
    terminals.get(id)?.pty?.resize(c, r);
  } catch {
    // The shell just exited.
  }
});

ipcMain.on("term:close", (event, id) => {
  if (!trusted(event)) return;
  const t = terminals.get(id);
  if (!t) return;
  terminals.delete(id);
  try {
    t.pty?.kill();
  } catch {
    // Already gone.
  }
});

// --- Browser

const BROWSER_PARTITION = "persist:appos-browser";
/** @type {Map<string, { view: Electron.WebContentsView, win: Electron.BrowserWindow, pinch: boolean }>} */
const browsers = new Map();

function validBrowserId(id) {
  return typeof id === "string" && /^browser-[0-9a-f]{4,32}$/.test(id);
}

/** An http(s) URL, or null. */
function webUrl(u) {
  try {
    const x = new URL(String(u));
    return x.protocol === "http:" || x.protocol === "https:" ? x.href : null;
  } catch {
    return null;
  }
}

/** What was typed in the address bar: a URL, a host, or a search. */
function addressToUrl(input) {
  const text = String(input).trim();
  if (!text) return null;
  const direct = webUrl(text);
  if (direct) return direct;
  if (!/\s/.test(text)) {
    // A host: a domain (https, with a port or not), or localhost, *.localhost, *.local, an IP address (v4, or v6 in brackets) or a
    // dotless name with a port, which are dev servers and devices on the network (http). One that doesn't parse as a
    // URL is searched for.
    const m = /^(\[[0-9a-f:.]+\]|[^/?#:\s]+)(:\d{1,5})?([/?#].*)?$/i.exec(text);
    if (m) {
      const [, host, port] = m;
      const local = host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /(^|\.)localhost$|\.local$/i.test(host) || (!!port && !host.includes("."));
      const url = local || /\.[a-z]{2,}$/i.test(host) ? webUrl(`${local ? "http" : "https"}://${text}`) : null;
      if (url) return url;
    }
  }
  return `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

// Native bounds for a Browser view over its pane (browser:place).
// The pane's rect is fractional CSS px (canvas zoom, positions); setBounds
// takes whole window points. Rounding each of x, y, width, height on its own
// can leave the right or bottom edge a point short, showing a sliver of the
// pane behind. So: floor the left and top edges, ceil the right and bottom.

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Float noise (e.g. 300 * 1.1 = 330.00000000000006) shouldn't add a point.
const EPS = 1e-6;

function viewBounds(place, pageZoom = 1) {
  const z = Number.isFinite(pageZoom) && pageZoom > 0 ? pageZoom : 1;
  const left = num(place.x) * z;
  const top = num(place.y) * z;
  const right = left + Math.max(0, num(place.width)) * z;
  const bottom = top + Math.max(0, num(place.height)) * z;
  const x = Math.floor(left + EPS);
  const y = Math.floor(top + EPS);
  return {
    x,
    y,
    width: Math.max(0, Math.ceil(right - EPS) - x),
    height: Math.max(0, Math.ceil(bottom - EPS) - y),
  };
}

let browserSessionReady = false;
function browserSession() {
  const s = session.fromPartition(BROWSER_PARTITION);
  if (!browserSessionReady) {
    browserSessionReady = true;
    // Pages ask; only fullscreen is granted. No camera, mic, location, etc.
    s.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "fullscreen"));
  }
  return s;
}

function browserState(id) {
  const b = browsers.get(id);
  if (!b || b.view.webContents.isDestroyed()) return null;
  const wc = b.view.webContents;
  return {
    url: wc.getURL(),
    title: wc.getTitle(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading(),
    background: b.background ?? null,
  };
}

// The page's own background (body, else html), so the pane behind the view
// and the view's own base match it instead of showing white at the edges.
// Transparent pages keep a white base: that's what they're drawn on.
const PAGE_BG = `(() => {
  const ok = (c) => c && c !== "transparent" && !/rgba\\([^)]*,\\s*0\\)$/.test(c);
  const b = document.body && getComputedStyle(document.body).backgroundColor;
  const h = getComputedStyle(document.documentElement).backgroundColor;
  return ok(b) ? b : ok(h) ? h : null;
})()`;

async function readPageBackground(id) {
  const b = browsers.get(id);
  if (!b || b.view.webContents.isDestroyed()) return;
  let bg = null;
  try {
    const v = await b.view.webContents.executeJavaScript(PAGE_BG, false);
    if (typeof v === "string" && /^rgba?\([\d.,\s%]+\)$/.test(v)) bg = v;
  } catch {}
  if (browsers.get(id) !== b || b.view.webContents.isDestroyed()) return;
  b.view.setBackgroundColor(bg ? cssToHex(bg) : "#ffffff");
  if (bg !== (b.background ?? null)) {
    b.background = bg;
    sendBrowserState(id);
  }
}

// "rgb(r, g, b)" / "rgba(r, g, b, a)" to #rrggbb (setBackgroundColor's form).
function cssToHex(c) {
  const [r, g, bl] = c.replace(/^rgba?\(|\)$/g, "").split(",").map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))));
  return "#" + [r, g, bl].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function sendBrowserState(id) {
  const b = browsers.get(id);
  const state = browserState(id);
  if (b && state && !b.win.isDestroyed()) b.win.webContents.send("browser:state", id, state);
}

function createBrowser(id, url, win) {
  const view = new WebContentsView({
    webPreferences: {
      session: browserSession(),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webviewTag: false,
      preload: path.join(__dirname, "browser-preload.cjs"),
    },
  });
  view.setVisible(false);
  view.setBackgroundColor("#ffffff");
  win.contentView.addChildView(view);
  const entry = { view, win, pinch: false };
  browsers.set(id, entry);
  const wc = view.webContents;
  // Each new page's preload starts not forwarding: tell it who owns pinch.
  wc.on("dom-ready", () => {
    wc.send("browser:pinch-mode", entry.pinch);
    void readPageBackground(id);
  });
  wc.on("did-finish-load", () => void readPageBackground(id));
  // Links that open a window: a new Browser window in appOS.
  wc.setWindowOpenHandler(({ url: next }) => {
    const u = webUrl(next);
    if (u && !win.isDestroyed()) win.webContents.send("browser:new-window", u);
    return { action: "deny" };
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());
  // Web pages only: no file:, chrome:, devtools: or custom schemes.
  const guard = (e, target) => {
    if (!webUrl(target) && target !== "about:blank") e.preventDefault();
  };
  wc.on("will-navigate", (e) => guard(e, e.url));
  wc.on("will-redirect", (e) => guard(e, e.url));
  for (const ev of ["did-navigate", "did-navigate-in-page", "page-title-updated", "did-start-loading", "did-stop-loading"]) {
    wc.on(ev, () => sendBrowserState(id));
  }
  void wc.loadURL(webUrl(url) ?? "about:blank");
  return view;
}

function closeBrowser(id) {
  const b = browsers.get(id);
  if (!b) return;
  browsers.delete(id);
  try {
    if (!b.win.isDestroyed()) b.win.contentView.removeChildView(b.view);
    b.view.webContents.close();
  } catch {
    // Already gone.
  }
}

/** The shell reloaded or navigated: hide its views until panes place them again. */
function hideBrowsers(win) {
  for (const b of browsers.values()) if (b.win === win) b.view.setVisible(false);
}

function browserFor(event, id) {
  if (!trusted(event) || !validBrowserId(id)) return null;
  const b = browsers.get(id);
  return b && !b.view.webContents.isDestroyed() ? b : null;
}

ipcMain.handle("browser:open", (event, id, url) => {
  if (!trusted(event) || !validBrowserId(id)) throw new Error("Not allowed");
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) throw new Error("No window");
  if (browsers.has(id)) return { created: false, ...browserState(id) };
  createBrowser(id, url, win);
  return { created: true, ...browserState(id) };
});

ipcMain.on("browser:navigate", (event, id, input) => {
  const b = browserFor(event, id);
  const url = b && addressToUrl(input);
  if (b && url) void b.view.webContents.loadURL(url);
});

ipcMain.on("browser:go", (event, id, action) => {
  const b = browserFor(event, id);
  if (!b) return;
  const wc = b.view.webContents;
  if (action === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  else if (action === "reload") wc.reload();
  else if (action === "stop") wc.stop();
});

// Where the pane is, in the shell page's CSS pixels, and the canvas zoom.
// Hidden panes (other tab, unfocused window, a menu over it) send visible: false.
ipcMain.on("browser:place", (event, id, place) => {
  const b = browserFor(event, id);
  if (!b || !place || typeof place !== "object") return;
  const pinch = place.pinch === true;
  if (pinch !== b.pinch) {
    b.pinch = pinch;
    b.view.webContents.send("browser:pinch-mode", pinch);
  }
  if (!place.visible) {
    b.view.setVisible(false);
    return;
  }
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const pageZoom = b.win.webContents.getZoomFactor();
  // Always covers the pane: no sliver of it at the right or bottom edge.
  b.view.setBounds(viewBounds(place, pageZoom));
  // A canvas window's rounded corners: clip the view's square ones.
  const radius = Math.max(0, Math.round(n(place.radius) * pageZoom));
  if (radius !== (b.radius ?? 0) && typeof b.view.setBorderRadius === "function") {
    b.view.setBorderRadius(radius);
    b.radius = radius;
  }
  const zoom = Math.min(5, Math.max(0.25, n(place.zoom) || 1));
  if (Math.abs(b.view.webContents.getZoomFactor() - zoom) > 1e-3) b.view.webContents.setZoomFactor(zoom);
  b.view.setVisible(true);
  if (place.focus) b.view.webContents.focus();
});

// A pinch over a Browser page in the canvas layout (browser-preload.cjs):
// to the shell, in its page's CSS pixels, for the canvas to zoom at.
ipcMain.on("browser:pinch", (event, p) => {
  let hit;
  for (const [id, b] of browsers) if (b.view.webContents === event.sender) hit = { id, b };
  if (!hit || event.senderFrame !== event.sender.mainFrame || !hit.b.pinch || hit.b.win.isDestroyed()) return;
  if (!p || typeof p !== "object") return;
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const x = num(p.x);
  const y = num(p.y);
  const deltaY = num(p.deltaY);
  if (x === null || y === null || deltaY === null || Math.abs(deltaY) > 10000) return;
  const bounds = hit.b.view.getBounds();
  const viewZoom = hit.b.view.webContents.getZoomFactor();
  const pageZoom = hit.b.win.webContents.getZoomFactor() || 1;
  hit.b.win.webContents.send("browser:pinch", hit.id, {
    clientX: (bounds.x + x * viewZoom) / pageZoom,
    clientY: (bounds.y + y * viewZoom) / pageZoom,
    deltaY,
    deltaMode: p.deltaMode === 1 ? 1 : 0,
  });
});

/**
 * A picture of the page for the shell to show while the view is hidden (a
 * move, a menu): a JPEG data URL at the view's size in points (not device
 * pixels), which keeps it quick to make and to send.
 */
async function snapshotBrowser(b) {
  const image = await b.view.webContents.capturePage();
  if (image.isEmpty()) return null;
  return encodeSnapshot(image, b.view.getBounds().width);
}

/** At `width` points wide, as a JPEG data URL. */
function encodeSnapshot(image, width) {
  const small = width > 0 && image.getSize().width > width * 1.05 ? image.resize({ width, quality: "good" }) : image;
  return `data:image/jpeg;base64,${small.toJPEG(82).toString("base64")}`;
}

ipcMain.handle("browser:snapshot", async (event, id) => {
  const b = browserFor(event, id);
  if (!b) return null;
  try {
    return await snapshotBrowser(b);
  } catch {
    return null;
  }
});

/**
 * A picture of part of the shell page (a window on the canvas, app frames
 * included), for shared frames' previews: page CSS pixels in, a JPEG data
 * URL out, at most 960 points wide. Only what the page itself draws; native
 * Browser views are not in it (they have their own snapshot).
 */
ipcMain.handle("shell:capture", async (event, r) => {
  if (!trusted(event) || !r || typeof r !== "object") return null;
  const n = (v) => (Number.isFinite(v) ? Math.round(v) : NaN);
  const rect = { x: n(r.x), y: n(r.y), width: n(r.width), height: n(r.height) };
  if (Object.values(rect).some(Number.isNaN) || rect.width < 8 || rect.height < 8 || rect.width > 8000 || rect.height > 8000) return null;
  try {
    const image = await event.sender.capturePage(rect);
    if (image.isEmpty()) return null;
    return encodeSnapshot(image, Math.min(960, rect.width));
  } catch {
    return null;
  }
});

ipcMain.on("browser:close", (event, id) => {
  if (!trusted(event) || !validBrowserId(id)) return;
  closeBrowser(id);
});

function killAll() {
  for (const t of terminals.values()) {
    try {
      t.pty?.kill();
    } catch {
      // Already gone.
    }
  }
  terminals.clear();
  for (const id of [...browsers.keys()]) closeBrowser(id);
}

/** The shell page's last address, and a pending retry after a failed load. */
let shellUrl = START_URL.href;
let retry;

/** Loads the shell page where it last was: a reload that also leaves the error page. */
function loadShell() {
  clearTimeout(retry);
  if (mainWindow && !mainWindow.isDestroyed()) void mainWindow.loadURL(shellUrl);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 480,
    minHeight: 360,
    title: "appOS",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webviewTag: false,
      additionalArguments: [`--appos-shell-origin=${SHELL_ORIGIN}`],
    },
  });
  mainWindow = win;

  // New windows and links out: the default browser, only just after the person's own click or key (an app's page
  // opening one by itself, no click, gets nothing: Electron has no pop-up blocker).
  win.webContents.on("input-event", (_e, i) => {
    if (i.type === "mouseDown" || i.type === "keyDown" || i.type === "rawKeyDown" || i.type === "gestureTap") lastInputAt = Date.now();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && Date.now() - lastInputAt < INPUT_WINDOW_MS) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  win.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) hideBrowsers(win);
    // A load of the shell itself replaces any retry still pending from a failed one.
    if (details.isMainFrame && !details.url.startsWith("data:")) clearTimeout(retry);
  });
  // Where the shell page is (an open file is /apps/<id>): what Reload and a retry load.
  const keep = (_e, url) => {
    try {
      if (new URL(url).origin === SHELL_ORIGIN) shellUrl = url;
    } catch {
      /* not a URL */
    }
  };
  win.webContents.on("did-navigate", keep);
  win.webContents.on("did-navigate-in-page", (e, url, isMainFrame) => isMainFrame && keep(e, url));
  win.on("closed", () => {
    for (const [id, b] of browsers) if (b.win === win) closeBrowser(id);
  });

  // A failed load (offline at launch, say) shows why and tries again every 10 seconds; View > Reload tries at once.
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || url.startsWith("data:")) return;
    const how = app.isPackaged ? "Trying again…" : "Start the dashboard (pnpm dev, pnpm sandbox), or run with APPOS_URL set to the deployed page.";
    const msg = `appOS could not load ${url} (${desc}).\n\n${how}`;
    void win.loadURL(`data:text/plain;charset=utf-8,${encodeURIComponent(msg)}`);
    clearTimeout(retry);
    retry = setTimeout(loadShell, 10_000);
  });
  win.on("closed", () => clearTimeout(retry));

  void win.loadURL(START_URL.href);
  return win;
}

// View → Tabs / Canvas. The page keeps the choice (workers/dashboard/src/canvas/layoutMode.ts)
// and reports it, so the checkmark follows it.
function sendLayout(mode) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("view:layout", mode);
}

ipcMain.on("view:layout", (event, mode) => {
  if (!trusted(event) || (mode !== "tabs" && mode !== "canvas")) return;
  const item = Menu.getApplicationMenu()?.getMenuItemById(`layout-${mode}`);
  if (item) item.checked = true;
});

function menu() {
  const template = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { label: "Check for Updates…", enabled: !!updater, click: () => void updater?.check(true) },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { id: "layout-tabs", label: "Tabs", type: "radio", checked: true, accelerator: "CmdOrCtrl+1", click: () => sendLayout("tabs") },
        { id: "layout-canvas", label: "Canvas", type: "radio", accelerator: "CmdOrCtrl+2", click: () => sendLayout("canvas") },
        { type: "separator" },
        { label: "Reload", accelerator: "CmdOrCtrl+R", click: loadShell },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  app.setAboutPanelOptions({ applicationName: "appOS Desktop", applicationVersion: app.getVersion(), version: `build ${BUILD}` });
  if (app.isPackaged) {
    updater = require("./update.cjs").startUpdater({
      app,
      dialog,
      current: { version: app.getVersion(), build: BUILD },
      // The relaunched copy opens the same page (open drops the environment).
      forwardArgs: process.argv.filter((a) => a.startsWith("--url=")),
    });
  }
  menu();
  // Clipboard read (terminal paste) for the shell only; nothing else asks.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const origin = (() => {
      try {
        return new URL(details.requestingUrl).origin;
      } catch {
        return "";
      }
    })();
    const shellOnly = ["clipboard-read", "clipboard-sanitized-write"];
    if (shellOnly.includes(permission)) return cb(origin === SHELL_ORIGIN && ours(wc));
    // The microphone, never the camera: the shell's voice capability, or an
    // app frame the shell delegated it to (allow="microphone", only after
    // the user granted it in appOS's own prompt; workers/dashboard/src/lib/permissions.ts).
    // Only while the window shows the shell: a page it was sent to (a link, a redirect) is someone else's.
    if (permission === "media") {
      const types = details.mediaTypes ?? [];
      return cb(ours(wc) && shellShown(wc) && types.length > 0 && types.every((t) => t === "audio"));
    }
    cb(["notifications", "fullscreen"].includes(permission));
  });
  createWindow();
});

app.on("window-all-closed", () => {
  killAll();
  app.quit();
});

app.on("before-quit", killAll);
