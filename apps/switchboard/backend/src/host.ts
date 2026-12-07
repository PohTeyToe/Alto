// Switchboard's Statewire host: the file's state for the page, its commands, and its MCP server for agents, one
// instance, served by appos-statewire's statewireFile as the baseline app serves its own.
//
//   State     { connections: [{ slug, name, url, hasKey, status, error?, tools: [{ name, title?, description? }],
//               readAt?, addedAt }], log: [{ id, kind, connection, name, by, at, ok, ms, detail }] }   newest log first
//   Commands  add { name, url, key? }        owner: a new connection; its tools are read at once
//             change { slug, url?, key? }    owner: a new URL (which drops the old key unless a new one comes) or key
//             remove { slug }                owner
//             refresh { slug }               owner, editor: read the connection's tools again
//             call { connection, tool, arguments }   owner, editor: what `<connection>.<tool>` runs
//   Tools     <connection>.<tool>            every tool of every connection that answered, as it describes itself;
//                                            owner and editors call them (with the owner's keys), viewers don't
//             switchboard.connect { name, url }   owner: adds a connection without a key (keys go only through the page)
//             wait_for_events                statewire's: waits for `called`
//   Events    called                         one call through the file, as the log has it
//
// The catalog (each connection's tool list) lives in the file, so tools/list answers at once and a call reaches only
// the connection it names. A call's result passes through exactly as the connection answered it. Keys stay in the
// file's SQLite (store.ts): they go out only as the Authorization of a request to their own connection's URL.
import { resource } from "@assistant-ui/tap";
import { statewireFile, type AppOSClaims, type FileEvents } from "appos-statewire/server";
import { StatewireReject, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { useEffect, useState } from "react";
import { useMcpEvent, useMcpServer, waitForEvents } from "statewire/mcp";
import { tool, toolResult } from "toolport";
import { LOG_DETAIL_CHARS, LOG_SHOWN, MAX_CONNECTIONS, parseConnectionUrl, slugFor, type Connection, type LogEntry, type Store } from "./store";
import { mcpUpstream, UpstreamError, type CallToolResult, type Tool, type Upstream } from "./upstream";

/** A connection on the page: its tools by name only (their schemas are the agents'). */
export type ShownConnection = Omit<Connection, "tools"> & { tools: { name: string; title?: string; description?: string }[] };
export type State = { connections: ShownConnection[]; log: LogEntry[] };
export type Commands = {
  add(input: { name: string; url: string; key?: string }): Promise<{ slug: string; tools: number; error?: string }>;
  change(input: { slug: string; url?: string; key?: string }): Promise<{ slug: string; tools: number; error?: string }>;
  remove(input: { slug: string }): { removed: string };
  refresh(input: { slug: string }): Promise<{ slug: string; tools: number; error?: string }>;
  /** One tool call, as an agent's `<connection>.<tool>` makes it: the connection's answer as it gave it. */
  call(input: { connection: string; tool: string; arguments?: Record<string, unknown> }): Promise<CallToolResult>;
};

/** Switchboard's own tools go under this name, which no connection takes. */
export const RESERVED = "switchboard";
/** The longest name and key Switchboard takes. */
export const MAX_NAME_CHARS = 60;
export const MAX_KEY_CHARS = 4096;
/** MCP's tool names: 1 to 128 of these. */
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;

/** The file as the host reads and writes it. Switchboard (index.ts) gives it. */
export interface SwitchboardFile {
  store: Store;
  /** The file's events (appos-statewire's fileEvents). */
  events: FileEvents;
  /** How the file reaches a connection: a remote MCP server by default (upstream.ts); tests give their own. */
  upstream?: (c: { url: string; key?: string }) => Upstream;
}

const rolesOf = (claims: unknown) => (claims as AppOSClaims | undefined)?.roles ?? [];
const isOwner = (claims: unknown) => rolesOf(claims).includes("owner");
const canCall = (claims: unknown) => rolesOf(claims).some((r) => r === "owner" || r === "editor");

const shown = (c: Connection): ShownConnection => ({
  ...c,
  tools: c.tools.map((t) => ({ name: t.name, ...(t.title && { title: t.title }), ...(t.description && { description: t.description.slice(0, 300) }) })),
});

/** The tool's name through Switchboard, or undefined when MCP's 128 characters can't hold it. */
export const toolName = (slug: string, name: string) => (TOOL_NAME.test(`${slug}.${name}`) ? `${slug}.${name}` : undefined);

const detailOf = (args: unknown, error?: string) => {
  const json = JSON.stringify(args ?? {}) ?? "{}";
  const cut = json.length > LOG_DETAIL_CHARS ? `${json.slice(0, LOG_DETAIL_CHARS)}…` : json;
  return error ? `${cut}\n${error.slice(0, 500)}` : cut;
};

const LOG_ENTRY = {
  type: "object",
  properties: {
    id: { type: "integer" },
    kind: { type: "string", enum: ["call", "event"] },
    connection: { type: "string" },
    name: { type: "string" },
    by: { type: "string" },
    at: { type: "integer", description: "When (ms)." },
    ok: { type: "boolean" },
    ms: { type: "integer", description: "How long it took." },
    detail: { type: "string" },
  },
  required: ["id", "kind", "connection", "name", "by", "at", "ok", "ms", "detail"],
} as const;

const SwitchboardHost = resource((file: SwitchboardFile) => {
  const store = file.store;
  const [state] = useStatewireState<State>(() => ({ connections: store.connections().map(shown), log: store.recent() }));
  // Set below, once the tools exist: the catalog changes outside render (a command, after a connection answers).
  let rebuild = () => {};
  const [upstreams] = useState(() => new Map<string, Upstream>());
  const upstreamOf = (slug: string, url: string) => {
    let u = upstreams.get(slug);
    if (!u) {
      const key = store.keyOf(slug);
      u = (file.upstream ?? mcpUpstream)({ url, ...(key && { key }) });
      upstreams.set(slug, u);
    }
    return u;
  };
  const forget = async (slug: string) => {
    const u = upstreams.get(slug);
    upstreams.delete(slug);
    await u?.close();
  };
  const changed = () => {
    state.connections = store.connections().map(shown);
    rebuild();
  };

  const called = useMcpEvent({ description: "A call through Switchboard: the connection, the tool, who and how it went.", payload: LOG_ENTRY });
  const { emit } = called;
  useEffect(() => file.events.attach({ called: emit }), [file, emit]);

  const record = (entry: Omit<LogEntry, "id">, by: StatewireHost.Caller | undefined) => {
    const logged = store.log(entry);
    state.log = [logged, ...state.log].slice(0, LOG_SHOWN);
    file.events.emit("called", logged, by);
  };

  /** Reads a connection's tools into the catalog; answers how many, or why not. */
  const read = async (slug: string, url: string) => {
    try {
      const tools = await upstreamOf(slug, url).tools();
      store.read(slug, { tools });
      return { slug, tools: tools.length };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      store.read(slug, { error });
      await forget(slug);
      return { slug, tools: 0, error };
    } finally {
      changed();
    }
  };

  const ownerOnly = (ctx: StatewireHost.Ctx, what: string) => {
    if (!isOwner(ctx.caller.claims)) throw new StatewireReject(`Only the file's owner ${what}.`, { code: "forbidden" });
  };
  const connection = (slug: unknown) => {
    const c = typeof slug === "string" ? store.connections().find((x) => x.slug === slug) : undefined;
    if (!c) throw new StatewireReject("No such connection.", { code: "not-found" });
    return c;
  };
  const keyOf = (key: unknown) => {
    if (key === undefined || key === "") return undefined;
    if (typeof key !== "string" || key.length > MAX_KEY_CHARS || /[\r\n]/.test(key)) throw new StatewireReject(`A key is one line of at most ${MAX_KEY_CHARS} characters.`, { code: "bad-key" });
    return key.trim();
  };

  const commands = useStatewireCommands({
    async add(input: { name: string; url: string; key?: string }) {
      ownerOnly(this, "adds connections");
      const name = typeof input?.name === "string" ? input.name.trim() : "";
      if (!name || [...name].length > MAX_NAME_CHARS) throw new StatewireReject(`Name it, in at most ${MAX_NAME_CHARS} characters.`, { code: "bad-name" });
      const url = parseConnectionUrl(input?.url);
      if (!url) throw new StatewireReject("The address is an https URL of an MCP server, such as https://mcp.example.com/mcp.", { code: "bad-url" });
      const key = keyOf(input?.key);
      const all = store.connections();
      if (all.length >= MAX_CONNECTIONS) throw new StatewireReject(`A Switchboard holds at most ${MAX_CONNECTIONS} connections.`, { code: "full" });
      const slug = slugFor(name, new Set([...all.map((c) => c.slug), RESERVED]));
      store.add({ slug, name, url, ...(key && { key }) });
      changed();
      return read(slug, url);
    },
    async change(input: { slug: string; url?: string; key?: string }) {
      ownerOnly(this, "changes connections");
      const c = connection(input?.slug);
      const url = input?.url === undefined ? undefined : parseConnectionUrl(input.url);
      if (input?.url !== undefined && !url) throw new StatewireReject("The address is an https URL of an MCP server.", { code: "bad-url" });
      const key = keyOf(input?.key);
      if (url === undefined && key === undefined) throw new StatewireReject("Send a new address, a new key, or both.", { code: "nothing" });
      store.change(c.slug, { ...(url !== undefined && url !== c.url && { url }), ...(key !== undefined && { key }) });
      await forget(c.slug);
      return read(c.slug, url ?? c.url);
    },
    remove(input: { slug: string }) {
      ownerOnly(this, "removes connections");
      const c = connection(input?.slug);
      store.remove(c.slug);
      void forget(c.slug);
      changed();
      return { removed: c.slug };
    },
    async call(input: { connection: string; tool: string; arguments?: Record<string, unknown> }) {
      if (!canCall(this.caller.claims)) throw new StatewireReject("Only the file's owner and editors call tools through this Switchboard.", { code: "forbidden" });
      const c = connection(input?.connection);
      const args = input?.arguments ?? {};
      const by = typeof this.caller.auth === "string" ? this.caller.auth : "unknown";
      const at = Date.now();
      let result: CallToolResult;
      try {
        result = await upstreamOf(c.slug, c.url).call(String(input.tool), args);
      } catch (e) {
        const error = e instanceof UpstreamError ? e.message : `${c.name} failed: ${e instanceof Error ? e.message : String(e)}`;
        record({ kind: "call", connection: c.slug, name: String(input.tool), by, at, ok: false, ms: Date.now() - at, detail: detailOf(args, error) }, this.caller);
        if (e instanceof UpstreamError && e.code === "unauthorized") await forget(c.slug);
        throw new StatewireReject(error, { code: "connection" });
      }
      const failed = result.isError === true;
      const said = failed ? result.content?.map((b) => (b.type === "text" ? b.text : "")).join(" ") : undefined;
      record({ kind: "call", connection: c.slug, name: String(input.tool), by, at, ok: !failed, ms: Date.now() - at, detail: detailOf(args, said) }, this.caller);
      return result;
    },
    async refresh(input: { slug: string }) {
      if (!canCall(this.caller.claims)) throw new StatewireReject("Only the file's owner and editors refresh connections.", { code: "forbidden" });
      const c = connection(input?.slug);
      return read(c.slug, c.url);
    },
  });

  // Every tool of every connection that answered, as `<connection>.<tool>`, in one object the MCP server reads on each
  // request: rebuilt in place whenever the catalog changes, so a tools/list right after a command already has it.
  const [tools] = useState(() => ({}) as Record<string, ReturnType<typeof tool>>);
  rebuild = () => {
    for (const name of Object.keys(tools)) if (name !== "wait_for_events" && name !== `${RESERVED}.connect`) delete tools[name];
    for (const c of store.connections()) {
      if (c.status !== "ok") continue;
      for (const t of c.tools) {
        const name = toolName(c.slug, t.name);
        if (!name || name in tools) continue;
        tools[name] = tool({
          ...(t.title && { title: t.title }),
          description: `[${c.slug}] ${t.description ?? ""}`.trim(),
          parameters: (t.inputSchema?.type === "object" ? t.inputSchema : { type: "object", properties: {} }) as { type: "object" },
          ...(t.outputSchema && { outputSchema: t.outputSchema }),
          ...(t.annotations && { annotations: t.annotations }),
          // Through the command, which knows who calls (statewire binds an MCP request's commands to its caller).
          execute: async (args: Record<string, unknown>, ctx) =>
            passThrough(await (ctx as unknown as { commands: Commands }).commands.call({ connection: c.slug, tool: t.name, arguments: args })),
        });
      }
    }
    tools[`${RESERVED}.connect`] ??= tool({
      description:
        "Adds a connection to this Switchboard: a remote MCP server by its https URL (the file's owner only). Its tools then list as <connection>.<tool>; your MCP client may need to reconnect to see them. A server that needs a key can't take it here: the owner sets keys on Switchboard's page in appOS, so they never pass through an agent.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "What to call it, such as Twenty." }, url: { type: "string", description: "The MCP server's https URL." } },
        required: ["name", "url"],
      },
      execute: async ({ name, url }: { name: string; url: string }, ctx) => {
        const added = await (ctx as unknown as { commands: Commands }).commands.add({ name, url });
        return added.error?.includes("key")
          ? { ...added, next: "It needs a key. The file's owner sets it on Switchboard's page in appOS; keys never go through agents." }
          : added;
      },
    });
    tools.wait_for_events ??= waitForEvents();
  };
  if (Object.keys(tools).length === 0) rebuild();

  const mcp = useMcpServer(
    { state, commands },
    {
      name: "switchboard",
      instructions:
        "Switchboard: every tool of the connections in this file, named <connection>.<tool>. Each description starts with [<connection>] and speaks for that connection alone. wait_for_events waits for `called`, each call made through this file.",
      tools,
      events: { called },
      eventStore: file.events.store,
    },
  );
  return { state, commands, mcp };
});

/** The connection's result as it answered, through toolport's toolResult (which checks its shape). */
function passThrough(result: CallToolResult) {
  const { content, structuredContent, isError, _meta } = result;
  try {
    return toolResult({
      content: (content ?? []) as never,
      ...(structuredContent ? { structuredContent: structuredContent as Record<string, unknown> } : {}),
      ...(isError ? { isError: true } : {}),
      ...(_meta ? { _meta: _meta as Record<string, unknown> } : {}),
    });
  } catch {
    return toolResult({ content: [{ type: "text", text: JSON.stringify(result) }] });
  }
}

/**
 * The file's Statewire host as one fetch handler (appos-statewire's statewireFile): its state for the page at /sw, and
 * its MCP server for onMcp's request. Built once per LiveWorker, on its first request; `env` is the LiveWorker's.
 */
export const switchboardHost = (file: SwitchboardFile, env: unknown): ((request: Request) => Promise<Response>) => statewireFile(() => SwitchboardHost(file), env);

export type { Tool };
