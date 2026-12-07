// appos-host/next: route matching and the server module for Next.js route
// handlers (docs/nextjs.md). The full build runs in tests/e2e/next.spec.ts.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { skippedLoaders, writeApp } from "../../packages/appos-host/src/next/adapter";
import { compile } from "../../packages/appos-host/src/next/routes";
import { serve } from "../../packages/appos-host/src/next/runtime";

describe("compile", () => {
  it("matches static, dynamic and catch-all segments", () => {
    expect(compile("/api/chat")("/api/chat")).toEqual({});
    expect(compile("/api/chat")("/api/chat/")).toEqual({});
    expect(compile("/api/chat")("/api/chats")).toBeUndefined();
    expect(compile("/items/[id]")("/items/a%20b")).toEqual({ id: "a b" });
    expect(compile("/docs/[...slug]")("/docs/a/b")).toEqual({ slug: ["a", "b"] });
    expect(compile("/docs/[...slug]")("/docs")).toBeUndefined();
    expect(compile("/x/[[...all]]")("/x")).toEqual({});
    expect(compile("/x/[[...all]]")("/x/1/2")).toEqual({ all: ["1", "2"] });
  });
});

describe("serve", () => {
  const server = () => serve([
    {
      pathname: "/items/[id]",
      mod: {
        async GET(req: Request & { nextUrl: URL }, { params }: { params: Promise<{ id: string }> }) {
          return Response.json({ id: (await params).id, q: req.nextUrl.searchParams.get("q") });
        },
        POST() {
          throw new Error("boom");
        },
      },
    },
  ]);

  it("calls the method's handler with params and a NextRequest", async () => {
    const res = await server().fetch(new Request("https://app.test/items/7?q=hi"));
    expect(await res.json()).toEqual({ id: "7", q: "hi" });
  });

  it("answers 405 with Allow, 500 on a throw, 404 off the table", async () => {
    const put = await server().fetch(new Request("https://app.test/items/7", { method: "PUT" }));
    expect([put.status, put.headers.get("allow")]).toEqual([405, "GET, POST"]);
    const post = await server().fetch(new Request("https://app.test/items/7", { method: "POST" }));
    expect(post.status).toBe(500);
    expect((await server().fetch(new Request("https://app.test/nope"))).status).toBe(404);
  });

  it("sends the AI SDK's gateway provider to appOS, and takes the cloud's secrets as env", async () => {
    const g = globalThis as { process?: { env?: Record<string, string> } };
    const echo = serve([{ pathname: "/env", mod: { GET: () => Response.json({ key: g.process?.env?.AI_GATEWAY_API_KEY, secret: g.process?.env?.MY_SECRET ?? null }) } }]);
    expect(await (await echo.fetch(new Request("https://app.test/env"))).json()).toEqual({ key: "appos", secret: null });
    expect(await (await echo.fetch(new Request("https://app.test/env"), { MY_SECRET: "s", AI_GATEWAY_API_KEY: "appos" })).json()).toEqual({ key: "appos", secret: "s" });
    expect((globalThis as { AI_SDK_DEFAULT_PROVIDER?: unknown }).AI_SDK_DEFAULT_PROVIDER).toBeUndefined();
  });
});

describe("writeApp", () => {
  // tests/fixtures/next-generative: a route handler imports a toolkit whose
  // humanTool() runs at module scope and throws uncompiled, as
  // @assistant-ui/react's does on a server. The fixture has its own
  // @assistant-ui/next, as an app with withAui does.
  const fixture = join(import.meta.dirname, "../fixtures/next-generative");
  const none: never[] = [];
  const outputs = {
    pages: none,
    pagesApi: none,
    appPages: none,
    prerenders: none,
    staticFiles: none,
    appRoutes: [{ id: "/api/tools", pathname: "/api/tools", sourcePage: "/api/tools/route" }],
  };

  it("compiles a \"use generative\" toolkit for the server with the app's compiler, so a route importing it loads, and warns of loaders it skips", async () => {
    const distDir = mkdtempSync(join(tmpdir(), "appos-next-generative-"));
    try {
      // A Turbopack build, with a rule the server bundle doesn't run.
      vi.stubEnv("TURBOPACK", "1");
      const { out, routes, warnings } = await writeApp({
        projectDir: fixture,
        distDir,
        config: { turbopack: { rules: { "*.svg": { loaders: ["@svgr/webpack"], as: "*.js" } } } },
        outputs,
      });
      expect(routes).toEqual(["/api/tools"]);
      expect(warnings).toContainEqual(expect.stringMatching(/^next\.config's turbopack\.rules "\*\.svg" \(@svgr\/webpack\) doesn't run on route handlers/));
      const server = (await import(pathToFileURL(join(out, "_appos/server.js")).href)).default;
      const res = await server.fetch(new Request("https://app.test/api/tools"));
      // The server build keeps the schema and drops the client half.
      expect(await res.json()).toEqual({
        select_date: { description: "Ask the user to pick a date.", parameters: { type: "object", properties: {} }, type: "human" },
      });
    } finally {
      vi.unstubAllEnvs();
      rmSync(distDir, { recursive: true, force: true });
    }
  });

  it("fails the build, naming the file, when the app has no @assistant-ui/next to compile a \"use generative\" module with", () => {
    // The fixture's source, outside this repo's node_modules. The adapter runs
    // in its own node without pnpm's NODE_PATH, which reaches every package in
    // this repo's store.
    const projectDir = mkdtempSync(join(tmpdir(), "appos-next-no-aui-"));
    try {
      for (const dir of ["app", "lib"]) cpSync(join(fixture, dir), join(projectDir, dir), { recursive: true });
      const adapter = pathToFileURL(join(import.meta.dirname, "../../packages/appos-host/src/next/adapter.ts")).href;
      const script = `import { writeApp } from ${JSON.stringify(adapter)};
        await writeApp({ projectDir: process.argv[1], distDir: process.argv[1] + "/.next", config: {}, outputs: ${JSON.stringify(outputs)} })
          .then(() => console.log("built"), (e) => console.log(e.message));`;
      const { stdout } = spawnSync(process.execPath, ["--input-type=module", "-e", script, projectDir], { encoding: "utf8", env: { ...process.env, NODE_PATH: "" } });
      expect(stdout).toContain('app/toolkit.tsx says "use generative", and the app has no @assistant-ui/next to compile it with. Add @assistant-ui/next and wrap next.config in withAui.');
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

describe("skippedLoaders", () => {
  const generative = { loader: "@assistant-ui/next/loader", options: {} };

  it("names each Turbopack rule whose loaders the server bundle doesn't run, leaving out the ones it mirrors", () => {
    const config = {
      turbopack: {
        rules: {
          "*.svg": { loaders: ["@svgr/webpack"], as: "*.js" },
          "*.md": ["raw-loader"],
          "*.tsx": [{ loaders: ["custom-loader"] }, { condition: {}, loaders: [generative] }],
          "*.ts": { condition: {}, loaders: [generative] },
        },
      },
    };
    expect(skippedLoaders(config, "/app", true)).toEqual([
      'turbopack.rules "*.svg" (@svgr/webpack)',
      'turbopack.rules "*.md" (raw-loader)',
      'turbopack.rules "*.tsx" (custom-loader)',
    ]);
    expect(skippedLoaders({}, "/app", true)).toEqual([]);
  });

  it("reads a webpack build's rules from webpack(), and says so when webpack() can't run here", () => {
    const config = {
      webpack(c: unknown) {
        const rules = (c as { module: { rules: object[] } }).module.rules;
        rules.push({ test: /\.[jt]sx?$/, use: [generative] });
        rules.push({ test: /\.svg$/, oneOf: [{ use: ["@svgr/webpack"] }, { loader: "url-loader" }] });
        return c;
      },
    };
    expect(skippedLoaders(config, "/app", false)).toEqual([
      "webpack() rule /\\.svg$/ (@svgr/webpack)",
      "webpack() rule /\\.svg$/ (url-loader)",
    ]);
    const throws = { webpack: () => { throw new Error("needs context.webpack"); } };
    expect(skippedLoaders(throws, "/app", false)).toEqual(["webpack() (it couldn't be read here: needs context.webpack)"]);
    // A Turbopack build doesn't run webpack(): nothing to warn about.
    expect(skippedLoaders(config, "/app", true)).toEqual([]);
  });
});
