// The shell's end of an app's port (packages/sdk). An app's own data never comes here: backend.fetch's data
// calls and backend.connect go straight from the app's origin to the host they reach, with the app's own token
// (DBAT: @alto-os/sdk's ownCall, and workers/dashboard/app-direct.ts on the cloud's side). What the port carries:
//
//   - Alto's controls (@alto-os/sdk's controlCall): /actors and /trash, a file's _info, _members, _profiles,
//     _upgrade, _invite and _join, and what only the shell does (shellOnlyCall). They go to
//     /api/cloud/app/v1/<path> on this origin with the app's token and its running build, which the shell adds
//     itself, or to the host a file is on (the LiveWorker router, src/runtime/live-workers/hosts.ts, which also picks a
//     new file's host). The frame never sees that token.
//   - "seen": what one of the app's own calls answered (its status, the role it says, an AI call refused), for the
//     shell's notices; an AI refusal is checked with the cloud (aiRefusedSince), never taken on the app's word.
//   - Data calls and sockets from an app built on @assistant-ui/appos 0.0.34 or older, before the direct calls, relayed as
//     before (doSocket, deprecated: removed Jan 14, 2027).
//
// The direct calls get only the build they name from the shell (uploadedBuild, sandbox.ts's alto:dbat-build).

import { CloudError } from "../../platform/cloud/request";
import { parseLiveWorkerId } from "../../lib/live-workers/model";
import { AI_REFUSED_HEADER, AI_SINCE_HEADER, ROLE_CAP_PARAM, ROLE_HEADER } from "../../../../../packages/protocol/src/cloud-headers";
import { ensureUploaded } from "../../apps/install/cloud-bundles";
import { type BackendApp, buildOf, uploadOf } from "./app";
import { backendUrl, pathOf, checkSignedIn, token, signed } from "./cloud";
import { aiRefusedSince, type Access, liveWorkerOf, accessOf } from "./access";
import { frameRequest, type FrameRequest } from "./requests";

type Message =
  | FrameRequest
  | { op: "abort"; id: number }
  /** @deprecated The socket relay, for apps on @assistant-ui/appos 0.0.34 and older; removed Jan 14, 2027 (doSocket). */
  | { op: "ws"; id: number; path: string; protocols: string[] }
  | { op: "ws-send"; id: number; data: string | ArrayBuffer }
  | { op: "ws-close"; id: number; code?: number; reason?: string }
  /** One of the app's own calls, made straight to its host (@alto-os/sdk ownCall): what its answer said. */
  | { op: "seen"; id?: undefined; path: string; status: number; error?: string; "x-alto-role"?: string; "x-alto-ai-refused"?: string; "x-alto-ai-since"?: string };

export interface BackendFrame {
  /** An update may replace the bundle while the frame runs. */
  current(): Promise<BackendApp>;
  onAiRefused?(refused: string): void;
  onAccess?(access: Access): void;
  onShareCall?(liveWorker: string): void;
  /** Embedded files run as a viewer at most. */
  cap?: "viewer";
  /** A link's first press must precede creating a file or using a server with network access. */
  started(making: boolean): Promise<void>;
  /** Creates the frame's own file on its first change, if it began in the page. */
  begun?(): Promise<string | undefined>;
}

export function serveBackend(port: MessagePort, frame: BackendFrame): () => void {
  const { current, onAiRefused, onAccess, cap } = frame;
  const aborts = new Map<number, AbortController>();
  const sockets = new Map<number, WebSocket>();
  const send = (m: unknown, transfer: Transferable[] = []) => port.postMessage(m, transfer);

  async function doFetch(m: FrameRequest) {
    const abort = new AbortController();
    aborts.set(m.id, abort);
    try {
      const { signal } = abort;
      const { path, res: answer } = await frameRequest(m, frame, signal);
      if (signal.aborted) {
        void answer.body?.cancel().catch(() => {});
        return;
      }
      // Access checks clone error bodies. Stop both branches even when a host ignores cancellation.
      const res = !answer.ok && answer.body ? new Response(answer.body.pipeThrough(new TransformStream(), { signal }), answer) : answer;
      const refused = res.headers.get(AI_REFUSED_HEADER);
      const since = res.headers.get(AI_SINCE_HEADER);
      if (refused) onAiRefused?.(refused);
      const access = await accessOf(res, path);
      if (signal.aborted) {
        void res.body?.cancel().catch(() => {});
        return;
      }
      if (access) onAccess?.(access);
      // For the shell, not the app: the page hears its role through alto.onAccess.
      const headers = [...res.headers].filter(([k]) => !/^x-alto-(ai-|role$)/i.test(k));
      send({ op: "head", id: m.id, status: res.status, statusText: res.statusText, headers });
      if (res.body) {
        const chunks = new WritableStream<Uint8Array>({
          write: (data) => send({ op: "chunk", id: m.id, data }, [data.buffer]),
        });
        await res.body.pipeTo(chunks, { signal });
      }
      if (signal.aborted) return;
      send({ op: "end", id: m.id });
      // A streamed server response makes its model calls as it streams: once it ends, was one refused?
      if (onAiRefused && !refused && since && !res.headers.get("content-length")) {
        const app = await current();
        void aiRefusedSince(app.did, since).then((r) => r && onAiRefused(r));
      }
    } catch (e) {
      if (!abort.signal.aborted) send({ op: "error", id: m.id, code: "network", message: e instanceof Error ? e.message : String(e) });
    } finally {
      aborts.delete(m.id);
    }
  }

  /**
   * @deprecated The shell's relay of backend.connect, for apps built on @assistant-ui/appos 0.0.34 and older, whose sockets
   * still come here; a newer client opens its socket straight to the host (@alto-os/sdk directSocket). Removed on
   * Jan 14, 2027, a release after the direct calls.
   */
  async function doSocket(m: Extract<Message, { op: "ws" }>) {
    const url = backendUrl(m.path);
    const path = url ? pathOf(url) : "";
    // A dial the app closes (or the frame leaving) aborts: its awaits cross tasks, and no socket is made after them.
    const abort = new AbortController();
    aborts.set(m.id, abort);
    try {
      if (!url) throw new CloudError("bad-path", "Not a backend path.");
      const liveWorker = /^\/actor\/([^/?]+)/.exec(path);
      if (liveWorker && parseLiveWorkerId(liveWorker[1])?.host !== "cloud") {
        throw new CloudError("unsupported", "Live connections reach only live files in the cloud for now.");
      }
      const app = await current();
      await checkSignedIn();
      const [, hash] = await Promise.all([
        token(app.did),
        buildOf(app),
        ensureUploaded(app.did, uploadOf(app)),
      ]);
      // The proof names the dial as an https request (its htu), so it is signed for the URL as it is here.
      const dialed = new URL(url);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("alto_v", encodeURIComponent(app.version ?? "0"));
      if (app.build !== undefined) url.searchParams.set("alto_b", String(app.build));
      url.searchParams.set("alto_h", hash);
      if (cap) url.searchParams.set(ROLE_CAP_PARAM, cap);
      const own = (Array.isArray(m.protocols) ? m.protocols : []).filter(
        (p) => typeof p === "string" && /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(p) && !p.startsWith("alto"),
      );
      // Signed last, after the upload: a proof lives a minute, and a big bundle on a slow link takes longer.
      const { bearer, proof } = await signed(app.did, "GET", dialed);
      if (abort.signal.aborted) return send({ op: "ws-close", id: m.id, code: 1000, reason: "", clean: true });
      const ws = new WebSocket(url, ["alto", `alto.bearer.${bearer}`, `alto.dpop.${proof}`, ...own]);
      ws.binaryType = "arraybuffer";
      sockets.set(m.id, ws);
      ws.onopen = () => {
        const liveWorker = liveWorkerOf(path);
        onAccess?.({ state: "ok", ...(liveWorker && { liveWorker }) });
        send({ op: "ws-open", id: m.id, protocol: ws.protocol === "alto" ? "" : ws.protocol });
      };
      ws.onmessage = (e) => send({ op: "ws-message", id: m.id, data: e.data });
      ws.onclose = (e) => {
        sockets.delete(m.id);
        send({ op: "ws-close", id: m.id, code: e.code, reason: e.reason, clean: e.wasClean });
      };
    } catch (e) {
      const code = (e as { code?: string })?.code;
      const liveWorker = liveWorkerOf(path);
      if (code === "signed-out" || code === "unreachable") onAccess?.({ state: code, ...(liveWorker && { liveWorker }) });
      send({ op: "error", id: m.id, code: code ?? "network", message: e instanceof Error ? e.message : String(e) });
    } finally {
      aborts.delete(m.id);
    }
  }
  /**
   * What one of the app's own calls found (it went straight to the host, so the shell only hears of it): the access
   * it says, for the shell's notices, and an AI call the host refused, which the shell checks with the cloud itself
   * (aiRefusedSince) rather than take the app's word.
   */
  async function seen(m: Extract<Message, { op: "seen" }>) {
    if (typeof m.path !== "string" || typeof m.status !== "number") return;
    const path = m.path.slice(0, 4096);
    const headers = new Headers();
    const role = m["x-alto-role"];
    if (typeof role === "string") headers.set(ROLE_HEADER, role.slice(0, 32));
    const error = typeof m.error === "string" ? m.error.slice(0, 64) : undefined;
    const status = m.status >= 200 && m.status <= 599 ? m.status : 500;
    const access = await accessOf(new Response(error ? JSON.stringify({ error }) : null, { status, headers }), path);
    if (access) onAccess?.(access);
    const since = m["x-alto-ai-since"] ?? (m["x-alto-ai-refused"] !== undefined ? String(Date.now() - 60_000) : undefined);
    if (onAiRefused && typeof since === "string" && /^\d{1,16}$/.test(since)) {
      const app = await current();
      void aiRefusedSince(app.did, since).then((r) => r && onAiRefused(r));
    }
  }

  port.onmessage = (e: MessageEvent<Message>) => {
    const m = e.data;
    if (m && typeof m === "object" && m.op === "seen") return void seen(m);
    if (!m || typeof m !== "object" || typeof m.id !== "number") return;
    switch (m.op) {
      case "fetch":
        void doFetch(m);
        break;
      case "abort":
        aborts.get(m.id)?.abort();
        aborts.delete(m.id);
        break;
      // The deprecated socket relay (doSocket), until Jan 14, 2027.
      case "ws":
        void doSocket(m);
        break;
      case "ws-send": {
        const ws = sockets.get(m.id);
        if (ws?.readyState === WebSocket.OPEN && (typeof m.data === "string" || m.data instanceof ArrayBuffer)) ws.send(m.data);
        break;
      }
      case "ws-close":
        if (!sockets.has(m.id)) aborts.get(m.id)?.abort();
        try {
          sockets.get(m.id)?.close(typeof m.code === "number" ? m.code : undefined, typeof m.reason === "string" ? m.reason : undefined);
        } catch {
          sockets.get(m.id)?.close();
        }
        break;
    }
  };
  port.start();
  return () => {
    for (const a of aborts.values()) a.abort();
    for (const ws of sockets.values()) ws.close();
    aborts.clear();
    sockets.clear();
    port.close();
  };
}
