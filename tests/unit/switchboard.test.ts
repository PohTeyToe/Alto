// Switchboard (apps/switchboard): one MCP endpoint over every connection in the file. Stand-in remote MCP servers (the
// MCP SDK's server, reached through a stubbed global fetch, as the backend reaches the internet through appOS's
// Gateway) play the connections: `alpha` needs no key, `beta` takes one as a bearer token. The file runs as the
// platform runs it (cloud/runtime.ts's module), and agents reach it with the official MCP client through its fetch().
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Server, createMcpHandler } from "@modelcontextprotocol/server";
import { StatewireClient } from "statewire";
import { StatewireHttp } from "statewire/http";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backendModules } from "../../cloud/runtime";
import type { Commands, State } from "../../apps/switchboard/backend/src/host";
import { slugFor, parseConnectionUrl } from "../../apps/switchboard/backend/src/store";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const repo = resolve(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "switchboard-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const source = `export { Switchboard } from ${JSON.stringify(join(repo, "apps/switchboard/backend/src/index.ts"))};`;
for (const [name, mod] of Object.entries(backendModules(source, ["Switchboard"]))) writeFileSync(join(dir, name), mod.js);
type Bare = typeof import("../../apps/switchboard/backend/src/index").Switchboard;
const { Switchboard } = (await import(/* @vite-ignore */ pathToFileURL(join(dir, "appos.js")).href)) as { Switchboard: Bare };
type File = InstanceType<Bare>;

const SHELL = "https://appos.example";
function switchboard(db = new DatabaseSync(":memory:")): File {
  const sql = { exec: (query: string, ...bindings: unknown[]) => ({ toArray: () => db.prepare(query).all(...(bindings as never[])) as Record<string, unknown>[] }) };
  const file = new Switchboard({ storage: { sql } } as never, {} as never);
  const info = { app: "did:web:appos.example:apps:switchboard", owner: "simon", version: "1", instance: { className: "Switchboard", name: "s1", owner: "simon" }, origins: [SHELL] };
  (file as unknown as { __apposAttach(platform: object, info: object): boolean }).__apposAttach({}, info);
  return file;
}

// --- The stand-in connections

const KEY = "test-key-not-real";
/** Every request a stand-in got: its URL and Authorization. */
const seen: { url: string; authorization: string | null }[] = [];

function standIn(name: string, tools: Record<string, (args: Record<string, unknown>) => unknown>, needsKey?: string) {
  const handler = createMcpHandler(
    () => {
      const server = new Server({ name, version: "1.0.0" }, { capabilities: { tools: {} } });
      server.setRequestHandler("tools/list", async () => ({
        tools: Object.keys(tools).map((t) => ({ name: t, description: `${name}'s ${t}`, inputSchema: { type: "object" as const, properties: { text: { type: "string" } } }, ...(t === "read" && { annotations: { readOnlyHint: true } }) })),
      }));
      server.setRequestHandler("tools/call", async (request) => tools[request.params.name]!((request.params.arguments ?? {}) as Record<string, unknown>) as never);
      return server;
    },
    { legacy: "stateless", responseMode: "auto", keepAliveMs: 0 },
  );
  return async (request: Request) => {
    if (needsKey && request.headers.get("authorization") !== `Bearer ${needsKey}`) return new Response("no", { status: 401 });
    return handler.fetch(request);
  };
}

const servers: Record<string, (request: Request) => Promise<Response>> = {
  "alpha.test": standIn("alpha", {
    echo: ({ text }) => ({ content: [{ type: "text", text: `echo: ${text}` }], structuredContent: { echoed: text } }),
    read: () => ({ content: [{ type: "text", text: "read" }] }),
    fail: () => ({ content: [{ type: "text", text: "it broke" }], isError: true }),
  }),
  "beta.test": standIn("beta", { whoami: () => ({ content: [{ type: "text", text: "beta" }] }) }, KEY),
  "moved.test": async () => new Response(null, { status: 302, headers: { location: "https://elsewhere.test/mcp" } }),
};

beforeEach(() => {
  seen.length = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    seen.push({ url: request.url, authorization: request.headers.get("authorization") });
    const server = servers[url.host];
    if (!server) throw new TypeError("fetch failed");
    return server(request);
  });
});

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  vi.unstubAllGlobals();
});

// --- The file's doors, as the platform stamps them

const PAGE = { "x-appos-user": "simon", "x-appos-roles": "owner", origin: SHELL };
const pageAs = (user: string, role: string) => ({ "x-appos-user": user, "x-appos-roles": role, origin: SHELL });
const agentOf = (user: string, role: string) => ({ "x-appos-user": user, "x-appos-roles": role, "x-appos-via": "mcp" });

function page(file: File, headers: Record<string, string> = PAGE) {
  const client = new StatewireClient<State | undefined, Commands>({ transport: StatewireHttp({ url: "https://actor.local/sw", headers, fetch: (url, init) => globalFetch(file, url, init) }) });
  cleanups.push(() => client.dispose());
  return client;
}

/** The file's own fetch: never the stubbed global one, which plays the internet. */
const globalFetch = (file: File, url: RequestInfo | URL, init?: RequestInit) => file.fetch(new Request(url, init));

async function agent(file: File, headers: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  await client.connect(new StreamableHTTPClientTransport(new URL("https://actor.local/mcp"), { fetch: (url, init) => globalFetch(file, url, init), requestInit: { headers } }));
  cleanups.push(() => client.close());
  return client;
}

type Result = { content: { type: string; text: string }[]; isError?: boolean; structuredContent?: any };
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Result;
const names = async (client: Client) => (await client.listTools()).tools.map((t) => t.name).sort();

describe("switchboard", () => {
  it("lists every connection's tools as <connection>.<tool>, calls through, and logs each call", async () => {
    const file = switchboard();
    const p = page(file);
    await p.until((s) => Array.isArray(s.connections));
    expect(await p.commands.add({ name: "Alpha", url: "https://alpha.test/mcp" })).toEqual({ slug: "alpha", tools: 3 });
    expect(await p.commands.add({ name: "Beta CRM", url: "https://beta.test/mcp", key: KEY })).toEqual({ slug: "beta-crm", tools: 1 });

    const a = await agent(file, agentOf("simon", "owner"));
    expect(await names(a)).toEqual(["alpha.echo", "alpha.fail", "alpha.read", "beta-crm.whoami", "switchboard.connect", "wait_for_events"]);
    const listed = (await a.listTools()).tools.find((t) => t.name === "alpha.read")!;
    expect([listed.description, listed.annotations?.readOnlyHint]).toEqual(["[alpha] alpha's read", true]);

    // Results pass through as the connection answered.
    const echoed = await call(a, "alpha.echo", { text: "hi" });
    expect([echoed.content[0]!.text, echoed.structuredContent, echoed.isError]).toEqual(["echo: hi", { echoed: "hi" }, undefined]);
    const failed = await call(a, "alpha.fail");
    expect([failed.isError, failed.content[0]!.text]).toEqual([true, "it broke"]);
    expect((await call(a, "beta-crm.whoami")).content[0]!.text).toBe("beta");

    // The key went to its own connection only, as a bearer token.
    expect(seen.filter((r) => r.url.startsWith("https://beta.test/")).every((r) => r.authorization === `Bearer ${KEY}`)).toBe(true);
    expect(seen.filter((r) => r.url.startsWith("https://alpha.test/")).every((r) => r.authorization === null)).toBe(true);

    const s = await p.until((x) => x.log.length === 3);
    expect(s.log.map((e) => [e.connection, e.name, e.by, e.ok])).toEqual([
      ["beta-crm", "whoami", "simon", true],
      ["alpha", "fail", "simon", false],
      ["alpha", "echo", "simon", true],
    ]);
    expect(s.log[2]!.detail).toBe('{"text":"hi"}');
    expect(s.log[1]!.detail).toContain("it broke");
  });

  it("never shows a key: not in the page's state, a tool list or the log", async () => {
    const file = switchboard();
    const p = page(file);
    await p.until((s) => Array.isArray(s.connections));
    await p.commands.add({ name: "Beta", url: "https://beta.test/mcp", key: KEY });
    const a = await agent(file, agentOf("simon", "owner"));
    await call(a, "beta.whoami", { text: "x" });
    const s = await p.until((x) => x.log.length === 1);
    expect(JSON.stringify(s)).not.toContain(KEY);
    expect(s.connections[0]).toMatchObject({ slug: "beta", hasKey: true, status: "ok" });
    expect(JSON.stringify((await a.listTools()).tools)).not.toContain(KEY);
  });

  it("says when a connection needs a key, and reads its tools once it has one; a new URL drops the old key", async () => {
    const file = switchboard();
    const p = page(file);
    await p.until((s) => Array.isArray(s.connections));
    const first = await p.commands.add({ name: "Beta", url: "https://beta.test/mcp" });
    expect(first).toMatchObject({ slug: "beta", tools: 0, error: expect.stringContaining("needs a key") });
    const a = await agent(file, agentOf("simon", "owner"));
    expect(await names(a)).toEqual(["switchboard.connect", "wait_for_events"]);

    expect(await p.commands.change({ slug: "beta", key: KEY })).toEqual({ slug: "beta", tools: 1 });
    expect(await names(a)).toEqual(["beta.whoami", "switchboard.connect", "wait_for_events"]);

    expect(await p.commands.change({ slug: "beta", url: "https://beta.test/v2/mcp" })).toMatchObject({ tools: 0, error: expect.stringContaining("needs a key") });
    expect((await p.until((s) => s.connections[0]?.hasKey === false)).connections[0]!.status).toBe("error");
  });

  it("refuses redirects, unreachable servers and bad addresses, and keeps the key off a redirect", async () => {
    const file = switchboard();
    const p = page(file);
    await p.until((s) => Array.isArray(s.connections));
    expect(await p.commands.add({ name: "Moved", url: "https://moved.test/mcp", key: KEY })).toMatchObject({ tools: 0, error: expect.stringContaining("redirect") });
    expect(seen.some((r) => r.url.startsWith("https://elsewhere.test"))).toBe(false);
    expect(await p.commands.add({ name: "Gone", url: "https://gone.test/mcp" })).toMatchObject({ tools: 0, error: expect.any(String) });
    for (const url of ["http://alpha.test/mcp", "ftp://x.test/", "https://user:pw@alpha.test/mcp", "not a url"]) {
      await expect(p.commands.add({ name: "Bad", url }), url).rejects.toThrow(/https URL/);
    }
  });

  it("lets only the owner change connections; editors call, viewers don't", async () => {
    const file = switchboard();
    const p = page(file);
    await p.until((s) => Array.isArray(s.connections));
    await p.commands.add({ name: "Alpha", url: "https://alpha.test/mcp" });

    const editorPage = page(file, pageAs("ada", "editor"));
    await editorPage.until((s) => s.connections?.length === 1);
    await expect(editorPage.commands.add({ name: "Mine", url: "https://alpha.test/mcp" })).rejects.toThrow(/owner/);
    await expect(editorPage.commands.remove({ slug: "alpha" })).rejects.toThrow(/owner/);

    const editor = await agent(file, agentOf("ada", "editor"));
    expect((await call(editor, "alpha.echo", { text: "e" })).content[0]!.text).toBe("echo: e");
    const viewer = await agent(file, agentOf("bo", "viewer"));
    const refused = await call(viewer, "alpha.echo", { text: "v" });
    expect([refused.isError, refused.content[0]!.text]).toEqual([true, expect.stringContaining("owner and editors")]);
    expect((await p.until((s) => s.log.length === 1)).log[0]!.by).toBe("ada");
  });

  it("keeps connections, keys and the log in the file across a restart; remove takes a connection's tools away", async () => {
    const db = new DatabaseSync(":memory:");
    const p = page(switchboard(db));
    await p.until((s) => Array.isArray(s.connections));
    await p.commands.add({ name: "Beta", url: "https://beta.test/mcp", key: KEY });
    await call(await agent(switchboard(db), agentOf("simon", "owner")), "beta.whoami");

    const again = switchboard(db);
    const a = await agent(again, agentOf("simon", "owner"));
    expect((await call(a, "beta.whoami")).content[0]!.text).toBe("beta");
    const p2 = page(again);
    expect((await p2.until((s) => s.log?.length === 2)).log.map((e) => e.name)).toEqual(["whoami", "whoami"]);
    await p2.commands.remove({ slug: "beta" });
    expect(await names(a)).toEqual(["switchboard.connect", "wait_for_events"]);
  });

  it("raises called for each call, which agents wait for", async () => {
    const file = switchboard();
    const p = page(file);
    await p.until((s) => Array.isArray(s.connections));
    await p.commands.add({ name: "Alpha", url: "https://alpha.test/mcp" });
    const watcher = await agent(file, agentOf("simon", "owner"));
    const waiting = call(watcher, "wait_for_events", { names: ["called"] });
    await new Promise((r) => setTimeout(r, 20));
    await call(await agent(file, agentOf("ada", "editor")), "alpha.echo", { text: "x" });
    const { events } = (await waiting).structuredContent as { events: { name: string; data: { connection: string; name: string; by: string } }[] };
    expect(events.map((e) => [e.name, e.data.connection, e.data.name, e.data.by])).toEqual([["called", "alpha", "echo", "ada"]]);
  });
});

describe("switchboard.connect", () => {
  it("lets the owner's agent add a connection without a key, and says where a key goes", async () => {
    const file = switchboard();
    const owner = await agent(file, agentOf("simon", "owner"));
    const added = await call(owner, "switchboard.connect", { name: "Alpha", url: "https://alpha.test/mcp" });
    expect(added.structuredContent).toEqual({ slug: "alpha", tools: 3 });
    expect(await names(owner)).toContain("alpha.echo");
    const keyed = await call(owner, "switchboard.connect", { name: "Beta", url: "https://beta.test/mcp" });
    expect(keyed.structuredContent).toMatchObject({ slug: "beta", tools: 0, next: expect.stringContaining("page") });
    // A connection named switchboard gets another slug: the name is Switchboard's own.
    expect((await call(owner, "switchboard.connect", { name: "Switchboard", url: "https://alpha.test/mcp" })).structuredContent).toMatchObject({ slug: "switchboard-2" });

    const editor = await agent(file, agentOf("ada", "editor"));
    const refused = await call(editor, "switchboard.connect", { name: "Mine", url: "https://alpha.test/mcp" });
    expect([refused.isError, refused.content[0]!.text]).toEqual([true, expect.stringContaining("owner")]);
  });
});

describe("switchboard rules", () => {
  it("slugs connection names as appOS's workspace does", () => {
    expect(slugFor("Twenty CRM", new Set())).toBe("twenty-crm");
    expect(slugFor("Twenty CRM", new Set(["twenty-crm"]))).toBe("twenty-crm-2");
    expect(slugFor("Ünïcode!", new Set())).toBe("unicode");
    expect(slugFor("???", new Set())).toBe("connection");
  });

  it("takes https addresses only", () => {
    expect(parseConnectionUrl(" https://mcp.example.com/mcp ")).toBe("https://mcp.example.com/mcp");
    for (const bad of ["http://mcp.example.com/mcp", "https://a:b@mcp.example.com/", "https://mcp.example.com/#x", "", 5]) expect(parseConnectionUrl(bad)).toBeUndefined();
  });
});
