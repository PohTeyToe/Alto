import { createServer } from "node:http";
import { sameSecret } from "./loopback.mjs";
import { SAFARI_BRIDGE_PATH, serveSafariBridge } from "./safari-bridge.mjs";

/** Folders and files a change in which is not a source change. */
const OUTPUT = new Set(["node_modules", "dist", "build", "out", ".git"]);

/** Whether a changed path (relative to the app folder) should trigger a rebuild. */
export function isSourceChange(rel) {
  if (!rel) return true;
  const parts = rel.split(/[\\/]/);
  if (parts.some((p) => OUTPUT.has(p) || (p.startsWith(".") && p.length > 1))) return false;
  return !/\.(s?wbn|tsbuildinfo|swp|tmp)$/i.test(rel) && !rel.endsWith("~");
}

/**
 * Runs `task` `ms` after the last `trigger()`. Never runs two at once: a
 * trigger during a run starts one more run after it.
 */
export function coalesce(task, ms) {
  let timer;
  let running = false;
  let again = false;
  const fire = async () => {
    timer = undefined;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      await task();
    } finally {
      running = false;
      if (again) {
        again = false;
        trigger();
      }
    }
  };
  const trigger = () => {
    clearTimeout(timer);
    timer = setTimeout(fire, ms);
  };
  return { trigger, cancel: () => clearTimeout(timer) };
}

/**
 * Serves the newest good build on 127.0.0.1:`port` to the shell's dev page (/dev/run): GET /bundle.wbn is the build,
 * GET /events a stream that names each new build (and each failed one). Both need the key as a bearer token; a wrong or
 * missing one gets 401. The page fetches them straight from its own origin, so they answer CORS for the shell origins
 * in `origins` only (with Chrome's private network preflight). A Host other than this computer's name for the port is
 * refused (DNS rebinding). Safari can't fetch them from an https page: it gets safari-bridge.mjs's window instead.
 */
export function devServer(port, key, origins) {
  const clients = new Set();
  let current;
  let failure;
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const send = (res, data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const server = createServer((req, res) => {
    const base = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", vary: "origin" };
    // Its own origin's requests (the Safari bridge's) may carry an Origin too; a cross-origin one answers only a shell's.
    const origin = req.headers.origin === `http://${req.headers.host}` ? undefined : req.headers.origin;
    if (!hosts.has(req.headers.host ?? "") || (origin !== undefined && !origins.includes(origin))) {
      res.writeHead(403, base);
      return res.end();
    }
    const cors = origin
      ? { ...base, "access-control-allow-origin": origin, "access-control-allow-headers": "authorization", "access-control-allow-methods": "GET", "access-control-allow-private-network": "true", "access-control-max-age": "600" }
      : base;
    if (req.method === "OPTIONS" && origin) {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.method !== "GET") {
      res.writeHead(405, base);
      return res.end();
    }
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (path === SAFARI_BRIDGE_PATH) return serveSafariBridge(res, origins);
    const auth = req.headers.authorization ?? "";
    if (!sameSecret(auth.startsWith("Bearer ") ? auth.slice(7) : undefined, key)) {
      res.writeHead(401, cors);
      return res.end();
    }
    if (path === "/bundle.wbn" && current) {
      res.writeHead(200, { ...cors, "content-type": "application/webbundle" });
      return res.end(current.bytes);
    }
    if (path === "/events") {
      res.writeHead(200, { ...cors, "content-type": "text/event-stream" });
      // In one message: a hash without an error says no failure is left.
      if (current || failure) send(res, { hash: current?.hash, error: failure });
      clients.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
      req.on("close", () => {
        clearInterval(ping);
        clients.delete(res);
      });
      return;
    }
    res.writeHead(404, cors);
    res.end();
  });
  return {
    listen: () =>
      new Promise((done, fail) => {
        server.once("error", fail);
        server.listen(port, "127.0.0.1", done);
      }),
    build(bytes, hash) {
      current = { bytes, hash };
      failure = undefined;
      for (const c of clients) send(c, { hash });
    },
    fail(message) {
      failure = message;
      for (const c of clients) send(c, { error: message });
    },
    /** The current build is the newest again, after a failed one: its hash, or undefined where none failed. */
    recover() {
      if (!failure) return undefined;
      failure = undefined;
      for (const c of clients) send(c, { hash: current.hash });
      return current.hash;
    },
    close() {
      for (const c of clients) c.end();
      server.close();
    },
  };
}
