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

const { app, BrowserWindow, Menu, ipcMain, nativeTheme, session, shell } = require("electron");
const os = require("node:os");
const path = require("node:path");

const DEMO_URL = "https://appos.assistant-ui.workers.dev";
const DEV_URL = "http://localhost:10031";

function argValue(name) {
  const hit = process.argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : undefined;
}

const START_URL = new URL(argValue("--url") ?? process.env.APPOS_URL ?? (app.isPackaged ? DEMO_URL : DEV_URL));
const SHELL_ORIGIN = START_URL.origin;
const SMOKE = process.env.APPOS_SMOKE === "1";
// The smoke test runs in a throwaway profile, never the person's own.
if (SMOKE) app.setPath("userData", require("node:fs").mkdtempSync(path.join(os.tmpdir(), "appos-smoke-")));

/** Bytes of output kept per terminal, replayed when the page reattaches. */
const REPLAY_MAX = 512 * 1024;

/** @type {Map<string, { pty: import("node-pty").IPty | null, out: string, exited?: number | null, owner: Electron.WebContents, shell: string }>} */
const terminals = new Map();
/** Windows we made; only their main frames may use the bridge. */
const ours = new Set();

function trusted(event) {
  const frame = event.senderFrame;
  if (!frame || !ours.has(event.sender.id)) return false;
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

function spawnTerminal(id, cols, rows, owner) {
  require("./fix-pty.cjs").fixPty();
  const pty = require("node-pty");
  const sh = loginShell();
  const p = pty.spawn(sh, ["-l"], {
    name: "xterm-256color",
    cols: Math.max(2, cols | 0) || 80,
    rows: Math.max(2, rows | 0) || 24,
    cwd: os.homedir(),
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

ipcMain.handle("term:open", (event, id, cols, rows) => {
  if (!trusted(event) || !validId(id)) throw new Error("Not allowed");
  const existing = terminals.get(id);
  if (existing) {
    existing.owner = event.sender;
    return { replay: existing.out, created: false, shell: existing.shell, exited: existing.exited };
  }
  const t = spawnTerminal(id, cols, rows, event.sender);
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

function killAll() {
  for (const t of terminals.values()) {
    try {
      t.pty?.kill();
    } catch {
      // Already gone.
    }
  }
  terminals.clear();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 480,
    minHeight: 360,
    title: "appOS",
    show: !SMOKE,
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
  ours.add(win.webContents.id);
  const wcId = win.webContents.id;
  win.on("closed", () => ours.delete(wcId));

  // New windows and links out: the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());

  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    const msg = `appOS could not load ${url} (${desc}).\n\nStart the dashboard (pnpm dev, pnpm sandbox) or run with APPOS_URL=${DEMO_URL}.`;
    void win.loadURL(`data:text/plain;charset=utf-8,${encodeURIComponent(msg)}`);
  });

  void win.loadURL(START_URL.href);
  return win;
}

function menu() {
  const template = [
    { role: "appMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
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

/**
 * APPOS_SMOKE=1: load the shell hidden, open a terminal through the real
 * bridge from the page, wait for the shell to print, then quit. Exit 0 on
 * success. Used to check a build without a GUI session.
 */
async function smoke(win) {
  const fail = (why) => {
    console.error(`[smoke] FAIL ${why}`);
    killAll();
    app.exit(1);
  };
  const timer = setTimeout(() => fail("timeout"), 45_000);
  await new Promise((r) => win.webContents.once("did-finish-load", r));
  try {
    const result = await win.webContents.executeJavaScript(`(async () => {
      const b = window.apposDesktop;
      if (!b) return { ok: false, why: "no bridge on " + location.origin };
      const id = "terminal-5a0e" + Math.floor(Math.random() * 1e6).toString(16).padStart(5, "0");
      let out = "";
      const off = b.terminal.onData((tid, d) => { if (tid === id) out += d; });
      const r = await b.terminal.open(id, 100, 30);
      b.terminal.write(id, "echo appos-smoke-$((6*7))\\r");
      const t0 = Date.now();
      while (!out.includes("appos-smoke-42") && Date.now() - t0 < 20000) await new Promise((s) => setTimeout(s, 100));
      off();
      b.terminal.close(id);
      // A sandboxed app frame must not see the bridge.
      const f = document.querySelector("iframe");
      let frameSees = null;
      try { frameSees = !!(f && f.contentWindow && f.contentWindow.apposDesktop); } catch { frameSees = false; }
      return { ok: out.includes("appos-smoke-42"), shell: r.shell, origin: location.origin, frameSees, tail: out.slice(-200) };
    })()`);
    console.log(`[smoke] ${JSON.stringify(result)}`);
    // APPOS_SMOKE_SHOT=<file.png>: also open the Terminal app in the canvas
    // layout, run a command in it, and save a picture of the window.
    const shot = process.env.APPOS_SMOKE_SHOT;
    if (result.ok && shot) {
      const id = `terminal-5b0e${Date.now().toString(16).slice(-6)}`;
      await win.webContents.executeJavaScript(`localStorage.setItem("appos:layout", "canvas")`);
      win.setSize(1440, 920);
      await win.loadURL(new URL(`/apps/${id}`, START_URL).href);
      await new Promise((r) => setTimeout(r, 2500));
      await win.webContents.executeJavaScript(
        `window.apposDesktop.terminal.write(${JSON.stringify(id)}, "printf '\\\\e[1;32mappOS\\\\e[0m terminal: %s\\\\n' \\"$SHELL\\"; ls -G ~ | head -8\\r")`,
      );
      await new Promise((r) => setTimeout(r, 1500));
      const image = await win.webContents.capturePage();
      require("node:fs").writeFileSync(shot, image.toPNG());
      console.log(`[smoke] screenshot ${shot} ${image.getSize().width}x${image.getSize().height}`);
    }
    clearTimeout(timer);
    killAll();
    app.exit(result.ok ? 0 : 1);
  } catch (e) {
    fail(String(e));
  }
}

app.whenReady().then(() => {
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
    if (shellOnly.includes(permission)) return cb(origin === SHELL_ORIGIN && ours.has(wc.id));
    cb(["notifications", "fullscreen"].includes(permission));
  });
  const win = createWindow();
  if (SMOKE) void smoke(win);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  killAll();
  app.quit();
});

app.on("before-quit", killAll);
