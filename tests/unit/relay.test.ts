import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bundle } from "wbn";
import { createRelay } from "../../scripts/relay";

const TOKEN = "t".repeat(32);
let server: Server;
let base: string;
let relay: ReturnType<typeof createRelay>;

beforeEach(async () => {
  relay = createRelay(TOKEN);
  server = createServer((req, res) =>
    relay.handle(req, res, () => {
      res.writeHead(404);
      res.end();
    }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const auth = { authorization: `Bearer ${TOKEN}` };

/** A fake dashboard: reads the SSE stream and answers with `answer`. */
async function dashboard(answer: (event: string, data: any) => Promise<unknown>) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/__appos/relay/events?token=${TOKEN}`, { signal: ctrl.signal });
  expect(res.headers.get("content-type")).toBe("text/event-stream");
  const reader = res.body!.getReader();
  const seen: { event: string; data: any }[] = [];
  (async () => {
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done) return;
      buf += new TextDecoder().decode(value);
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const event = /^event: (.*)$/m.exec(chunk)?.[1];
        const data = /^data: (.*)$/m.exec(chunk)?.[1];
        if (!event || !data) continue;
        const parsed = JSON.parse(data);
        seen.push({ event, data: parsed });
        if (event === "hello") continue;
        const result = await answer(event, parsed);
        await fetch(`${base}/__appos/relay/reply?token=${TOKEN}`, {
          method: "POST",
          body: JSON.stringify({ id: parsed.id, ...(result as object) }),
        });
      }
    }
  })();
  // Wait for hello so the relay has registered us.
  for (let n = 0; n < 50 && relay.clientCount() === 0; n++) await new Promise((r) => setTimeout(r, 10));
  return { seen, close: () => ctrl.abort() };
}

async function mcp(body: unknown, headers: Record<string, string> = auth) {
  const res = await fetch(`${base}/__appos/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: res.status === 200 ? await res.json() : undefined };
}

describe("relay auth", () => {
  it("rejects missing or wrong tokens", async () => {
    expect((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, {})).status).toBe(401);
    expect(
      (await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: "Bearer nope" })).status,
    ).toBe(401);
    expect((await fetch(`${base}/__appos/relay/events?token=x`)).status).toBe(401);
    expect((await fetch(`${base}/__appos/push`, { method: "POST" })).status).toBe(401);
  });

  it("hands the token only to same-origin requests from loopback", async () => {
    expect((await fetch(`${base}/__appos/relay/token`)).status).toBe(403);
    expect(
      (await fetch(`${base}/__appos/relay/token`, { headers: { "sec-fetch-site": "same-site" } })).status,
    ).toBe(403);
    const ok = await fetch(`${base}/__appos/relay/token`, { headers: { "sec-fetch-site": "same-origin" } });
    expect(await ok.json()).toEqual({ token: TOKEN });
  });

  it("passes other paths through", async () => {
    expect((await fetch(`${base}/index.html`)).status).toBe(404);
  });
});

describe("MCP endpoint", () => {
  it("initializes and lists the tools", async () => {
    const init = await mcp({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    });
    expect(init.json.result.protocolVersion).toBe("2025-06-18");
    expect(init.json.result.capabilities.tools).toBeDefined();
    expect((await mcp({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const list = await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(list.json.result.tools.map((t: { name: string }) => t.name)).toContain("write_file");
    expect((await mcp({ jsonrpc: "2.0", id: 3, method: "nope" })).json.error.code).toBe(-32601);
  });

  it("forwards tool calls to the dashboard and returns its result", async () => {
    const d = await dashboard(async (event, data) => {
      expect(event).toBe("call");
      return data.name === "list_apps"
        ? { ok: true, result: { installed: [], dev: [{ id: "dev-1" }] } }
        : { ok: false, error: "boom" };
    });
    const ok = await mcp({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_apps", arguments: {} } });
    expect(ok.json.result.isError).toBe(false);
    expect(ok.json.result.structuredContent).toEqual({ installed: [], dev: [{ id: "dev-1" }] });
    expect(JSON.parse(ok.json.result.content[0].text).dev[0].id).toBe("dev-1");
    const bad = await mcp({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "read_file", arguments: {} } });
    expect(bad.json.result).toMatchObject({ isError: true, content: [{ text: "boom" }] });
    d.close();
  });

  it("says so when no dashboard is open", async () => {
    const r = await mcp({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "list_apps" } });
    expect(r.json.result.isError).toBe(true);
    expect(r.json.result.content[0].text).toMatch(/No appOS tab is open/);
  });
});

describe("push", () => {
  it("bundles uploaded files and the dashboard installs them", async () => {
    let bundleBytes: Uint8Array | undefined;
    const d = await dashboard(async (event, data) => {
      expect(event).toBe("push");
      expect(data.slot).toBe("hello");
      const res = await fetch(`${base}/__appos/relay/bundles/${data.id}?token=${TOKEN}`);
      bundleBytes = new Uint8Array(await res.arrayBuffer());
      return { ok: true, result: { status: "installed", appId: "a1", name: "Hello" } };
    });
    const res = await fetch(`${base}/__appos/push`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({
        slot: "hello",
        files: [{ path: "/index.html", data: Buffer.from("<title>Hello</title>").toString("base64") }],
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "installed", appId: "a1", name: "Hello" });
    const bundle = new Bundle(bundleBytes!);
    expect(new TextDecoder().decode(bundle.getResponse("/").body)).toBe("<title>Hello</title>");
    d.close();
  });

  it("queues uploads until a dashboard connects", async () => {
    const res = await fetch(`${base}/__appos/push?slot=later`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/webbundle" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(res.status).toBe(202);
    const got: string[] = [];
    const d = await dashboard(async (_e, data) => {
      got.push(data.slot);
      return { ok: true, result: {} };
    });
    for (let n = 0; n < 50 && got.length === 0; n++) await new Promise((r) => setTimeout(r, 10));
    expect(got).toEqual(["later"]);
    d.close();
  });
});
