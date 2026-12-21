// Inbox's LiveWorker (alto.actors.Inbox): one person's threads with their agent sessions. Its data lives in the
// LiveWorker's own SQLite, and one Statewire host per file (host.ts) serves both doors:
//
//   Through Alto, signed in (the page): /sw/stream and /sw/frames, the file's state over Statewire, and its commands
//   Through Alto, for agents: the file's address + /mcp, the host's MCP server, which the manifest declares (alto.mcp)
//     and the platform hands to onMcp(). An agent session the page started (alto.agents) has the file open, and the
//     session relays its calls and event streams here as the person, naming itself (env.alto.caller().session).
//
// Who calls is the person the platform verified, with their role on the file (@alto-os/sdk/statewire's checks); nobody gets
// in without one.
import { DurableObject } from "cloudflare:workers";
import { fileEvents } from "@alto-os/sdk/statewire";
import { inboxHost, scopeEvents, Store } from "./host";

/** The part of env.alto this class reads: who calls, and the agent session that relayed the call. */
type Alto = { caller(): { session?: { id: string } } | undefined };

export class Inbox extends DurableObject {
  #store = new Store((query, ...bindings) => this.ctx.storage.sql.exec(query, ...bindings).toArray());
  /** The file's MCP events, kept in its SQLite: made with the file, so none is lost before the host is built. */
  #events = fileEvents(this.ctx.storage.sql);
  #host: ((request: Request) => Promise<Response>) | undefined;

  /** The file's Statewire host, built on its first request (env.alto is ready then). */
  #serve(request: Request): Promise<Response> {
    this.#host ??= inboxHost({ store: this.#store, events: this.#events }, this.env, this.ctx.storage.sql);
    return this.#host(request);
  }

  /** The file's MCP server: the platform's /mcp, with who calls. An agent session reads only its own threads' events. */
  async onMcp(request: Request): Promise<Response> {
    const session = (this.env as { alto?: Alto }).alto?.caller()?.session?.id;
    const response = await this.#serve(request);
    return session ? scopeEvents(response, (thread) => typeof thread === "string" && this.#store.sessionOf(thread) === session) : response;
  }

  /** The page's door: /sw, the host's state and commands (any other path is 404). */
  fetch(request: Request): Promise<Response> {
    return this.#serve(request);
  }
}
