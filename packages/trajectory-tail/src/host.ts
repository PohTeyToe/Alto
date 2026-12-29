// The trace host: one session's trace (trace.ts) served over Statewire on this machine, for the viewer and any other
// Statewire client, with the tailer's ingest beside it. It converts the session's own trajectory to the transcript tree
// here (@assistant-ui/trajectory/tree, its code highlighted), a step at a time, so a page only draws. It listens on
// 127.0.0.1 only and answers only requests that name it as 127.0.0.1 or localhost, from no page but its own.
//
//   Routes           POST /files/<path>/chunks   the tailer's chunk of a file (path: its place in ~/.claude/projects,
//                                                one URL segment); Offset, Prefix-Digest, Complete, Restart headers;
//                                                the tailer's bearer token
//                    GET  /files/<path>/chunks   { acked }: where the tailer sends from
//                    GET  /blobs/<digest>        a tool output in full, where a step shows its first 16K characters
//                    GET  /, /assets/<file>      the viewer (viewer/dist), and /__alto/fonts/<file> its fonts: the
//                                                viewer's one root-absolute URL (alto-ui's fonts.css), so under a
//                                                path (serve.ts) the server's root answers it
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { resource } from "@assistant-ui/tap";
import { useEffect } from "react";
import { StatewireReject, getStateHost, serveHost, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { serve } from "statewire/node";
import { publisher } from "./publisher.ts";
import type { Trace } from "./trace.ts";
import type { Commands, State } from "./wire.ts";

const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm" };

/** A file of `from` (the viewer's build, alto-ui's fonts) by its path there; nothing outside it. */
export function staticFile(name: string, from: string): Response {
  const path = join(from, name);
  if (!path.startsWith(`${from}/`) || !existsSync(path)) return new Response("Not found", { status: 404 });
  return new Response(readFileSync(path), { headers: { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": name === "index.html" ? "no-cache" : "max-age=31536000, immutable" } });
}

interface HostOptions {
  trace: Trace;
  /** The tailer's bearer token for POST /files. */
  token: string;
  /** The built viewer (viewer/dist), and alto-ui's fonts folder, which its CSS loads some faces from (/__alto/fonts). */
  viewer: string;
  fonts: string;
  /** Whole tool outputs by digest, and the chunk documents mounted: the publisher's, read by the routes and commands. */
  blobs: Map<string, string>;
  mounted: Set<string>;
}

const TraceHost = resource(({ trace, token, viewer, fonts, blobs, mounted }: HostOptions) => {
  const [state] = useStatewireState<State>(() => ({ info: null, tree: null, chunks: [], ingest: { bytes: 0, lines: 0, at: null } }));
  useEffect(() => publisher(trace, state, getStateHost(state)!, blobs, mounted), [trace, state, blobs, mounted]);

  const keysOf = (keys: unknown): [string, string][] => {
    if (!Array.isArray(keys) || !keys.every((k) => Array.isArray(k) && k.length === 2 && k.every((x) => typeof x === "string"))) throw new StatewireReject("keys: [trajectory id, chunk][]", { code: "bad-keys" });
    return keys as [string, string][];
  };
  const commands = useStatewireCommands<Commands>({
    include(keys) {
      for (const key of keysOf(keys)) {
        if (!mounted.has(key.join("\0"))) throw new StatewireReject("no such chunk", { code: "no-chunk" });
        this.attach.include("default", key);
      }
    },
    exclude(keys) {
      for (const key of keysOf(keys)) this.attach.exclude("default", key);
    },
  });

  const file = (name: string, from = viewer) => staticFile(name, from);
  const routes: StatewireHost.Route[] = [
    {
      method: "POST",
      path: "/files/:path/chunks",
      handler: async (request, { params }) => {
        if (request.headers.get("authorization") !== `Bearer ${token}`) return new Response(null, { status: 401 });
        const offset = Number(request.headers.get("offset"));
        if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ error: "offset" }, { status: 400 });
        const bytes = new Uint8Array(await request.arrayBuffer());
        try {
          const answer = trace.accept(params.path!, offset, bytes, { digest: request.headers.get("prefix-digest") ?? undefined, complete: request.headers.get("complete") === "1", restart: request.headers.get("restart") === "1" });
          return Response.json(answer.status === 200 ? { acked: answer.acked } : { expected: answer.expected, ...(answer.reason && { reason: answer.reason }) }, { status: answer.status });
        } catch {
          return Response.json({ error: "not-in-session" }, { status: 400 });
        }
      },
    },
    { method: "GET", path: "/files/:path/chunks", handler: (_, { params }) => Response.json({ acked: trace.acked(params.path!) }) },
    {
      method: "GET",
      path: "/blobs/:digest",
      handler: (_, { params }) => {
        const text = blobs.get(params.digest!);
        return text === undefined ? new Response("Not found", { status: 404 }) : new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
      },
    },
    { method: "GET", path: "/", handler: () => file("index.html") },
    { method: "GET", path: "/assets/:file", handler: (_, { params }) => file(join("assets", params.file!)) },
    { method: "GET", path: "/__alto/fonts/:file", handler: (_, { params }) => file(params.file!, fonts) },
  ];
  return { state, commands, routes };
});

export interface TraceHandler {
  /** Serves the trace's routes at the root (`/`, `/stream`, `/frames`, `/files/…`, `/blobs/…`, `/assets/…`). */
  handler: (request: Request) => Promise<Response>;
  /** The tailer's bearer token for POST /files. */
  token: string;
  close(): Promise<void>;
}

/** `trace`'s Statewire host as a fetch handler, for a server of one trace (`listen`) or of many (serve.ts). */
export function traceHandler(trace: Trace, { viewer, fonts, allowedOrigins }: { viewer: string; fonts: string; allowedOrigins: string[] }): TraceHandler {
  const token = randomBytes(24).toString("hex");
  const handler = serveHost(TraceHost({ trace, token, viewer, fonts, blobs: new Map(), mounted: new Set() }), { allowedOrigins });
  return { handler, token, close: () => handler.close() };
}

/** Only this machine's names for `port` pass (DNS rebinding), and only its own pages' origins. */
export function localOnly(port: number, handler: (request: Request) => Promise<Response>) {
  const origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  return {
    origins,
    handler: async (request: Request) => {
      // Another site's page can name this port under its own hostname (DNS rebinding): only this machine's names pass.
      if (!hosts.has(request.headers.get("host") ?? "")) return new Response("Wrong host", { status: 421 });
      const origin = request.headers.get("origin");
      if (origin && !origins.includes(origin)) return new Response("Wrong origin", { status: 403 });
      return handler(request);
    },
  };
}

/** Bind first so the host check and every trace's origins use the port chosen for `--port 0`. */
export async function listenLocal(port: number, handler: (request: Request) => Promise<Response>) {
  const listening = await serve((request) => local.handler(request), { port, hostname: "127.0.0.1" });
  const local = localOnly(listening.port, handler);
  return { url: local.origins[0]!, origins: local.origins, close: listening.close };
}

export interface Listening {
  url: string;
  token: string;
  close(): Promise<void>;
}

/** Serves `trace` on 127.0.0.1:`port`. */
export async function listen(trace: Trace, { port, viewer, fonts }: { port: number; viewer: string; fonts: string }): Promise<Listening> {
  let served: TraceHandler;
  const listening = await listenLocal(port, (request) => served.handler(request));
  try {
    served = traceHandler(trace, { viewer, fonts, allowedOrigins: listening.origins });
  } catch (error) {
    await listening.close();
    throw error;
  }
  return {
    url: listening.url,
    token: served.token,
    close: async () => {
      await listening.close();
      await served.close();
    },
  };
}
