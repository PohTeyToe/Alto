// The deployed gallery, a Cloudflare Worker: dist/ is served as static files, and this answers /api/<slug>/<route>
// with the examples' route files, as gallery/server.ts does under vite. Built by `pnpm build:worker`.
import { apiRouteFile } from "../scripts/examples.ts";

type Handler = (request: Request) => Response | Promise<Response>;

const routes = import.meta.glob<Record<string, Handler | undefined>>("../examples/*/api/*.ts", { eager: true });
const folders = [...new Set(Object.keys(routes).map((k) => k.split("/")[2]))];

export default {
  async fetch(request: Request, env: { ASSETS: { fetch(request: Request): Promise<Response> } }): Promise<Response> {
    const file = apiRouteFile(new URL(request.url).pathname, folders);
    const route = file && routes[`../examples/${file}`];
    if (!route) return env.ASSETS.fetch(request);
    const handler = route[request.method];
    return handler ? handler(request) : new Response(null, { status: 405 });
  },
};
