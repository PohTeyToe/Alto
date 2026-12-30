// The Alto dev relay: a few endpoints on the dashboard's Vite dev server.
//
//   POST /__alto/push          `alto push` uploads an app (token required)
//   POST /__alto/mcp           MCP (streamable HTTP) with the Alto tools (token required)
//   GET  /__alto/cli.mjs       the zero-dependency `alto` CLI, for other machines
//   GET  /__alto/relay/token   the token, for the dashboard page itself only
//   GET  /__alto/relay/events  SSE stream the open dashboard listens on
//   POST /__alto/relay/reply   the dashboard's answers to pushes and tool calls
//   GET  /__alto/relay/bundles/<id>  uploaded bundles, fetched by the dashboard
//   GET  /__alto/relay/repo-apps         the apps of the repository's apps/ folder that /dev/run lists
//   POST /__alto/relay/repo-apps/<dir>   runs one from its source (`alto dev apps/<dir>`, which builds it again on
//                                         every change) and answers the dev link it prints, once its first build is in
//
// Apps live in the browser's IndexedDB, so the relay holds nothing itself: it
// hands uploads and tool calls to the newest open dashboard tab and waits for
// its answer. The token is random, kept in .alto-token (gitignored; .appos-token before the Alto rename) and
// printed when the dev server starts.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Plugin } from "vite";
import { createRepoApps } from "./repo-builds.ts";
import { json, readBody, type Reply } from "./relay-requests.ts";
import { createRelayEvents } from "./relay-events.ts";
import { handleMcp } from "./relay-mcp.ts";
import { bundleCli } from "../../packages/cli/scripts/cli-bundle.ts";

/** The apps Developer's sidebar lists, for now: these folders of apps/. */
const REPO_SHOWN = new Set(["braindump", "browse", "clock", "draw", "files", "frame", "kit", "pages", "slides"]);

/** The token in `file`; else the one in `old` (its name before the Alto rename, left as it is), else a new one. */
function loadToken(file: string, old: string): string {
  for (const f of [file, old]) {
    if (!existsSync(f)) continue;
    const existing = readFileSync(f, "utf8").trim();
    if (existing.length < 32) continue;
    if (f === old) writeFileSync(file, existing + "\n", { mode: 0o600 });
    return existing;
  }
  const token = randomBytes(24).toString("base64url");
  writeFileSync(file, token + "\n", { mode: 0o600 });
  return token;
}

function isLoopback(address: string | undefined) {
  return (
    address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1"
  );
}

function createRelay(
  token: string,
  {
    cli,
  }: {
    /** The CLI it serves at /__alto/cli.mjs (bundleCli). */
    cli?: () => Promise<string>;
  } = {},
) {
  const { ask, handlePush, listen, answer, getPush } = createRelayEvents();
  const { repoApps, handleRepoApp, stop } = createRepoApps(REPO_SHOWN);
  const expected = Buffer.from(token);

  const tokenOk = (given: string | null | undefined) => {
    if (!given) return false;
    const b = Buffer.from(given);
    return b.length === expected.length && timingSafeEqual(b, expected);
  };
  const authorized = (req: IncomingMessage, url: URL) => {
    const header = req.headers.authorization;
    const bearer = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
    return tokenOk(bearer ?? url.searchParams.get("token"));
  };

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? "/", "http://relay.invalid");
    const p = url.pathname;
    if (!p.startsWith("/__alto/")) return next();

    try {
      if (p === "/__alto/cli.mjs" && req.method === "GET" && cli) {
        const text = await cli();
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
        res.end(text);
        return;
      }

      if (p === "/__alto/relay/token" && req.method === "GET") {
        // Only the dashboard page itself, loaded from this machine (directly
        // or through tailscale serve), may read the token. Sandboxed apps
        // run on other origins and get "same-site" or "cross-site".
        if (!isLoopback(req.socket.remoteAddress) || req.headers["sec-fetch-site"] !== "same-origin") {
          return json(res, 403, { error: "forbidden" });
        }
        return json(res, 200, { token });
      }

      const isRelay =
        p.startsWith("/__alto/relay/") || p === "/__alto/push" || p === "/__alto/mcp";
      if (!isRelay) return next();
      if (!authorized(req, url)) return json(res, 401, { error: "Bad or missing token" });

      if (p === "/__alto/relay/events" && req.method === "GET") {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        });
        res.write(": alto relay\n\n");
        listen(req, res);
        return;
      }

      if (p === "/__alto/relay/reply" && req.method === "POST") {
        const reply = JSON.parse((await readBody(req)).toString("utf8")) as Reply & { id: string };
        answer(reply);
        res.writeHead(204);
        res.end();
        return;
      }

      const bundleMatch = /^\/__alto\/relay\/bundles\/([\w-]+)$/.exec(p);
      if (bundleMatch && req.method === "GET") {
        const push = getPush(bundleMatch[1]);
        if (!push) return json(res, 404, { error: "No such upload" });
        res.writeHead(200, { "content-type": "application/webbundle", "cache-control": "no-store" });
        res.end(push.bundle);
        return;
      }

      if (p === "/__alto/relay/repo-apps" && req.method === "GET") return json(res, 200, { apps: repoApps() });
      const repoApp = /^\/__alto\/relay\/repo-apps\/([a-z0-9-]+)$/.exec(p)?.[1];
      if (repoApp && req.method === "POST") return await handleRepoApp(res, repoApp, `http://localhost:${req.socket.localPort}`);

      if (p === "/__alto/push" && req.method === "POST") return await handlePush(req, res, url);
      if (p === "/__alto/mcp") return await handleMcp(req, res, ask);
      return json(res, 404, { error: "Not found" });
    } catch (error) {
      if (!res.headersSent) {
        json(res, 400, { status: "error", message: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  return { handle, stop };
}

/** Vite plugin: mounts the relay on the dev server and prints the token. */
export function altoRelay(): Plugin {
  return {
    name: "alto-relay",
    apply: "serve",
    configureServer(server) {
      // At the repo's root, where `pnpm alto` looks for it, whichever folder the dev server serves.
      const token = loadToken(join(import.meta.dirname, "../../.alto-token"), join(import.meta.dirname, "../../.appos-token"));
      const relay = createRelay(token, { cli: bundleCli });
      server.middlewares.use((req, res, next) => void relay.handle(req, res, next));
      server.httpServer?.once("close", relay.stop);
      process.once("exit", relay.stop);
      server.httpServer?.once("listening", () => {
        server.config.logger.info(
          `\n  Alto relay token: ${token}  (saved in .alto-token)\n` +
            `  push:  pnpm alto push <dir|file.wbn>\n` +
            `  MCP:   POST /__alto/mcp  with  Authorization: Bearer <token>\n`,
        );
      });
    },
  };
}
