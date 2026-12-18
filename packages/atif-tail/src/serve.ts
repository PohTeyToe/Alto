// atif-tail serve: many sessions' traces on one port, for this machine's own server to pass on to its signed-in
// clients (nomOS proxies it; the logs hold secrets, so nothing else may read it).
//
//   /<name>/…   a warm trace (`--warm <name>=<source>`): kept running, and switched to the source's next session when it
//               names another. A source is a project folder (its newest Claude Code log, as `watch` follows) or a JSON
//               file whose `sessionId` names the session (nomOS Server's nom-session.json: nom's own, which sub-agents'
//               and other sessions in the same folder can't take over).
//   /<id>/…     a Claude Code session by its id, started on the first request and stopped once no page has had it
//               open for IDLE_MS. At most MAX_ON_DEMAND at once (a big log's trace holds about 1.5x its size).
//
// Under each, a trace host's own routes (host.ts): the viewer at `/`, the Statewire attach over HTTP (`stream`,
// `frames`: the viewer uses the HTTP transport so a proxy passes plain requests), `blobs/<digest>`, `assets/…`. Its
// fonts beyond Latin are its one root-absolute URL (appos-ui's fonts.css: /__appos/fonts/<file>), answered at the root
// here; a server passing it on answers them at its own root (nomOS serves the same files there). The
// tailer's ingest (`files/…`) is not served: the tailer here reaches its trace's handler in-process.
//
// It listens on 127.0.0.1 only and takes requests that name it as 127.0.0.1 or localhost (host.ts localOnly). With
// `token` (ATIF_TAIL_TOKEN), every request must carry it as `Authorization: Bearer <token>`: then only the server that
// holds it reads (nomOS Server makes one per run), not every process or page on the machine.
import { timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { serve } from "statewire/node";
import { localOnly, traceHandler, type TraceHandler } from "./host.ts";
import { tail } from "./tailer.ts";
import { createTrace } from "./trace.ts";

/** An on-demand trace no page had open for this long stops. */
const IDLE_MS = 10 * 60_000;
const MAX_ON_DEMAND = 4;
/** How often a warm trace's source is read for its session. */
const FOLLOW_MS = 30_000;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME = /^[a-z][a-z0-9-]{0,31}$/;

export interface ServeOptions {
  port: number;
  /** ~/.claude/projects. */
  projects: string;
  viewer: string;
  fonts: string;
  /** name → a project folder or a JSON file with `sessionId`. */
  warm: Record<string, string>;
  subagents: boolean;
  token?: string | undefined;
  log?: (line: string) => void;
}

interface Running {
  log: string;
  served: TraceHandler;
  stopTail: () => void;
  /** Pages attached now (open `stream` answers), and when the last request came. */
  open: number;
  usedAt: number;
}

/** The newest session log of the project for `cwd`. */
export function newestLog(projects: string, cwd: string): string | undefined {
  const dir = join(projects, cwd.replace(/[/.]/g, "-"));
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => ({ path: join(dir, f), at: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0]?.path;
}

/** A session's log by its id, in any project. */
export function sessionLog(projects: string, id: string): string | undefined {
  if (!SESSION_ID.test(id) || !existsSync(projects)) return undefined;
  for (const project of readdirSync(projects)) {
    const path = join(projects, project, `${id}.jsonl`);
    if (existsSync(path)) return path;
  }
  return undefined;
}

/** The log a warm source names now. */
function sourceLog(projects: string, source: string): string | undefined {
  if (!source.endsWith(".json")) return newestLog(projects, source);
  try {
    const id = (JSON.parse(readFileSync(source, "utf8")) as { sessionId?: unknown }).sessionId;
    return typeof id === "string" ? sessionLog(projects, id) : undefined;
  } catch {
    return undefined;
  }
}

const FONT_TYPES: Record<string, string> = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf" };

const sameToken = (given: string | null, token: string) => {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(`Bearer ${token}`);
  return a.length === b.length && timingSafeEqual(a, b);
};

export async function serveTraces(o: ServeOptions): Promise<{ url: string; close(): Promise<void> }> {
  for (const name of Object.keys(o.warm)) if (!NAME.test(name)) throw new Error(`--warm ${name}: a name is lowercase letters, digits and dashes`);
  const say = o.log ?? (() => {});
  const running = new Map<string, Running>();
  let origins: string[] = [];

  const start = (log: string): Running => {
    const trace = createTrace(basename(log, ".jsonl"));
    const served = traceHandler(trace, { viewer: o.viewer, fonts: o.fonts, allowedOrigins: origins });
    const tailer = tail({
      url: "http://trace",
      token: served.token,
      root: o.projects,
      log,
      subagents: o.subagents,
      fetch: (input, init) => served.handler(new Request(input, init)),
      onError: (error) => say(`atif-tail: a chunk of ${basename(log)} failed (${error instanceof Error ? error.message : "unknown"}); sending again`),
    });
    return { log, served, stopTail: () => tailer.close(), open: 0, usedAt: Date.now() };
  };
  const stop = async (r: Running) => {
    r.stopTail();
    await r.served.close();
  };

  // Warm traces: started now, switched when their source names another session.
  const follow = async () => {
    for (const [name, source] of Object.entries(o.warm)) {
      const log = sourceLog(o.projects, source);
      const was = running.get(name);
      if (!log || log === was?.log) continue;
      running.set(name, start(log));
      say(`atif-tail: ${name} is session ${basename(log, ".jsonl")}`);
      // Its pages' streams end with it, and they attach again to the new one.
      if (was) await stop(was);
    }
  };

  const sweep = async () => {
    for (const [key, r] of running) {
      if (key in o.warm || r.open > 0 || Date.now() - r.usedAt < IDLE_MS) continue;
      running.delete(key);
      await stop(r);
      say(`atif-tail: stopped session ${key} (no page for ${IDLE_MS / 60_000} minutes)`);
    }
  };

  /** Counts a page's open stream until its answer ends, or the page goes. */
  const counted = (r: Running, res: Response): Response => {
    if (!res.body || !(res.headers.get("content-type") ?? "").startsWith("text/event-stream")) return res;
    r.open++;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      r.open--;
      r.usedAt = Date.now();
    };
    const reader = res.body.getReader();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done: finished, value } = await reader.read();
          if (finished) {
            end();
            controller.close();
          } else controller.enqueue(value);
        } catch (error) {
          end();
          controller.error(error);
        }
      },
      cancel(reason) {
        end();
        return reader.cancel(reason);
      },
    });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };

  const handle = async (request: Request): Promise<Response> => {
    if (o.token && !sameToken(request.headers.get("authorization"), o.token)) return new Response("Not yours", { status: 401 });
    const url = new URL(request.url);
    const [, key = "", ...rest] = url.pathname.split("/");
    if (!key) return new Response("Not found", { status: 404 });
    // The viewer's one root-absolute URL: appos-ui's fonts beyond Latin (Cyrillic, Vietnamese, box drawing).
    if (key === "__appos" && rest[0] === "fonts" && rest.length === 2 && request.method === "GET") return font(rest[1]!);
    // The page's links are relative to its folder.
    if (rest.length === 0) return new Response(null, { status: 308, headers: { location: `./${key}/` } });
    const sub = `/${rest.join("/")}`;
    if (sub.startsWith("/files/") || sub === "/ws" || sub.startsWith("/mcp")) return new Response("Not found", { status: 404 });
    let r = running.get(key);
    if (!r) {
      const log = key in o.warm ? undefined : sessionLog(o.projects, key);
      if (!log) return new Response(key in o.warm ? "Not started yet" : "No such session", { status: key in o.warm ? 503 : 404 });
      if ([...running.keys()].filter((k) => !(k in o.warm)).length >= MAX_ON_DEMAND) return new Response("Too many sessions open", { status: 503, headers: { "retry-after": "60" } });
      running.set(key, (r = start(log)));
      say(`atif-tail: started session ${key}`);
    }
    r.usedAt = Date.now();
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
    const inner = new Request(new URL(`${sub}${url.search}`, url.origin), { method: request.method, headers: request.headers, body, signal: request.signal });
    return counted(r, await r.served.handler(inner));
  };

  /** One of appos-ui's font files, by name only. */
  const font = (name: string) => {
    const type = FONT_TYPES[extname(name)];
    const path = join(o.fonts, name);
    if (!type || basename(name) !== name || !existsSync(path)) return new Response("Not found", { status: 404 });
    return new Response(readFileSync(path), { headers: { "content-type": type, "cache-control": "max-age=31536000, immutable" } });
  };

  const local = localOnly(o.port, handle);
  origins = local.origins;
  await follow();
  const listening = await serve(local.handler, { port: o.port, hostname: "127.0.0.1" });
  const following = setInterval(() => void follow().catch(() => {}), FOLLOW_MS);
  const sweeping = setInterval(() => void sweep().catch(() => {}), 60_000);
  return {
    url: `http://127.0.0.1:${listening.port}`,
    close: async () => {
      clearInterval(following);
      clearInterval(sweeping);
      await listening.close();
      for (const r of running.values()) await stop(r);
    },
  };
}
