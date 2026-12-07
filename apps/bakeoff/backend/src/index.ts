// Bakeoff's LiveWorker (appos.actors.Bakeoff): one file of runs, each a prompt a coding agent ran on in a fresh
// repository, with what it built. Its data lives in the LiveWorker's own SQLite (store.ts), and one Statewire host per
// file (host.ts) serves both doors:
//
//   Through appOS, signed in (the page): /sw/stream and /sw/frames, the file's state over Statewire, and its commands
//   Through appOS, signed in, for agents and runners: the file's address + /mcp, the host's MCP server, which the
//     manifest declares (appos.mcp) and the platform hands to onMcp(). A runner reaches it with the appOS CLI's
//     sign-in (runner/runner.ts).
import { DurableObject } from "cloudflare:workers";
import { fileEvents } from "appos-statewire/server";
import { bakeoffHost } from "./host";
import { Store } from "./store";

export class Bakeoff extends DurableObject {
  #runs = new Store((query, ...bindings) => this.ctx.storage.sql.exec(query, ...bindings).toArray());
  #events = fileEvents(this.ctx.storage.sql);
  #host: ((request: Request) => Promise<Response>) | undefined;

  #serve(request: Request): Promise<Response> {
    this.#host ??= bakeoffHost({ runs: this.#runs, events: this.#events }, this.env);
    return this.#host(request);
  }

  onMcp(request: Request): Promise<Response> {
    return this.#serve(request);
  }

  fetch(request: Request): Promise<Response> {
    return this.#serve(request);
  }
}
