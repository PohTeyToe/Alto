/// <reference lib="webworker" />
import { COMPANION_RELAY, companionOrigin } from "../config";
import { agentSource } from "../inject.ts";
import { withAgent } from "../page-html.ts";
import { toResponse, type RemoteMeta, type StoredResponse } from "../store";
import { NULL_BODY } from "../../../../packages/app-bundle/src/swbn/range";
import { fetchOnAppServer } from "../../../../packages/protocol/src/remote-app-url";
import type { EmptyMessage, EmptyReason } from "../../../../packages/protocol/src/empty-reason";
import { APP_ORIGIN } from "./origin";

declare const self: ServiceWorkerGlobalScope;

const COMPANION_ORIGIN = APP_ORIGIN ? undefined : companionOrigin(self.location.origin);
let cachedAgent: { parent: string | null; script: string } | undefined;

/**
 * The agent for this origin's pages (agentSource): they run only in a frame the boot page put them in, one a page of
 * this origin made, or one the recorded parent opened directly. With it, the responder that hands the app's companion
 * origin its bundle.
 */
function agent(parent: string | null): string {
  if (cachedAgent?.parent !== parent) {
    cachedAgent = { parent, script: agentSource(parent, COMPANION_ORIGIN) };
  }
  return cachedAgent.script;
}

/** Who asks for a file: a fetch event, or a page that saves one (saveFile). */
export type Asker = Pick<FetchEvent, "request" | "clientId" | "resultingClientId" | "waitUntil">;

/**
 * Serves a path of an app from a URL: the same path on its server, read straight from it (fetchOnAppServer: CORS, so
 * the server must send Access-Control-Allow-Origin: *; AUI-889, no proxy). HTML documents get the log/location agent,
 * unless `save`d.
 */
export async function serveRemote(app: RemoteMeta, url: URL, parent: string | null, save = false): Promise<Response> {
  const upstream = new URL(url.pathname + url.search, app.base);
  let res: Response;
  try {
    res = await fetchOnAppServer(app.base, upstream);
  } catch (error) {
    return text(502, `Alto: ${error instanceof Error ? error.message : String(error)}`);
  }
  const status = res.status;
  const type = res.headers.get("content-type") ?? "application/octet-stream";
  const headers = { "content-type": type, "x-content-type-options": "nosniff" };
  if (NULL_BODY.has(status)) return new Response(null, { status, headers });
  if (!save && isDocument(type)) {
    const page = withAgent(await res.text(), type, headers, { source: agent(parent) });
    return new Response(page.html, { status, headers: page.headers });
  }
  return new Response(res.body, { status, headers });
}

/**
 * A page that runs the app's scripts, whatever its status (an error page is a page): HTML, or XHTML. Each gets the
 * agent first, which stops it outside the frame its boot page made. (SVG still gets none: frame-policy.md.)
 */
export function isDocument(type: string | undefined): boolean {
  return /^\s*(text\/html|application\/xhtml\+xml)\s*(;|$)/i.test(type ?? "");
}

/**
 * Serves a stored response. Pages (isDocument) get the log/location agent, or on a companion origin, which has no
 * shell, the relay that lets this worker ask the app for its pin again (companionRelay).
 */
export async function serve(record: StoredResponse, range: string | null, parent: string | null): Promise<Response> {
  const type = Object.entries(record.headers).find(
    ([k]) => k.toLowerCase() === "content-type",
  )?.[1];
  if (!type || !isDocument(type) || NULL_BODY.has(record.status)) {
    return toResponse(record, range);
  }
  // The app's own Content-Security-Policy headers are kept, each letting the agent's one script run (withAgent).
  const page = withAgent(new TextDecoder().decode(record.body), type, record.headers, APP_ORIGIN ? { src: COMPANION_RELAY } : { source: agent(parent) });
  return new Response(page.html, { status: record.status, headers: page.headers });
}

export function text(status: number, body: string) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/**
 * Hands a request to the page that made it. The Next.js adapter
 * sends route handler requests to the app's server Worker through the backend
 * handle, or runs the server module itself, and model calls to the shell's AI.
 * The response streams back over a MessagePort.
 */
export async function relayToPage(event: Asker): Promise<Response> {
  const request = event.request;
  const client = event.clientId ? await self.clients.get(event.clientId) : undefined;
  if (!client || client.type !== "window") return text(503, "Alto: only the app's page can reach its server.");
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
  const { port1, port2 } = new MessageChannel();
  return new Promise<Response>((resolve) => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    let settled = false;
    let open = true;
    // Firefox ends a worker 30 s after its last event, or 60 s with one still open, and the reader of an answer it was
    // streaming sees a normal end. The port's messages are no events, but a message from the page to its worker is one:
    // the page's agent is asked for it for as long as the request is open.
    const asking = setInterval(async () => {
      // Looked up each time: the page can go without this worker hearing of it, and a message to one in Chrome's
      // back-forward cache would drop it from there.
      const page = await self.clients.get(client.id);
      if (page && open && !request.signal?.aborted) page.postMessage({ type: "alto:keep-alive" });
      else clearInterval(asking);
    }, 15_000);
    const close = () => {
      open = false;
      port1.close();
    };
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => void (controller = c),
      cancel: () => {
        port1.postMessage({ op: "abort" });
        close();
      },
    });
    // For a page that doesn't listen: one that does says "ack" at once, and its handler may take longer. A page built
    // with an SDK from before that word has this minute for its answer.
    const timer = setTimeout(() => {
      open = false;
      finish(text(504, "Alto: the app's page did not answer."));
    }, 60_000);
    const finish = (res: Response) => {
      clearTimeout(timer);
      if (!settled) resolve(res);
      settled = true;
    };
    request.signal?.addEventListener("abort", () => port1.postMessage({ op: "abort" }), { once: true });
    port1.onmessage = (e) => {
      const m = e.data as { op: string; status?: number; statusText?: string; headers?: [string, string][]; data?: ArrayBuffer; message?: string };
      if (m.op === "ack") clearTimeout(timer);
      else if (m.op === "head") {
        const status = m.status && m.status >= 200 && m.status <= 599 ? m.status : 502;
        finish(new Response(NULL_BODY.has(status) ? null : stream, { status, statusText: m.statusText, headers: m.headers }));
      } else if (m.op === "chunk" && m.data) controller?.enqueue(new Uint8Array(m.data));
      else if (m.op === "end") {
        controller?.close();
        close();
      } else if (m.op === "error") {
        if (settled) controller?.error(new Error(m.message));
        else finish(text(502, `Alto: ${m.message}`));
        close();
      }
    };
    client.postMessage(
      { type: "alto:server-fetch", url: request.url, method: request.method, headers: [...request.headers], body },
      body ? [port2, body] : [port2],
    );
  });
}

/**
 * A navigation to a file of no known type (application/octet-stream): every browser saves one, but WebKit takes that
 * type for HTML when it comes from here, and shows the file as text in the app's place. A type it has no name for it saves.
 */
export function asFile(res: Response): Response {
  if (!/^application\/octet-stream\b/i.test(res.headers.get("content-type") ?? "")) return res;
  const headers = new Headers(res.headers);
  headers.set("content-type", "application/x-download");
  return new Response(res.body, { status: res.status, headers });
}

/** The page that tells a parent to boot the app the long way, and why (EmptyReason). Opened by itself, it says what index.html does. */
export function emptyPage(reason: EmptyReason): Response {
  const message = JSON.stringify({ type: "alto:empty", reason } satisfies EmptyMessage);
  return new Response(
    `<!doctype html><title>Alto sandbox</title><body><script>if(parent!==window)parent.postMessage(${message},"*");else document.body.textContent="No app is loaded in this sandbox. Open one from Alto."</script>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
  );
}
