// appos-host/next: a Next.js build adapter (Next 16.2+, `adapterPath`) that
// writes the build as an appOS app folder, `<distDir>/appos/`, next to the
// normal output. The app needs no changes: set the adapter for one build,
//
//   NEXT_ADAPTER_PATH=$(node -p 'require.resolve("appos-host/next")') next build
//
// (`appos pack|sign|push|dev <dir>` do this for a Next.js folder), then pack
// the folder like any app. Without the variable, `next build` and Vercel are
// untouched. Design and limits: docs/nextjs.md.
//
// - Prerendered pages, their RSC payloads, static files and static metadata
//   routes become bundle files.
// - Route handlers are bundled from source into /_appos/server.js, one
//   `export default { fetch }` module (runtime.ts), declared as the
//   manifest's appos.server. The appOS cloud runs it as the app's server Worker;
//   the sandbox's service worker sends the page's requests for those routes
//   there, or to the page (page.ts), which runs it when there is no cloud.
//   Model strings use the AI SDK's gateway provider, answered by appOS.
//   `"use generative"` modules are compiled for the server with the app's own
//   compiler, the one withAui's loader runs in `next build`.
// - NEXT_PUBLIC_* and next.config's env are inlined where the code reads
//   `process.env.NAME`, as Next inlines them: the server module is public.
//   Server env (what .env files hold, but NEXT_PUBLIC_*) never enters the
//   bundle, even when next.config's env copies it under the same name: the
//   build lists it, for `appos secrets`.
// - Dynamic pages, server actions, middleware and image optimization have no
//   server here: the build warns, and `next/image` is built unoptimized.
import { build, type Loader, type Plugin } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The adapter runs from dist/next.js (its runtime files are dist/next-*.js),
// or from src/next/adapter.ts in the appOS repo (Node strips the types).
const fromSource = import.meta.url.endsWith(".ts");
const sibling = (name: "runtime" | "page" | "server") =>
  fileURLToPath(new URL(fromSource ? `./${name}.ts` : `./next-${name}.js`, import.meta.url));

interface Output {
  id: string;
  pathname: string;
  filePath?: string;
  sourcePage?: string;
  parentOutputId?: string;
  fallback?: { filePath?: string };
}

interface BuildContext {
  outputs: {
    pages: Output[];
    pagesApi: Output[];
    appPages: Output[];
    appRoutes: Output[];
    prerenders: Output[];
    staticFiles: Output[];
    middleware?: Output;
  };
  projectDir: string;
  distDir: string;
  config: {
    pageExtensions?: string[];
    turbopack?: { rules?: Record<string, unknown>; resolveAlias?: Record<string, unknown> };
    webpack?: ((config: unknown, context: unknown) => unknown) | null;
    env?: Record<string, string | undefined>;
    experimental?: { swcPlugins?: [string, unknown][] };
    compiler?: Record<string, unknown>;
  };
}

const SCRIPT = `<script src="/_appos/next.js"></script>`;

/** Where a built file is served in the bundle. HTML pages become `<path>/index.html`. */
function bundlePath(pathname: string, file: string): string {
  if (!file.endsWith(".html")) return pathname;
  if (pathname === "/") return "/index.html";
  if (pathname === "/_not-found" || pathname === "/404") return "/404.html";
  return `${pathname}/index.html`;
}

function routeSource(projectDir: string, sourcePage: string, extensions: string[]): string | undefined {
  for (const dir of ["app", "src/app"]) {
    for (const ext of extensions) {
      const file = join(projectDir, dir, `${sourcePage}.${ext}`);
      if (existsSync(file)) return file;
    }
  }
  return undefined;
}

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".html"))
    .map((e) => join(e.parentPath, e.name));
}

/** Resolves next/server to appOS's shim and server-only to nothing. */
const nextShims: Plugin = {
  name: "appos-next-shims",
  setup(b) {
    b.onResolve({ filter: /^next\/server(\.js)?$/ }, () => ({ path: sibling("server") }));
    b.onResolve({ filter: /^(server-only|client-only)$/ }, () => ({ path: "empty", namespace: "appos-empty" }));
    b.onLoad({ filter: /.*/, namespace: "appos-empty" }, () => ({ contents: "", loader: "js" }));
  },
};

/** What the adapter uses of @assistant-ui/x-generative-compiler. */
interface GenerativeCompiler {
  isGenerativeSource(filename: string, source: string): boolean;
  compileGenerative(source: string, options: { target: "server"; filename: string; injectServerOnly: boolean }): { code: string };
}

/**
 * The app's own "use generative" compiler: the one its @assistant-ui/next
 * depends on, which withAui's loader runs in `next build`. Undefined when the
 * app has no @assistant-ui/next.
 */
async function appCompiler(projectDir: string): Promise<GenerativeCompiler | undefined> {
  let next: string;
  try {
    next = createRequire(join(projectDir, "package.json")).resolve("@assistant-ui/next");
  } catch {
    return undefined;
  }
  return import(/* @vite-ignore */ pathToFileURL(createRequire(next).resolve("@assistant-ui/x-generative-compiler")).href);
}

/**
 * Compiles `"use generative"` modules (assistant-ui toolkits) for the server
 * with the app's compiler, as @assistant-ui/next's loader does for Next's own
 * server build. Uncompiled, a toolkit keeps its client half (`humanTool()`,
 * `render`), which throws on import in a server module. `server-only` is
 * shimmed above, so the compiler's guard is left out. An app with no
 * @assistant-ui/next compiles nothing, as `next build` without withAui.
 */
const generative = (projectDir: string): Plugin => ({
  name: "appos-use-generative",
  setup(b) {
    b.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path }) => {
      const source = readFileSync(path, "utf8");
      if (!source.includes("use generative")) return undefined;
      const compiler = await appCompiler(projectDir);
      if (!compiler?.isGenerativeSource(path, source)) return undefined;
      const { code } = compiler.compileGenerative(source, { target: "server", filename: path, injectServerOnly: false });
      // The compiler keeps TypeScript and JSX; esbuild strips them as usual.
      const ext = extname(path);
      const loader: Loader = ext === ".tsx" ? "tsx" : ext.endsWith("ts") ? "ts" : "jsx";
      return { contents: code, loader };
    });
  },
});

/** Loaders the server bundle mirrors with its own esbuild plugin. */
const MIRRORED_LOADERS = new Set(["@assistant-ui/next/loader"]);

/** A loader entry's name: a string, or `{ loader, options }`. */
function loaderName(use: unknown): string | undefined {
  if (typeof use === "string") return use;
  const loader = (use as { loader?: unknown } | null)?.loader;
  return typeof loader === "string" ? loader : undefined;
}

/** The loaders one Turbopack rule runs: a loader list, a `{ loaders }` item, or a list of items. */
function turbopackLoaders(rule: unknown): string[] {
  if (Array.isArray(rule)) return rule.flatMap((r) => (r && typeof r === "object" && "loaders" in r ? turbopackLoaders(r) : (loaderName(r) ?? [])));
  const loaders = (rule as { loaders?: unknown[] } | null)?.loaders;
  return Array.isArray(loaders) ? loaders.flatMap((l) => loaderName(l) ?? []) : [];
}

interface WebpackRule {
  test?: unknown;
  loader?: unknown;
  use?: unknown;
  oneOf?: WebpackRule[];
  rules?: WebpackRule[];
}

/** Each webpack rule's loaders, by its test (a nested rule's own, or its parent's). A `use` function is "a use function". */
function webpackLoaders(rules: WebpackRule[], parentTest = "for every module"): { test: string; loaders: string[] }[] {
  return rules.flatMap((rule) => {
    if (!rule || typeof rule !== "object") return [];
    const test = rule.test === undefined ? parentTest : String(rule.test);
    const use = [rule.loader, ...(Array.isArray(rule.use) ? rule.use : [rule.use])].flatMap((u) => (typeof u === "function" ? "a use function" : (loaderName(u) ?? [])));
    const nested = webpackLoaders([...(rule.oneOf ?? []), ...(rule.rules ?? [])], test);
    return use.length ? [{ test, loaders: use }, ...nested] : nested;
  });
}

/**
 * Stands in for `context.webpack` (Next's webpack) when webpack() is read
 * here: any class read from it (`new webpack.DefinePlugin(...)`) makes an
 * object of that class's name, so the plugin is reported by name.
 */
function webpackStandIn(name = "webpack"): unknown {
  return new Proxy(function () {}, {
    get: (_, key) => (typeof key === "string" ? webpackStandIn(key) : undefined),
    construct: () => new { [name]: class {} }[name](),
  });
}

/** A webpack plugin's class or function name. */
function pluginName(plugin: unknown): string {
  const name = (typeof plugin === "function" ? plugin : (plugin as object | null)?.constructor)?.name;
  return name && name !== "Object" ? name : "(unnamed)";
}

/**
 * What next.config adds to a build that the server bundle doesn't apply, one
 * line each: route handlers are bundled from source with esbuild, so a
 * transform the app relies on would otherwise be dropped without a word.
 * Either bundler: experimental.swcPlugins and compiler transforms. A Turbopack
 * build: turbopack.rules and turbopack.resolveAlias. A webpack build: the
 * rules, aliases and plugins its `webpack()` adds, read by calling it on an
 * empty config, or one line for the whole webpack() when that throws.
 */
export function skippedTransforms(config: BuildContext["config"], projectDir: string, turbopack = !!process.env.TURBOPACK): string[] {
  const skipped = (loaders: string[]) => loaders.filter((l) => !MIRRORED_LOADERS.has(l));
  const isSet = (v: unknown) => !!v && !(typeof v === "object" && Object.keys(v).length === 0);
  const found = [
    ...(config.experimental?.swcPlugins ?? []).map(([name]) => `experimental.swcPlugins "${name}"`),
    // runAfterProductionCompile is a hook after the build, not a transform.
    ...Object.entries(config.compiler ?? {}).flatMap(([key, value]) => (key !== "runAfterProductionCompile" && isSet(value) ? [`compiler.${key}`] : [])),
  ];
  if (turbopack) {
    for (const [glob, rule] of Object.entries(config.turbopack?.rules ?? {})) {
      const loaders = skipped(turbopackLoaders(rule));
      if (loaders.length) found.push(`turbopack.rules "${glob}" (${loaders.join(", ")})`);
    }
    for (const key of Object.keys(config.turbopack?.resolveAlias ?? {})) found.push(`turbopack.resolveAlias "${key}"`);
    return found;
  }
  if (typeof config.webpack !== "function") return found;
  const empty = { module: { rules: [] as WebpackRule[] }, plugins: [] as unknown[], resolve: { alias: {} as Record<string, unknown> | { name: string }[], fallback: {}, extensions: [] }, externals: [], optimization: {}, output: {}, experiments: {} };
  let result: unknown;
  try {
    result = config.webpack(empty, { isServer: true, dev: false, nextRuntime: "nodejs", dir: projectDir, buildId: "appos", config, defaultLoaders: {}, webpack: webpackStandIn() });
  } catch (e) {
    return [...found, `webpack() (it couldn't be read here: ${e instanceof Error ? e.message : String(e)})`];
  }
  const read = (result ?? empty) as Partial<typeof empty>;
  for (const { test, loaders } of webpackLoaders(read.module?.rules ?? [])) {
    const left = skipped(loaders);
    if (left.length) found.push(`webpack() rule ${test} (${left.join(", ")})`);
  }
  const alias = read.resolve?.alias ?? {};
  for (const key of Array.isArray(alias) ? alias.map((a) => a.name) : Object.keys(alias)) found.push(`webpack() resolve.alias "${key}"`);
  for (const plugin of read.plugins ?? []) found.push(`webpack() plugin ${pluginName(plugin)}`);
  return found;
}

const ENV_FILES = [".env.production.local", ".env.local", ".env.production", ".env"];

/** Names in the project's .env files that aren't NEXT_PUBLIC_: server secrets. */
export function serverEnvNames(projectDir: string): string[] {
  const names = new Set<string>();
  for (const f of ENV_FILES) {
    const file = join(projectDir, f);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
      if (m && !m[1].startsWith("NEXT_PUBLIC_")) names.add(m[1]);
    }
  }
  return [...names];
}

/** Adds appos.server to the app's manifest, keeping what it declares. */
function declareServer(out: string, routes: string[]): void {
  const file = ["manifest.webmanifest", "manifest.json"].map((f) => join(out, f)).find(existsSync)!;
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  manifest.appos = { ...manifest.appos, server: { main: "_appos/server.js", routes } };
  writeFileSync(file, JSON.stringify(manifest));
}

export async function writeApp(ctx: BuildContext): Promise<{ out: string; routes: string[]; warnings: string[] }> {
  const { outputs, projectDir } = ctx;
  const out = join(ctx.distDir, "appos");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const put = (path: string, from: string) => {
    const target = join(out, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(from, target);
  };

  // Static files and prerenders: what a CDN would serve.
  const served = new Set<string>();
  for (const f of outputs.staticFiles) {
    if (!f.filePath || f.pathname === "/500") continue;
    put(bundlePath(f.pathname, f.filePath), f.filePath);
    served.add(f.pathname);
  }
  for (const p of outputs.prerenders) {
    const file = p.fallback?.filePath;
    if (!file || p.pathname.startsWith("/_global-error")) continue;
    put(bundlePath(p.pathname, file), file);
    served.add(p.pathname);
    if (p.parentOutputId) served.add(p.parentOutputId);
  }
  const isServed = (o: Output) => served.has(o.pathname) || served.has(o.id);

  // Route handlers with no static answer run in the app's server module.
  const extensions = ctx.config.pageExtensions ?? ["tsx", "ts", "jsx", "js"];
  const warnings: string[] = [];
  const routes: { pathname: string; file: string }[] = [];
  for (const r of outputs.appRoutes) {
    if (r.pathname.endsWith(".rsc") || isServed(r) || routes.some((x) => x.pathname === r.pathname)) continue;
    const file = r.sourcePage && routeSource(projectDir, r.sourcePage, extensions);
    if (file) routes.push({ pathname: r.pathname, file });
    else warnings.push(`${r.pathname}: no source for this route handler (metadata routes must be static).`);
  }
  for (const p of outputs.appPages) {
    if (p.pathname.endsWith(".rsc") || p.pathname.startsWith("/_") || isServed(p)) continue;
    warnings.push(`${p.pathname}: a dynamic page. appOS serves prerendered pages only; make it static.`);
  }
  for (const p of [...outputs.pages, ...outputs.pagesApi]) {
    if (!isServed(p) && !p.pathname.startsWith("/_")) warnings.push(`${p.pathname}: pages/ routes that run on a server aren't supported.`);
  }
  if (outputs.middleware) warnings.push("middleware (proxy) doesn't run in appOS yet; it is skipped.");

  if (routes.length) {
    // /_appos/server.js is public: the page fetches it to run routes itself.
    // NEXT_PUBLIC_ variables and next.config's env are inlined where the code
    // reads them, as Next inlines them, so only values it reads ship. A
    // next.config env name that .env lists is server env: it stays out, and
    // the cloud supplies it (`appos secrets`), read at request time.
    const secrets = serverEnvNames(projectDir);
    if (secrets.length) {
      warnings.push(`server env ${secrets.join(", ")} is not in the bundle. Set it for the app's cloud server with \`appos secrets <dir> --key <keyfile>\`; without the cloud, route handlers run in the page without it.`);
    }
    for (const what of skippedTransforms(ctx.config, projectDir)) {
      warnings.push(`next.config's ${what} doesn't apply to route handlers: appOS bundles them from source with esbuild. A route that relies on it may fail or behave differently than in \`next build\`.`);
    }
    const inlined = [...Object.entries(process.env).filter(([k]) => k.startsWith("NEXT_PUBLIC_")), ...Object.entries(ctx.config.env ?? {}).filter(([k]) => !secrets.includes(k))];
    const define = Object.fromEntries(inlined.filter(([k, v]) => v != null && /^[A-Za-z_$][\w$]*$/.test(k)).map(([k, v]) => [`process.env.${k}`, JSON.stringify(v)]));
    const entry = [
      `import { serve } from ${JSON.stringify(sibling("runtime"))};`,
      // Each route's module loads on its first request (serve()); esbuild keeps it in this one file.
      `export default serve([${routes.map((r) => `{ pathname: ${JSON.stringify(r.pathname)}, load: () => import(${JSON.stringify(r.file)}) }`).join(", ")}]);`,
    ].join("\n");
    const tsconfig = join(projectDir, "tsconfig.json");
    await build({
      stdin: { contents: entry, resolveDir: projectDir, sourcefile: "appos-server.js", loader: "js" },
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      minify: true,
      legalComments: "none",
      jsx: "automatic",
      outfile: join(out, "_appos/server.js"),
      tsconfig: existsSync(tsconfig) ? tsconfig : undefined,
      banner: { js: `globalThis.process??={env:{NODE_ENV:"production"}};` },
      define: { ...define, "process.env.NODE_ENV": '"production"' },
      plugins: [nextShims, generative(projectDir)],
      logLevel: "warning",
    });
  }

  // The page shim goes first in every page, before Next's own scripts.
  await build({
    stdin: {
      contents: `import { install } from ${JSON.stringify(sibling("page"))};\ninstall();`,
      resolveDir: projectDir,
      sourcefile: "appos-page.js",
      loader: "js",
    },
    bundle: true,
    format: "iife",
    target: "es2022",
    minify: true,
    outfile: join(out, "_appos/next.js"),
    logLevel: "warning",
  });
  for (const file of htmlFiles(out)) {
    const html = readFileSync(file, "utf8");
    const head = /<head[^>]*>/i.exec(html);
    writeFileSync(file, head ? html.replace(head[0], head[0] + SCRIPT) : SCRIPT + html);
  }

  // appOS reads the app's name and icons from its manifest (app/manifest.ts).
  if (!existsSync(join(out, "manifest.webmanifest")) && !existsSync(join(out, "manifest.json"))) {
    const index = existsSync(join(out, "index.html")) ? readFileSync(join(out, "index.html"), "utf8") : "";
    const title = /<title>([^<]*)<\/title>/i.exec(index)?.[1];
    const pkg = join(projectDir, "package.json");
    const name = title || (existsSync(pkg) ? JSON.parse(readFileSync(pkg, "utf8")).name : undefined) || "Next.js app";
    writeFileSync(join(out, "manifest.webmanifest"), JSON.stringify({ name, start_url: "/" }, null, 2) + "\n");
  }
  if (routes.length) declareServer(out, routes.map((r) => r.pathname));

  return { out, routes: routes.map((r) => r.pathname), warnings };
}

const adapter = {
  name: "appOS",
  modifyConfig<C extends { images?: object }>(config: C, { phase }: { phase: string }): C {
    // No image optimizer runs in appOS: next/image serves the files as they are.
    if (phase !== "phase-production-build") return config;
    return { ...config, images: { ...config.images, unoptimized: true } };
  },
  async onBuildComplete(ctx: BuildContext) {
    const { out, routes, warnings } = await writeApp(ctx);
    for (const w of warnings) console.warn(`appOS: ${w}`);
    const where = relative(process.cwd(), out) || out;
    console.log(`appOS: wrote ${where}${routes.length ? ` with route handlers ${routes.join(", ")}` : ""}`);
  },
};

export default adapter;
