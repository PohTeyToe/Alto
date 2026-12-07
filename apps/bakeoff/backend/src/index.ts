// Bakeoff's LiveWorker (appos.actors.Bakeoff): one file of runs, each a prompt a coding agent ran on in a fresh
// repository, with what it built. Its data lives in the LiveWorker's own SQLite (store.ts), and one Statewire host per
// file (host.ts) serves both doors:
//
//   Through appOS, signed in (the page): /sw/stream and /sw/frames, the file's state over Statewire, and its commands
//   Through appOS, signed in, for agents and runners: the file's address + /mcp, the host's MCP server, which the
//     manifest declares (appos.mcp) and the platform hands to onMcp(). A runner reaches it with the appOS CLI's
//     sign-in (runner/runner.ts).
//   Through appOS, signed in, anyone on the file: GET /runs/<id>/app.swbn, a convert run's signed app (its blob), which
//     the page hands appOS to install (appos.install) when someone presses Play.
import { DurableObject } from "cloudflare:workers";
import { fileEvents } from "appos-statewire/server";
import { bakeoffHost, type Blobs } from "./host";
import { Store, appKey } from "./store";

type Env = { appos?: { blobs?: Blobs & { get(key: string): Promise<{ size: number; body: ReadableStream } | null> }; caller(): { roles: string[] } | undefined } };

export class Bakeoff extends DurableObject<Env> {
  #runs = new Store((query, ...bindings) => this.ctx.storage.sql.exec(query, ...bindings).toArray());
  #events = fileEvents(this.ctx.storage.sql);
  #host: ((request: Request) => Promise<Response>) | undefined;

  #serve(request: Request): Promise<Response> {
    this.#host ??= bakeoffHost({ runs: this.#runs, events: this.#events, blobs: () => this.env.appos?.blobs }, this.env);
    return this.#host(request);
  }

  onMcp(request: Request): Promise<Response> {
    return this.#serve(request);
  }

  async fetch(request: Request): Promise<Response> {
    const app = /^\/runs\/(\d+)\/app\.swbn$/.exec(new URL(request.url).pathname);
    if (app && request.method === "GET") return this.#app(Number(app[1]));
    return this.#serve(request);
  }

  /** A convert run's signed app, for anyone with a role on the file. */
  async #app(id: number): Promise<Response> {
    if (!this.env.appos?.caller()?.roles.length) return Response.json({ error: "forbidden", message: "Only people on this file can play its runs." }, { status: 403 });
    const blob = this.#runs.get(id)?.app && (await this.env.appos.blobs?.get(appKey(id)));
    if (!blob) return Response.json({ error: "not-found", message: `Run ${id} has no app.` }, { status: 404 });
    return new Response(blob.body, { headers: { "content-type": "application/octet-stream", "content-length": String(blob.size), "cache-control": "no-store" } });
  }
}
