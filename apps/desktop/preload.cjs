// The bridge the appOS shell page gets: terminals, nothing else.
// Exposed only when this is the top-level page on the appOS shell origin;
// sandboxed app frames (other origins, never preloaded) cannot reach it.
// main.cjs checks every call's sender again. See its header comment.

const { contextBridge, ipcRenderer } = require("electron");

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
    version: 1,
    platform: process.platform,
    terminal: {
      open: (id, cols, rows) => ipcRenderer.invoke("term:open", String(id), Number(cols), Number(rows)),
      write: (id, data) => ipcRenderer.send("term:write", String(id), String(data)),
      resize: (id, cols, rows) => ipcRenderer.send("term:resize", String(id), Number(cols), Number(rows)),
      close: (id) => ipcRenderer.send("term:close", String(id)),
      onData: listen("term:data"),
      onExit: listen("term:exit"),
    },
  });
}
