// The shell's side of a live file (protocol.ts): the dashboard page holds the
// WebSocket to the cloud, with the link's key, and relays the file's messages
// to the app's frame over a MessagePort. The frame gets the file's link to
// share, but syncing needs nothing from it. The socket reconnects by itself;
// every new connection starts with a welcome that carries the file as it is,
// so the SDK can resend a write that was lost.
import { FILE_KEY_PROTOCOL, FILE_PROTOCOL, type FileMessage } from "./protocol";

export function serveLiveFile(port: MessagePort, file: { id: string; key: string }): () => void {
  let ws: WebSocket | undefined;
  let closed = false;
  let delay = 500;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let told = false;
  const toFrame = (m: FileMessage) => port.postMessage(m);

  const open = () => {
    if (closed) return;
    const url = `${location.origin.replace(/^http/, "ws")}/api/cloud/files/${file.id}/connect`;
    const sock = new WebSocket(url, [FILE_PROTOCOL, FILE_KEY_PROTOCOL + file.key]);
    ws = sock;
    let opened = false;
    sock.onopen = () => {
      opened = true;
      told = false;
      delay = 500;
    };
    sock.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      try {
        toFrame(JSON.parse(e.data) as FileMessage);
      } catch {
        /* not JSON */
      }
    };
    sock.onclose = (e) => {
      if (ws === sock) ws = undefined;
      if (closed) return;
      if (e.code === 4000) {
        toFrame({ t: "error", code: "gone", message: "This file no longer exists." });
        return;
      }
      if (!opened && !told) {
        // Refused (an unknown file or a wrong key answers 404) or offline: say so once, keep trying.
        told = true;
        toFrame({ t: "error", code: "offline", message: "Can't reach this file right now. Retrying…" });
      }
      retry = setTimeout(open, delay);
      delay = Math.min(delay * 2, 30_000);
    };
  };

  port.onmessage = (e: MessageEvent) => {
    const m = e.data as { t?: string; data?: unknown } | null;
    if (m?.t === "put" && typeof m.data === "string" && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: "put", data: m.data }));
    } else if (m?.t === "close") {
      dispose();
    }
  };
  port.start();
  open();

  function dispose() {
    closed = true;
    clearTimeout(retry);
    ws?.close(1000, "closed");
    port.close();
  }
  return dispose;
}
