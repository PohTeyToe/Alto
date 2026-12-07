// Bakeoff (apps/bakeoff): the page queues a run, a runner hears `queued` over MCP, claims it, reports the agent's
// output and the repository's files, and finishes it; the page has the row at once and, once it opens the run, its
// output and files as a keyed document that follows the runner's reports. Through the LiveWorker's fetch() as appOS
// reaches it (cloud/runtime.ts hands /mcp to onMcp with who calls).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StatewireClient } from "statewire";
import { StatewireHttp } from "statewire/http";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { backendModules } from "../../cloud/runtime";
import type { Commands, State } from "../../apps/bakeoff/backend/src/host";
import type { Detail } from "../../apps/bakeoff/backend/src/store";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const repo = resolve(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "bakeoff-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const source = `export { Bakeoff } from ${JSON.stringify(join(repo, "apps/bakeoff/backend/src/index.ts"))};`;
for (const [name, mod] of Object.entries(backendModules(source, ["Bakeoff"]))) writeFileSync(join(dir, name), mod.js);
type Bare = typeof import("../../apps/bakeoff/backend/src/index").Bakeoff;
const { Bakeoff } = (await import(/* @vite-ignore */ pathToFileURL(join(dir, "appos.js")).href)) as { Bakeoff: Bare };
type File = InstanceType<Bare>;

const SHELL = "https://appos.example";
function bakeoff(db = new DatabaseSync(":memory:")): File {
  const sql = { exec: (query: string, ...bindings: unknown[]) => ({ toArray: () => db.prepare(query).all(...(bindings as never[])) as Record<string, unknown>[] }) };
  const file = new Bakeoff({ storage: { sql } } as never, {} as never);
  const info = { app: "did:web:appos.example:apps:bakeoff", owner: "simon", version: "1", instance: { className: "Bakeoff", name: "b1", owner: "simon" }, origins: [SHELL] };
  (file as unknown as { __apposAttach(platform: object, info: object): boolean }).__apposAttach({}, info);
  return file;
}

const PAGE = { "x-appos-user": "simon", "x-appos-roles": "owner", origin: SHELL };
const agentOf = (user: string, role: string) => ({ "x-appos-user": user, "x-appos-roles": role, "x-appos-via": "cli" });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function page(file: File) {
  const client = new StatewireClient<State | undefined, Commands>({ transport: StatewireHttp({ url: "https://actor.local/sw", headers: PAGE, fetch: (url, init) => file.fetch(new Request(url, init)) }) });
  cleanups.push(() => client.dispose());
  return client;
}

async function agent(file: File, headers: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  await client.connect(new StreamableHTTPClientTransport(new URL("https://actor.local/mcp"), { fetch: (url, init) => file.fetch(new Request(url, init)), requestInit: { headers } }));
  cleanups.push(() => client.close());
  return client;
}

type Result = { content: { type: string; text: string }[]; isError?: boolean; structuredContent?: any };
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Result;
const ok = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = await call(client, name, args);
  expect(r.isError, r.content[0]?.text).toBeFalsy();
  return r.structuredContent;
};

/** The run's Detail document, once the page has it and it holds. */
async function detail(p: StatewireClient<State | undefined, Commands>, id: number, holds: (d: Detail) => boolean): Promise<Detail> {
  for (let i = 0; i < 200; i++) {
    const d = p.documents?.get("default", [String(id)]) as Detail | undefined;
    if (d && holds(d)) return d;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`run ${id}'s document never held: ${JSON.stringify(p.documents?.get("default", [String(id)]))}`);
}

describe("Bakeoff", () => {
  it("queues a run on the page, a runner takes it, and the page follows its output and files", async () => {
    const file = bakeoff();
    const p = page(file);
    await p.until((s) => Array.isArray(s.runs));
    const runner = await agent(file, agentOf("simon", "owner"));
    const waiting = ok(runner, "wait_for_events", { names: ["queued"] });
    await new Promise((r) => setTimeout(r, 20));

    const { id } = await p.commands.start("Build me a tic-tac-toe game");
    expect((await waiting).events.map((e: { name: string; data: { id: number } }) => [e.name, e.data.id])).toEqual([["queued", id]]);
    expect((await p.until((s) => s.runs.length === 1)).runs[0]).toMatchObject({ id, status: "queued", agent: "claude-code", prompt: "Build me a tic-tac-toe game" });

    const { run } = await ok(runner, "claim", { runner: "mini", agents: ["claude-code"] });
    expect(run).toMatchObject({ id, status: "running", runner: "mini" });
    expect((await ok(runner, "claim", { runner: "another", agents: ["claude-code"] })).run).toBeNull();
    await p.until((s) => s.runs[0]!.status === "running");

    await p.commands.open(id);
    await ok(runner, "log", { id, entries: [{ kind: "text", text: "I'll build it." }, { kind: "tool", text: "Write index.html" }] });
    expect((await detail(p, id, (d) => d.log.length === 2)).log.map((e) => e.text)).toEqual(["I'll build it.", "Write index.html"]);

    await ok(runner, "add_files", { id, files: [{ path: "index.html", size: 12, lines: 1, text: "<h1>Hi</h1>\n" }] });
    await ok(runner, "add_files", { id, files: [{ path: "logo.png", size: 900, lines: 0, skipped: "binary" }] });
    const done = await ok(runner, "finish", { id, status: "done", commits: [{ sha: "a1b2c3d", subject: "Tic-tac-toe", by: "agent" }] });
    expect(done).toMatchObject({ id, status: "done", files: 2, lines: 1 });
    const d = await detail(p, id, (d) => d.commits.length === 1);
    expect(d.files.map((f) => [f.path, f.text ?? f.skipped])).toEqual([
      ["index.html", "<h1>Hi</h1>\n"],
      ["logo.png", "binary"],
    ]);
    expect((await p.until((s) => s.runs[0]!.status === "done")).runs[0]).toMatchObject({ files: 2, lines: 1 });

    // An agent reads the same.
    const got = await ok(runner, "get", { id });
    expect([got.run.status, got.log.length, got.files.length, got.commits[0].sha]).toEqual(["done", 2, 2, "a1b2c3d"]);
    // A finished run takes no more reports.
    expect((await call(runner, "log", { id, entries: [{ kind: "note", text: "late" }] })).isError).toBe(true);
  });

  it("keeps runs in the file, and fails the runs a runner left running when it claims again", async () => {
    const db = new DatabaseSync(":memory:");
    const runner = await agent(bakeoff(db), agentOf("simon", "owner"));
    const { id } = await ok(runner, "start", { prompt: "One" });
    await ok(runner, "claim", { runner: "mini", agents: ["claude-code"] });
    await ok(runner, "log", { id, entries: [{ kind: "text", text: "Working" }] });

    const again = await agent(bakeoff(db), agentOf("simon", "owner"));
    expect((await ok(again, "claim", { runner: "mini", agents: ["claude-code"] })).run).toBeNull();
    const got = await ok(again, "get", { id });
    expect([got.run.status, got.run.error, got.log[0].text]).toEqual(["failed", "The runner stopped during this run.", "Working"]);
  });

  it("lets a viewer read but not start or run, and refuses what a run can't hold", async () => {
    const file = bakeoff();
    const viewer = await agent(file, agentOf("ada", "viewer"));
    expect((await call(viewer, "start", { prompt: "Hi" })).content[0]!.text).toContain("owner and editors");
    expect((await call(viewer, "claim", { runner: "x", agents: ["claude-code"] })).isError).toBe(true);
    const owner = await agent(file, agentOf("simon", "owner"));
    expect((await call(owner, "start", { prompt: "  " })).isError).toBe(true);
    expect((await call(owner, "start", { prompt: "Hi", agent: "nope" })).isError).toBe(true);
    const { id } = await ok(owner, "start", { prompt: "Hi" });
    expect((await call(owner, "log", { id, entries: [{ kind: "text", text: "x" }] })).content[0]!.text).toContain("queued, not running");
    await ok(owner, "claim", { runner: "mini", agents: ["claude-code"] });
    expect((await call(owner, "add_files", { id, files: [{ path: "../etc/passwd", size: 1, lines: 1, text: "x" }] })).isError).toBe(true);
    expect((await call(owner, "add_files", { id, files: [{ path: "a.txt", size: 1, lines: 1 }] })).isError).toBe(true);
    expect((await ok(viewer, "list")).runs.map((r: { id: number }) => r.id)).toEqual([id]);
  });
});
