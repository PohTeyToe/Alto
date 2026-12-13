// The bridge the appOS shell page gets: terminals, browser views, the View
// menu's layout, dropped files (and Reveal in Finder) and shell.capture,
// nothing else.
// Exposed only when this is the top-level page on the appOS shell origin;
// sandboxed app frames (other origins, never preloaded) cannot reach it.
// main.cjs checks every call's sender again. See its header comment.

const { contextBridge, ipcRenderer, webUtils } = require("electron");

const arg = process.argv.find((a) => a.startsWith("--appos-shell-origin="));
const SHELL_ORIGIN = arg ? arg.slice("--appos-shell-origin=".length) : "";

if (SHELL_ORIGIN && window.top === window && location.origin === SHELL_ORIGIN) {
  const listen = (channel) => (fn) => {
    if (typeof fn !== "function") return () => {};
    const handler = (_event, id, payload) => fn(id, payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
  contextBridge.exposeInMainWorld("apposDesktop", {
    terminal: {
      open: (id, cols, rows, cwd) =>
        ipcRenderer.invoke("term:open", String(id), Number(cols), Number(rows), cwd == null ? null : String(cwd)),
      write: (id, data) => ipcRenderer.send("term:write", String(id), String(data)),
      resize: (id, cols, rows) => ipcRenderer.send("term:resize", String(id), Number(cols), Number(rows)),
      close: (id) => ipcRenderer.send("term:close", String(id)),
      onData: listen("term:data"),
      onExit: listen("term:exit"),
    },
    // Files and folders dropped on the canvas: the real path comes from the
    // File itself (webUtils), never from a string the page makes up; main
    // remembers it and only ever uses it as a cwd or to reveal it.
    files: {
      dropped: (file) => {
        let p = "";
        try {
          p = webUtils.getPathForFile(file);
        } catch {
          p = "";
        }
        return p ? ipcRenderer.invoke("files:dropped", p) : Promise.resolve(null);
      },
      menu: (p, at) => ipcRenderer.invoke("files:menu", String(p), { x: Number(at?.x), y: Number(at?.y) }),
    },
    // View → Tabs / Canvas in the menu bar: main sends the choice, the page
    // reports the current one (for the checkmark).
    view: {
      layout: (mode) => ipcRenderer.send("view:layout", mode === "canvas" ? "canvas" : "tabs"),
      onLayout: (fn) => {
        if (typeof fn !== "function") return () => {};
        const handler = (_event, mode) => fn(mode === "canvas" ? "canvas" : "tabs");
        ipcRenderer.on("view:layout", handler);
        return () => ipcRenderer.removeListener("view:layout", handler);
      },
    },
    // A picture of part of this page (shared frames' window previews).
    shell: {
      capture: (rect) =>
        ipcRenderer.invoke("shell:capture", {
          x: Number(rect?.x),
          y: Number(rect?.y),
          width: Number(rect?.width),
          height: Number(rect?.height),
        }),
    },
    browser: {
      open: (id, url) => ipcRenderer.invoke("browser:open", String(id), url == null ? null : String(url)),
      navigate: (id, input) => ipcRenderer.send("browser:navigate", String(id), String(input)),
      go: (id, action) => ipcRenderer.send("browser:go", String(id), String(action)),
      place: (id, place) =>
        ipcRenderer.send("browser:place", String(id), {
          visible: !!place?.visible,
          x: Number(place?.x),
          y: Number(place?.y),
          width: Number(place?.width),
          height: Number(place?.height),
          zoom: Number(place?.zoom),
          focus: !!place?.focus,
          pinch: !!place?.pinch,
          radius: Number(place?.radius) || 0,
        }),
      snapshot: (id) => ipcRenderer.invoke("browser:snapshot", String(id)),
      close: (id) => ipcRenderer.send("browser:close", String(id)),
      onState: listen("browser:state"),
      onPinch: listen("browser:pinch"),
      onNewWindow: (fn) => {
        if (typeof fn !== "function") return () => {};
        const handler = (_event, url) => fn(String(url));
        ipcRenderer.on("browser:new-window", handler);
        return () => ipcRenderer.removeListener("browser:new-window", handler);
      },
    },
  });
}
