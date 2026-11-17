// The Browser's pages (WebContentsViews on the browser partition) get this
// preload and nothing else: it exposes nothing to the page. In the canvas
// layout a trackpad pinch (a ctrl+wheel) over the page zooms the appOS
// canvas, as it does over app frames: main says when (browser:pinch-mode),
// and this sends the pinch there instead of the page. Main checks the sender.

const { ipcRenderer } = require("electron");

let pinch = false;
ipcRenderer.on("browser:pinch-mode", (_event, on) => {
  pinch = on === true;
});

window.addEventListener(
  "wheel",
  (e) => {
    if (!pinch || !e.ctrlKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ipcRenderer.send("browser:pinch", {
      x: Number(e.clientX),
      y: Number(e.clientY),
      deltaY: Number(e.deltaY),
      deltaMode: Number(e.deltaMode),
    });
  },
  { capture: true, passive: false },
);
