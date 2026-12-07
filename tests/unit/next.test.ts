// appos-host/next: route matching and the server module for Next.js route
// handlers (docs/nextjs.md). The full build runs in tests/e2e/next.spec.ts.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { skippedTransforms, writeApp } from "../../packages/appos-host/src/next/adapter";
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
      expect(warnings).toContainEqual(expect.stringMatching(/^next\.config's turbopack\.rules "\*\.svg" \(@svgr\/webpack\) doesn't apply to route handlers/));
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

describe("skippedTransforms", () => {
  const generative = { loader: "@assistant-ui/next/loader", options: {} };

  it("names each Turbopack rule whose loaders the server bundle doesn't run, leaving out the ones it mirrors, and each resolveAlias", () => {
    const config = {
      turbopack: {
        rules: {
          "*.svg": { loaders: ["@svgr/webpack"], as: "*.js" },
          "*.md": ["raw-loader"],
          "*.tsx": [{ loaders: ["custom-loader"] }, { condition: {}, loaders: [generative] }],
          "*.ts": { condition: {}, loaders: [generative] },
        },
        resolveAlias: { underscore: "lodash", fs: { browser: "./empty.ts" } },
      },
    };
    expect(skippedTransforms(config, "/app", true)).toEqual([
      'turbopack.rules "*.svg" (@svgr/webpack)',
      'turbopack.rules "*.md" (raw-loader)',
      'turbopack.rules "*.tsx" (custom-loader)',
      'turbopack.resolveAlias "underscore"',
      'turbopack.resolveAlias "fs"',
    ]);
    expect(skippedTransforms({}, "/app", true)).toEqual([]);
  });

  it("names env, experimental.swcPlugins and compiler transforms in either bundler", () => {
    const config = {
      env: { API_URL: "https://api.test" },
      experimental: { swcPlugins: [["@swc/plugin-relay", {}]] as [string, unknown][] },
      compiler: { removeConsole: true, styledComponents: { ssr: true }, define: {}, emotion: false, runAfterProductionCompile: async () => {} },
    };
    const expected = ['env "API_URL"', 'experimental.swcPlugins "@swc/plugin-relay"', "compiler.removeConsole", "compiler.styledComponents"];
    expect(skippedTransforms(config, "/app", true)).toEqual(expected);
    expect(skippedTransforms(config, "/app", false)).toEqual(expected);
  });

  it("reads a webpack build's rules, aliases and plugins from webpack(), context.webpack included", () => {
    class SvgPlugin {}
    const config = {
      webpack(c: unknown, context: unknown) {
        type Plugin = new (options: object) => object;
        const { webpack } = context as { webpack: { DefinePlugin: Plugin; optimize: { LimitChunkCountPlugin: Plugin } } };
        const wc = c as { module: { rules: object[] }; resolve: { alias: Record<string, string> }; plugins: object[] };
        wc.module.rules.push({ test: /\.[jt]sx?$/, use: [generative] });
        wc.module.rules.push({ test: /\.svg$/, oneOf: [{ use: ["@svgr/webpack"] }, { loader: "url-loader" }] });
        wc.module.rules.push({ test: /\.mdx$/, use: () => ["mdx-loader"] });
        wc.resolve.alias = { ...wc.resolve.alias, underscore: "lodash" };
        wc.plugins.push(new webpack.DefinePlugin({ X: "1" }), new webpack.optimize.LimitChunkCountPlugin({ maxChunks: 1 }), new SvgPlugin());
        return c;
      },
    };
    expect(skippedTransforms(config, "/app", false)).toEqual([
      "webpack() rule /\\.svg$/ (@svgr/webpack)",
      "webpack() rule /\\.svg$/ (url-loader)",
      "webpack() rule /\\.mdx$/ (a use function)",
      'webpack() resolve.alias "underscore"',
      "webpack() plugin DefinePlugin",
      "webpack() plugin LimitChunkCountPlugin",
      "webpack() plugin SvgPlugin",
    ]);
    // A Turbopack build doesn't run webpack(): nothing to warn about.
    expect(skippedTransforms(config, "/app", true)).toEqual([]);
  });

  it("reports a webpack() that throws here as a whole", () => {
    const throws = { webpack: () => { throw new Error("no oneOf rule"); } };
    expect(skippedTransforms(throws, "/app", false)).toEqual(["webpack() (it couldn't be read here: no oneOf rule)"]);
  });

  it("says nothing for a plain app or a withAui-only app, in either bundler, on the config Next resolves", async () => {
    // Next's own loadConfig, which gives the adapter its ctx.config, from examples/next-hello's next.
    const next = createRequire(join(import.meta.dirname, "../../examples/next-hello/package.json"));
    const { default: loadConfig } = next("next/dist/server/config") as { default: (phase: string, dir: string, opts: object) => Promise<object> };
    const { PHASE_PRODUCTION_BUILD } = next("next/constants") as { PHASE_PRODUCTION_BUILD: string };
    const withAui = pathToFileURL(createRequire(join(import.meta.dirname, "../fixtures/next-generative/package.json")).resolve("@assistant-ui/next")).href;
    // Each app in its own folder: loadConfig keeps a folder's config once read.
    const dirs: string[] = [];
    const resolve = async (nextConfig?: string) => {
      const dir = mkdtempSync(join(tmpdir(), "appos-next-config-"));
      dirs.push(dir);
      writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
      if (nextConfig) writeFileSync(join(dir, "next.config.mjs"), nextConfig);
      return { dir, config: await loadConfig(PHASE_PRODUCTION_BUILD, dir, { silent: true }) };
    };
    try {
      const plain = await resolve();
      const aui = await resolve(`import { withAui } from ${JSON.stringify(withAui)};\nexport default withAui({});\n`);
      expect(Object.keys((aui.config as { turbopack: { rules: object } }).turbopack.rules)).toContain("*.tsx");
      for (const { dir, config } of [plain, aui]) {
        expect(skippedTransforms(config, dir, true)).toEqual([]);
        expect(skippedTransforms(config, dir, false)).toEqual([]);
      }
    } finally {
      for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    }
  });
});
