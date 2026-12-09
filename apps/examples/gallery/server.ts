// Serves each example's backend in `vite` and `vite preview`: examples/<nn>-<slug>/api/<route>.ts answers
// /api/<slug>/<route>, through the function named for the request's method (GET, POST, …), which takes a Request and
// returns a Response, as a Next.js route handler or a Worker does.
import { existsSync, readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import type { Connect, Plugin, ViteDevServer } from "vite";
import { apiRouteFile } from "../scripts/examples.ts";

type Handler = (request: Request) => Response | Promise<Response>;

const root = resolve(import.meta.dirname, "..");

/** The file that answers `/api/<slug>/<route>`, or undefined. */
function routeFile(pathname: string): string | undefined {
  const rel = apiRouteFile(pathname, readdirSync(resolve(root, "examples")));
  const file = rel && resolve(root, "examples", rel);
  return file && existsSync(file) ? file : undefined;
}

function toRequest(req: IncomingMessage, controller: AbortController): Request {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
    signal: controller.signal,
    // @ts-expect-error Node's fetch needs it for a streamed body.
    duplex: hasBody ? "half" : undefined,
  });
}

async function send(res: ServerResponse, response: Response) {
  res.statusCode = response.status;
  response.headers.forEach((v, k) => res.setHeader(k, v));
  if (!response.body) return res.end();
  res.flushHeaders();
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  res.end();
}

function middleware(load: (file: string) => Promise<Record<string, unknown>>): Connect.NextHandleFunction {
  return (req, res, next) => {
    const file = routeFile(new URL(req.url ?? "/", "http://x").pathname);
    if (!file) return next();
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    (async () => {
      const handler = (await load(file))[req.method ?? "GET"] as Handler | undefined;
      if (typeof handler !== "function") {
        res.statusCode = 405;
        return res.end();
      }
      await send(res, await handler(toRequest(req, controller)));
    })().catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  };
}

export function exampleRoutes(): Plugin {
  return {
    name: "example-routes",
    configureServer(server: ViteDevServer) {
      server.middlewares.use(middleware((file) => server.ssrLoadModule(file)));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware((file) => import(pathToFileURL(file).href)));
    },
  };
}
