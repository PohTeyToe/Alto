// A connection's tools, as Switchboard reaches them: one interface for every kind of connection, so the catalog, the
// names, the log and the endpoint never know which kind answers.
//
//   tools()                      the connection's tool list (MCP tools/list, every page)
//   call(name, args, signal)     one tool call; the result exactly as the connection answered it
//
// v1 has one kind, a remote MCP server reached over Streamable HTTP from appOS's cloud (mcpUpstream). A runner (a
// machine that offers tools the cloud can't reach: stdio servers, a private network) is the next kind, behind the same
// two calls.
import { Client, StreamableHTTPClientTransport, type CallToolResult, type FetchLike, type Tool } from "@modelcontextprotocol/client";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/client/validators/cf-worker";

export type { CallToolResult, Tool };

export interface Upstream {
  tools(signal?: AbortSignal): Promise<Tool[]>;
  call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CallToolResult>;
  close(): Promise<void>;
}

/** How long one call to a connection may take. */
export const CALL_MS = 120_000;
/** How long listing a connection's tools may take. */
export const LIST_MS = 30_000;
/** The most tools Switchboard keeps from one connection. */
export const MAX_TOOLS = 500;

/** A connection's failure, in words the page and the agent show. */
export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly code: "unauthorized" | "redirect" | "unreachable" | "protocol",
  ) {
    super(message);
  }
}

/**
 * fetch for a connection: its key as `Authorization: Bearer <key>`, and never a redirect (the key would follow it to
 * another host). A 401 or 403 says the key is missing or wrong.
 */
export function connectionFetch(fetcher: FetchLike, key: string | undefined): FetchLike {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    if (key) headers.set("authorization", `Bearer ${key}`);
    const res = await fetcher(input, { ...init, headers, redirect: "manual" });
    if (res.status >= 300 && res.status < 400) throw new UpstreamError(`The server redirected (${res.status}); Switchboard doesn't follow redirects. Use the address it redirects to.`, "redirect");
    if (res.status === 401 || res.status === 403) {
      // appOS's Gateway refuses a host it won't reach (a private address, appOS itself) with 403 and its own words.
      const said = res.status === 403 ? await res.text().catch(() => "") : "";
      if (said.startsWith("appOS:")) throw new UpstreamError(said.slice(0, 300), "unreachable");
      throw new UpstreamError(key ? `The server refused the key (${res.status}). Set a new one on Switchboard's page.` : `The server needs a key (${res.status}). Add one on Switchboard's page.`, "unauthorized");
    }
    return res;
  };
}

/** A remote MCP server at `url`, connected once and reused until closed. */
export function mcpUpstream({ url, key, fetch: fetcher = (input, init) => fetch(input, init) }: { url: string; key?: string; fetch?: FetchLike }): Upstream {
  let client: Promise<Client> | undefined;
  const connect = () => {
    client ??= (async () => {
      // The Workers-safe validator (no code generation), whichever condition the bundle was built for.
      const c = new Client({ name: "switchboard", version: "1.0.0" }, { versionNegotiation: { mode: "auto" }, jsonSchemaValidator: new CfWorkerJsonSchemaValidator() });
      await c.connect(new StreamableHTTPClientTransport(new URL(url), { fetch: connectionFetch(fetcher, key) }));
      return c;
    })().catch((e) => {
      client = undefined;
      throw wrap(e);
    });
    return client;
  };
  // One retry on a fresh connection: a server that dropped its session answers the next request with an error.
  const withClient = async <T>(work: (c: Client) => Promise<T>): Promise<T> => {
    try {
      return await work(await connect());
    } catch (e) {
      if (e instanceof UpstreamError && e.code !== "protocol") throw e;
      const stale = client;
      client = undefined;
      await (await stale?.catch(() => undefined))?.close().catch(() => {});
      try {
        return await work(await connect());
      } catch (again) {
        throw wrap(again);
      }
    }
  };
  return {
    tools: (signal) =>
      withClient(async (c) => {
        const tools: Tool[] = [];
        let cursor: string | undefined;
        do {
          const page = await c.listTools(cursor ? { cursor } : {}, { timeout: LIST_MS, ...(signal && { signal }) });
          tools.push(...page.tools);
          cursor = page.nextCursor;
        } while (cursor && tools.length < MAX_TOOLS);
        return tools.slice(0, MAX_TOOLS);
      }),
    call: (name, args, signal) => withClient(async (c) => (await c.callTool({ name, arguments: args }, { timeout: CALL_MS, ...(signal && { signal }) })) as CallToolResult),
    close: async () => {
      const c = client;
      client = undefined;
      await (await c?.catch(() => undefined))?.close().catch(() => {});
    },
  };
}

function wrap(e: unknown): Error {
  if (e instanceof UpstreamError) return e;
  const message = e instanceof Error ? e.message : String(e);
  return new UpstreamError(`The server didn't answer as an MCP server: ${message}`, /fetch failed|network|ENOTFOUND|ECONNREFUSED|appOS:/i.test(message) ? "unreachable" : "protocol");
}
