// appos-host/next: route matching and the server module for Next.js route
// handlers (docs/nextjs.md). The full build runs in tests/e2e/next.spec.ts.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
      load: async () => ({
        async GET(req: Request & { nextUrl: URL }, { params }: { params: Promise<{ id: string }> }) {
          return Response.json({ id: (await params).id, q: req.nextUrl.searchParams.get("q") });
        },
        POST() {
          throw new Error("boom");
        },
      }),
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
    const echo = serve([{ pathname: "/env", load: async () => ({ GET: () => Response.json({ key: g.process?.env?.AI_GATEWAY_API_KEY, secret: g.process?.env?.MY_SECRET ?? null }) }) }]);
    expect(await (await echo.fetch(new Request("https://app.test/env"))).json()).toEqual({ key: "appos", secret: null });
    expect(await (await echo.fetch(new Request("https://app.test/env"), { MY_SECRET: "s", AI_GATEWAY_API_KEY: "appos" })).json()).toEqual({ key: "appos", secret: "s" });
    expect((globalThis as { AI_SDK_DEFAULT_PROVIDER?: unknown }).AI_SDK_DEFAULT_PROVIDER).toBeUndefined();
  });

  it("answers 500 on each request to a route whose module fails to load, and still serves the others", async () => {
    const dir = mkdtempSync(join(tmpdir(), "appos-next-load-"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const file = join(dir, "route.mjs");
      writeFileSync(file, `throw new Error("no database at load");\nexport function GET() { return new Response("unreachable"); }\n`);
      const app = serve([
        { pathname: "/broken", load: () => import(pathToFileURL(file).href) },
        { pathname: "/ok", load: async () => ({ GET: () => new Response("ok") }) },
      ]);
      for (let i = 0; i < 2; i++) expect((await app.fetch(new Request("https://app.test/broken"))).status).toBe(500);
      expect(error).toHaveBeenCalledTimes(2);
      expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ message: "no database at load" }));
      expect(await (await app.fetch(new Request("https://app.test/ok"))).text()).toBe("ok");
    } finally {
      error.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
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

  /**
   * Writes an app's files to a folder outside this repo (`links`: symlinks,
   * as a workspace links a package), builds its /api/route route handler
   * with no @assistant-ui/next and the given next.config (`env`: the build's
   * process env on top of this one's, as Next loads .env files into it), and
   * answers what the route returns with the build's warnings and the server
   * module's source, or the build's error. The adapter runs in its own node
   * without pnpm's NODE_PATH, which reaches every package in this repo's
   * store. The server module loads in another node with an empty env, as in a
   * Worker or the page, and gets `secrets` as the cloud passes them.
   */
  function buildRoute(
    files: Record<string, string>,
    { config = {}, links = {}, env = {}, secrets }: { config?: object; links?: Record<string, string>; env?: Record<string, string>; secrets?: Record<string, string> } = {},
  ): { body: unknown; warnings: string[]; server: string } | string {
    const projectDir = mkdtempSync(join(tmpdir(), "appos-next-app-"));
    try {
      for (const [file, contents] of Object.entries(files)) {
        mkdirSync(dirname(join(projectDir, file)), { recursive: true });
        writeFileSync(join(projectDir, file), contents);
      }
      for (const [link, target] of Object.entries(links)) {
        mkdirSync(dirname(join(projectDir, link)), { recursive: true });
        symlinkSync(join(projectDir, target), join(projectDir, link), "dir");
      }
      const adapter = pathToFileURL(join(import.meta.dirname, "../../packages/appos-host/src/next/adapter.ts")).href;
      const routeOutputs = { ...outputs, appRoutes: [{ id: "/api", pathname: "/api", sourcePage: "/api/route" }] };
      const build = `import { writeApp } from ${JSON.stringify(adapter)};
        try {
          const { warnings } = await writeApp({ projectDir: process.argv[1], distDir: process.argv[1] + "/.next", config: ${JSON.stringify(config)}, outputs: ${JSON.stringify(routeOutputs)} });
          console.log(JSON.stringify(warnings));
        } catch (e) { console.log(e.message); }`;
      const built = spawnSync(process.execPath, ["--input-type=module", "-e", build, projectDir], { encoding: "utf8", env: { ...process.env, NODE_PATH: "", ...env } });
      let warnings: string[];
      try {
        warnings = JSON.parse(built.stdout);
      } catch {
        return built.stdout + built.stderr;
      }
      const serverFile = join(projectDir, ".next/appos/_appos/server.js");
      const load = `const server = (await import(${JSON.stringify(pathToFileURL(serverFile).href)})).default;
        console.log(JSON.stringify(await (await server.fetch(new Request("https://app.test/api"), ${JSON.stringify(secrets)})).json()));`;
      const loaded = spawnSync(process.execPath, ["--input-type=module", "-e", load], { encoding: "utf8", env: {} });
      try {
        return { body: JSON.parse(loaded.stdout), warnings, server: readFileSync(serverFile, "utf8") };
      } catch {
        return loaded.stdout + loaded.stderr;
      }
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  }

  it("builds an app with no @assistant-ui/next whose source mentions \"use generative\" in a comment", () => {
    const route = `// Toolkits that say "use generative" need withAui.
      export function GET() { return Response.json({ ok: true }); }`;
    expect(buildRoute({ "app/api/route.ts": route })).toMatchObject({ body: { ok: true }, warnings: [] });
  });

  it("builds an app with no @assistant-ui/next whose workspace-linked dependency mentions \"use generative\"", () => {
    // packages/tools is linked into node_modules, as pnpm links a workspace:*
    // dependency: its real path has no node_modules segment.
    const app = {
      "app/api/route.ts": `import { tools } from "tools";\nexport function GET() { return Response.json(tools); }`,
      "packages/tools/package.json": JSON.stringify({ name: "tools", type: "module", main: "index.js" }),
      "packages/tools/index.js": `// Compiled from a module that said "use generative".\nexport const tools = { ok: true };`,
    };
    expect(buildRoute(app, { links: { "node_modules/tools": "packages/tools" } })).toMatchObject({ body: { ok: true }, warnings: [] });
  });

  it("inlines next.config env and NEXT_PUBLIC_ variables where a route or a dependency reads them, at top level too, and ships no value the code doesn't read", () => {
    const app = {
      "app/api/route.ts": `import { site } from "dep";
        const api = process.env.API_URL;
        export function GET() { return Response.json({ api, site, inGet: process.env.API_URL, missing: process.env.NEXT_PUBLIC_MISSING ?? null }); }`,
      "node_modules/dep/package.json": JSON.stringify({ name: "dep", type: "module", main: "index.js" }),
      "node_modules/dep/index.js": "export const site = process.env.NEXT_PUBLIC_SITE;",
    };
    const config = { env: { API_URL: "https://api.test", UNREAD: "unread-config-value", NULLED: null } };
    const built = buildRoute(app, { config, env: { NEXT_PUBLIC_SITE: "https://site.test", NEXT_PUBLIC_UNREAD: "unread-public-value" } });
    expect(built).toMatchObject({ body: { api: "https://api.test", site: "https://site.test", inGet: "https://api.test", missing: null }, warnings: [] });
    const { server } = built as { server: string };
    expect(server).not.toContain("unread-config-value");
    expect(server).not.toContain("unread-public-value");
  });

  // A route that reads a server secret at its top level, in a dependency and inside GET.
  const secret = "sk-test-not-a-secret";
  const secretApp = {
    "app/api/route.ts": `import { depKey } from "dep";
      const key = process.env.OPENAI_API_KEY;
      export function GET() { return Response.json({ key: key ?? null, depKey: depKey ?? null, inGet: process.env.OPENAI_API_KEY ?? null }); }`,
    "node_modules/dep/package.json": JSON.stringify({ name: "dep", type: "module", main: "index.js" }),
    "node_modules/dep/index.js": "export const depKey = process.env.OPENAI_API_KEY;",
    ".env": `OPENAI_API_KEY=${secret}\n`,
  };

  it("keeps a .env secret that next.config env copies out of the public server module, and names it in the server env warning", () => {
    // The usual pattern: next.config.js has `env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY }`.
    const built = buildRoute(secretApp, { config: { env: { OPENAI_API_KEY: secret } }, env: { OPENAI_API_KEY: secret } });
    expect(built).toMatchObject({ body: { key: null, depKey: null, inGet: null }, warnings: [expect.stringMatching(/^server env OPENAI_API_KEY is not in the bundle\. Set it .* with `appos secrets/)] });
    expect((built as { server: string }).server).not.toContain(secret);
  });

  it("gives the cloud's secrets to reads at the top of a route and of its dependencies", () => {
    expect(buildRoute(secretApp, { secrets: { OPENAI_API_KEY: secret } })).toMatchObject({ body: { key: secret, depKey: secret, inGet: secret } });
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

  it("names experimental.swcPlugins and compiler transforms in either bundler, and not env, which the bundle applies", () => {
    const config = {
      env: { API_URL: "https://api.test" },
      experimental: { swcPlugins: [["@swc/plugin-relay", {}]] as [string, unknown][] },
      compiler: { removeConsole: true, styledComponents: { ssr: true }, define: {}, emotion: false, runAfterProductionCompile: async () => {} },
    };
    const expected = ['experimental.swcPlugins "@swc/plugin-relay"', "compiler.removeConsole", "compiler.styledComponents"];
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
