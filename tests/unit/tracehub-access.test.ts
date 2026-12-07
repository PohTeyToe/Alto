// TraceHub's access rule (apps/tracehub/backend/access.ts) through the host's own fetch, on node:sqlite in place of
// the Durable Object's: a repository's traces are for people with write access to it on GitHub, as appOS's GitHub
// service answers for the caller (env.appos.github, here a stand-in). The real service against a mock GitHub:
// tests/cloud/github.spec.ts; the app end to end: tests/cloud/tracehub-ui.spec.ts.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { durableSql } from "./durable-sql";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { Host } = await import("../../apps/tracehub/backend/index");

const TRACE = "0123456789abcdef";
const SESSION = {
  agent: "claude",
  title: "Add a host setting",
  committedAt: "2026-12-05T20:00:00.000Z",
  turns: [
    {
      at: "2026-12-05T19:50:00.000Z",
      messages: [
        { role: "user", at: "2026-12-05T19:50:00.000Z", text: "Let setup ask for the TraceHub host." },
        { role: "agent", at: "2026-12-05T19:58:00.000Z", text: "Setup asks for the host now." },
      ],
      changes: [{ path: "src/setup.ts", added: 3, removed: 1 }],
      runs: [],
    },
  ],
  sourcemap: {},
};

/** A host whose caller's GitHub answers `permission` for every repository, on one SQLite `db`. */
function host(permission: (owner: string, repo: string) => Promise<string | null>, db = new DatabaseSync(":memory:")) {
  const storage = {
    sql: durableSql(db),
    transactionSync<T>(fn: () => T): T {
      db.exec("BEGIN");
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const asked: string[] = [];
  const github = {
    permission: (owner: string, repo: string) => {
      asked.push(`${owner}/${repo}`);
      return permission(owner, repo);
    },
  };
  const env = { appos: { caller: () => ({ user: "ada", roles: ["viewer"] }), profiles: async () => [{ id: "ada", name: "Ada" }], github } };
  const worker = new Host({ storage } as never, env as never);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await worker.fetch(new Request(`https://host.local${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) }));
    return { status: res.status, body: (await res.json()) as any };
  };
  return { db, call, asked };
}

const upload = (call: ReturnType<typeof host>["call"]) => call("PUT", `/repos/assistant-ui/tracehub/traces/${TRACE}/sessions/claude-s1.jsonl`, SESSION);
const noCode = (code: string) => async () => {
  throw Object.assign(new Error(`appOS refused: ${code}`), { code });
};

describe("TraceHub's access rule", () => {
  it("someone with write, maintain or admin access to the repository on GitHub uploads and reads its traces", async () => {
    for (const level of ["write", "maintain", "admin"]) {
      const { call, asked } = host(async () => level);
      expect((await upload(call)).status).toBe(200);
      const page = await call("GET", `/t/assistant-ui/tracehub/${TRACE}.json`);
      expect(page.status).toBe(200);
      expect(page.body.sessions.map((s: { name: string }) => s.name)).toEqual(["claude-s1.jsonl"]);
      expect((await call("GET", "/api/host")).body.repos).toMatchObject([{ owner: "assistant-ui", repo: "tracehub", traces: 1 }]);
      expect(new Set(asked)).toEqual(new Set(["assistant-ui/tracehub"]));
    }
  });

  it("anyone else, read or triage access or none at all, neither reads nor uploads, and the page doesn't list the repository", async () => {
    const db = new DatabaseSync(":memory:");
    expect((await upload(host(async () => "write", db).call)).status).toBe(200);
    for (const level of ["read", "triage", null]) {
      const { call } = host(async () => level, db);
      const refused = await call("GET", `/t/assistant-ui/tracehub/${TRACE}.json`);
      expect(refused).toEqual({ status: 403, body: { error: "Only people with write access to assistant-ui/tracehub on GitHub read and upload its traces." } });
      expect((await call("GET", "/c/assistant-ui/tracehub/" + "a".repeat(40) + ".json")).status).toBe(403);
      expect((await call("GET", "/api/repos/assistant-ui/tracehub/traces")).status).toBe(403);
      expect((await upload(call)).status).toBe(403);
      expect((await call("GET", "/api/host")).body.repos).toEqual([]);
    }
  });

  it("someone who hasn't connected GitHub, or allowed TraceHub to use it, is told so and gets nothing", async () => {
    const db = new DatabaseSync(":memory:");
    expect((await upload(host(async () => "write", db).call)).status).toBe(200);
    for (const [code, words] of [
      ["not-connected", "Connect GitHub in appOS Settings."],
      ["ask", "allow it to use your GitHub"],
      ["denied", "GitHub is turned off for TraceHub"],
    ] as const) {
      const { call } = host(noCode(code), db);
      const refused = await call("GET", `/t/assistant-ui/tracehub/${TRACE}.json`);
      expect(refused.status).toBe(403);
      expect(refused.body.error).toContain(words);
      expect(refused.body.error).toContain("write access to it on GitHub");
      expect((await call("GET", "/api/host")).status).toBe(403);
      expect((await upload(call)).status).toBe(403);
    }
  });

  it("a host without GitHub, or a GitHub that fails, refuses", async () => {
    const db = new DatabaseSync(":memory:");
    const storage = { sql: durableSql(db), transactionSync: <T>(fn: () => T) => fn() };
    const bare = new Host({ storage } as never, { appos: { caller: () => ({ user: "ada" }), profiles: async () => [] } } as never);
    const res = await bare.fetch(new Request(`https://host.local/t/assistant-ui/tracehub/${TRACE}.json`));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toContain("This appOS offers no GitHub.");

    const { call } = host(async () => {
      throw new Error("GitHub answered 502 for assistant-ui/tracehub.");
    });
    expect(await call("GET", `/t/assistant-ui/tracehub/${TRACE}.json`)).toMatchObject({ status: 403, body: { error: expect.stringContaining("GitHub answered 502") } });
  });
});
