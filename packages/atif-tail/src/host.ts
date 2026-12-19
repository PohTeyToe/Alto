// The trace host: one session's trace (trace.ts) served over Statewire on this machine, for the viewer and any other
// Statewire client, with the tailer's ingest beside it. It listens on 127.0.0.1 only and answers only requests that
// name it as 127.0.0.1 or localhost, from no page but its own.
//
//   State (the main document)
//     { meta, sessions,                        the session's document, as the folds make it, without steps:
//       trajectories: { <id>: {                  one per log (the session's own, its sub-agents')
//         header,                                the trajectory without its steps: status, totals, title, model
//         chunks: [{ key, from, to, digest }],   its sealed steps: 64 at a time, each a keyed document
//         tail: Step[] } },                      the steps after them, kept as they change
//       ingest: { bytes, lines, at } }
//   Keyed documents  ["<trajectory id>", "<n>"] → { steps: Step[] }: chunk n, steps from..to-1. A client includes
//                    the ones it shows (include / exclude). A sealed chunk is mounted again whole when one of its steps
//                    changes (a late tool result, a rewind past it).
//   Commands         include(keys), exclude(keys)
//   Routes           POST /files/<path>/chunks   the tailer's chunk of a file (path: its place in ~/.claude/projects,
//                                                one URL segment); Offset, Prefix-Digest, Complete, Restart headers;
//                                                the tailer's bearer token
//                    GET  /files/<path>/chunks   { acked }: where the tailer sends from
//                    GET  /blobs/<digest>        a tool output in full, where a step holds its first 16K characters
//                    GET  /, /assets/<file>      the viewer (viewer/dist), and /__alto/fonts/<file> its fonts: the
//                                                viewer's one root-absolute URL (alto-ui's fonts.css), so under a
//                                                path (serve.ts) the server's root answers it
//
// A step's tool output past OUTPUT_LIMIT characters is cut there, with truncated_fields.text naming the whole as a
// blob (ATIF's BlobReference): the host holds the whole in memory and serves it at /blobs. An image's or document's
// inline bytes (a `data:` URI) are not sent at all: its source keeps the media type and size_bytes, and
// truncated_fields.source says they were left out (an image's width and height under extensions["atif-tail"]).
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { resource } from "@assistant-ui/tap";
import { useEffect } from "react";
import { StatewireReject, getStateHost, serveHost, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { serve } from "statewire/node";
import type { DocumentMeta, OutputContentPart, SessionRecord, Step, TrajectoryWithSteps } from "atif-ui/atif";
import type { Trace, TraceLog } from "./trace.ts";

export const CHUNK = 64;
/** A step's tool output is cut to this many characters; the rest is a blob. */
export const OUTPUT_LIMIT = 16_384;
/** Seal a chunk once this many steps follow it even when some of its calls haven't answered (a background task). */
const UNSETTLED_SEAL = 448;
/** The header (totals, status) is worked out over all steps: at most this often. */
const HEADER_MS = 1000;

export type ChunkRef = { key: [string, string]; from: number; to: number; digest: string };
export type Header = Omit<TrajectoryWithSteps, "steps">;
export interface State {
  meta: DocumentMeta | null;
  sessions: SessionRecord[];
  trajectories: Record<string, { header: Header | null; chunks: ChunkRef[]; tail: Step[] }>;
  ingest: { bytes: number; lines: number; at: string | null };
}
export type Commands = {
  include(keys: [string, string][]): void;
  exclude(keys: [string, string][]): void;
};

const settled = (s: Step) => (s.actions ?? []).every((a) => a.output !== undefined || a.end_time !== undefined || a.task_detached);
const digestOf = (text: string) => createHash("sha256").update(text).digest("hex");

/** An image's width and height from its first bytes: PNG, GIF, WebP and JPEG. */
function sizeOf(b: Buffer): { width: number; height: number } | undefined {
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 10 && b.toString("latin1", 0, 3) === "GIF") return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length >= 30 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") {
    const kind = b.toString("latin1", 12, 16);
    if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8L") {
      const bits = b.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let at = 2; at + 9 < b.length; ) {
      if (b[at] !== 0xff) return undefined;
      const marker = b[at + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) };
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  return undefined;
}

/**
 * An image or document part carried inline (a `data:` URI: a Read of a screenshot, a pasted image) without its bytes,
 * which no viewer draws: its media type and size stay, with the image's width and height when its header gives them.
 */
function withoutBytes(part: OutputContentPart) {
  const uri = part.source?.uri;
  if (!uri?.startsWith("data:")) return;
  const comma = uri.indexOf(",");
  const bytes = uri.slice(0, comma).endsWith(";base64") ? Buffer.from(uri.slice(comma + 1), "base64") : Buffer.from(decodeURIComponent(uri.slice(comma + 1)));
  const size = part.type === "image" ? sizeOf(bytes) : undefined;
  const { uri: _, ...source } = part.source!;
  part.source = { ...source, size_bytes: bytes.length };
  part.truncated_fields = { ...part.truncated_fields, source: { original_bytes: uri.length, strategy: "omitted" } };
  if (size) part.extensions = { ...part.extensions, "atif-tail": { ...part.extensions?.["atif-tail"], ...size } };
}

/** What the host shows of a step: a copy, its long tool outputs cut (the whole goes to `blobs`), its images' bytes left out. */
function shown(step: Step, blobs: Map<string, string>): Step {
  const copy = structuredClone(step);
  for (const part of copy.content ?? []) withoutBytes(part);
  for (const action of copy.actions ?? []) {
    for (const part of action.output ?? []) {
      withoutBytes(part);
      if (typeof part.text !== "string" || part.text.length <= OUTPUT_LIMIT) continue;
      const digest = digestOf(part.text);
      blobs.set(digest, part.text);
      part.truncated_fields = { ...part.truncated_fields, text: { original_bytes: Buffer.byteLength(part.text), strategy: "head", blob: { digest: `sha256:${digest}`, uri: `blobs/${digest}`, media_type: "text/plain", size_bytes: Buffer.byteLength(part.text) } } };
      part.text = part.text.slice(0, OUTPUT_LIMIT);
    }
  }
  return copy;
}

/** Keeps `state` (and the chunk documents) in step with the trace's folds. */
function publisher(trace: Trace, state: State, host: StatewireHost.StateHost, blobs: Map<string, string>, mounted: Set<string>) {
  const version = new WeakMap<Step, number>();
  const published = new Map<string, { chunks: { steps: Step[]; versions: number[] }[]; tail: Step[]; versions: number[] }>();
  let headerAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let headerTimer: ReturnType<typeof setTimeout> | undefined;
  const v = (s: Step) => version.get(s) ?? 0;

  const publishLog = (log: TraceLog) => {
    const tid = log.trajectoryId;
    const fold = log.ingest.fold;
    const { changed, removed } = fold.takeChanges();
    for (const s of changed) version.set(s, v(s) + 1);
    const steps = fold.steps;
    let pub = published.get(tid);
    if (!pub) published.set(tid, (pub = { chunks: [], tail: [], versions: [] }));
    // Read back through the state, not the value assigned: changes go through Statewire's draft.
    state.trajectories[tid] ??= { header: null, chunks: [], tail: [] };
    const t = state.trajectories[tid]!;

    let sealed = Math.min(pub.chunks.length, Math.floor(steps.length / CHUNK));
    while ((sealed + 2) * CHUNK <= steps.length) {
      const range = steps.slice(sealed * CHUNK, (sealed + 1) * CHUNK);
      if (!range.every(settled) && steps.length - (sealed + 1) * CHUNK < UNSETTLED_SEAL) break;
      sealed++;
    }
    // Chunks whose steps aren't the ones published (new, changed, moved) are mounted again.
    const touched = new Set<number>();
    if (removed) for (let i = 0; i < sealed; i++) touched.add(i);
    else for (const s of changed) if (s.step_id) touched.add(Math.floor((s.step_id - 1) / CHUNK));
    for (let i = pub.chunks.length; i < sealed; i++) touched.add(i);
    for (const i of [...touched].filter((i) => i < sealed).sort((a, b) => a - b)) {
      const range = steps.slice(i * CHUNK, (i + 1) * CHUNK);
      const was = pub.chunks[i];
      if (was && was.steps.every((s, j) => s === range[j] && was.versions[j] === v(s))) continue;
      const value = { steps: range.map((s) => shown(s, blobs)) };
      const key: [string, string] = [tid, String(i)];
      host.mount("default", value, { key });
      mounted.add(key.join("\0"));
      pub.chunks[i] = { steps: range, versions: range.map(v) };
      t.chunks[i] = { key, from: i * CHUNK, to: i * CHUNK + range.length, digest: digestOf(JSON.stringify(value)) };
    }
    for (let i = sealed; i < pub.chunks.length; i++) {
      host.unmount("default", [tid, String(i)]);
      mounted.delete(`${tid}\0${i}`);
    }
    if (pub.chunks.length > sealed) {
      pub.chunks.length = sealed;
      t.chunks.splice(sealed);
    }

    const tail = steps.slice(sealed * CHUNK);
    if (removed || tail[0] !== pub.tail[0] || tail.length < pub.tail.length) {
      t.tail = tail.map((s) => shown(s, blobs));
    } else {
      for (let i = 0; i < tail.length; i++) {
        const s = tail[i]!;
        if (pub.tail[i] === s && pub.versions[i] === v(s)) continue;
        if (i < t.tail.length) t.tail[i] = shown(s, blobs);
        else t.tail.push(shown(s, blobs));
      }
    }
    pub.tail = tail;
    pub.versions = tail.map(v);
  };

  const publishHeaders = () => {
    headerAt = Date.now();
    const doc = trace.document();
    if (!state.meta) state.meta = doc.meta ?? null;
    if (JSON.stringify(state.sessions) !== JSON.stringify(doc.sessions ?? [])) state.sessions = doc.sessions ?? [];
    for (const { steps: _, ...header } of doc.trajectories) {
      state.trajectories[header.trajectory_id] ??= { header: null, chunks: [], tail: [] };
      const t = state.trajectories[header.trajectory_id]!;
      if (JSON.stringify(t.header) !== JSON.stringify(header)) t.header = header;
    }
  };

  const publish = () => {
    timer = undefined;
    for (const log of trace.logs()) publishLog(log);
    state.ingest = { bytes: trace.bytes, lines: trace.logs().reduce((n, l) => n + l.ingest.lines, 0), at: new Date().toISOString() };
    const wait = headerAt + HEADER_MS - Date.now();
    if (wait <= 0) publishHeaders();
    else headerTimer ??= setTimeout(() => {
      headerTimer = undefined;
      publishHeaders();
    }, wait);
  };

  const stop = trace.listen(() => {
    timer ??= setTimeout(publish, 50);
  });
  return () => {
    stop();
    clearTimeout(timer);
    clearTimeout(headerTimer);
  };
}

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
  const [state] = useStatewireState<State>(() => ({ meta: null, sessions: [], trajectories: {}, ingest: { bytes: 0, lines: 0, at: null } }));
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

export interface Listening {
  url: string;
  token: string;
  close(): Promise<void>;
}

/** Serves `trace` on 127.0.0.1:`port`. */
export async function listen(trace: Trace, { port, viewer, fonts }: { port: number; viewer: string; fonts: string }): Promise<Listening> {
  let served: TraceHandler | undefined;
  const local = localOnly(port, (request) => served!.handler(request));
  served = traceHandler(trace, { viewer, fonts, allowedOrigins: local.origins });
  const listening = await serve(local.handler, { port, hostname: "127.0.0.1" });
  return {
    url: `http://127.0.0.1:${listening.port}`,
    token: served.token,
    close: async () => {
      await listening.close();
      await served.close();
    },
  };
}
