#!/usr/bin/env node
// Before a deploy (deploy.mjs build): the modules every app backend loads (workers/cloud/runtime.ts backendModules:
// appos.js, appos-prims.js and the app's own app.js) are module source held in strings, which neither TypeScript nor
// the Worker's build reads. Here they are linked as real modules (node:vm SourceTextModule), the way the Worker
// Loader links them, so an import with no matching export ("does not provide an export named …", as 35858664 shipped)
// fails the deploy instead of every app backend. Then appos-prims.js runs, and each name appos.js takes from it must
// be defined; then appos.js runs, so one that throws while it loads fails too, and it must export the app's class,
// wrapped. Run with --experimental-vm-modules.
import { build } from "esbuild-wasm";
import vm from "node:vm";

const bundled = (await build({
  entryPoints: ["workers/cloud/runtime.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  external: ["cloudflare:*", "node:*"],
  logLevel: "error",
})).outputFiles[0].text;
const { backendModules } = await import(`data:text/javascript;base64,${Buffer.from(bundled).toString("base64")}`);

// An app as a deploy stores it: one Durable Object class, which appos.js wraps and re-exports.
const app = `import { DurableObject } from "cloudflare:workers";\nexport class App extends DurableObject {}\n`;
const sources = backendModules(app, ["App"], { attachFirst: true, storageBytes: 1 });
// The Workers globals a module may touch while it loads; the JavaScript built-ins are the context's own, as in an isolate.
const WEB = ["console", "crypto", "fetch", "Request", "Response", "Headers", "URL", "URLSearchParams", "TextEncoder", "TextDecoder", "AbortController", "AbortSignal", "ReadableStream", "WritableStream", "TransformStream", "Blob", "atob", "btoa", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "queueMicrotask", "structuredClone", "performance", "WebSocket", "Event", "EventTarget"];
const context = vm.createContext(Object.fromEntries(WEB.filter((k) => k in globalThis).map((k) => [k, globalThis[k]])));
const platform = {
  "node:async_hooks": "export class AsyncLocalStorage { run(_s, f, ...a) { return f(...a); } getStore() {} }",
  "cloudflare:workers": "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
};
const modules = new Map();
const load = (name) => {
  let m = modules.get(name);
  if (!m) {
    const text = sources[name]?.js ?? platform[name];
    if (text === undefined) throw new Error(`appos.js imports ${name}, which no backend has`);
    m = new vm.SourceTextModule(text, { identifier: name, context });
    modules.set(name, m);
  }
  return m;
};
const failures = [];
try {
  await load("appos.js").link((specifier) => load(specifier.replace(/^\.\//, "")));
} catch (e) {
  failures.push(`linking appos.js: ${e.message}`);
}
if (!failures.length) {
  const prims = load("appos-prims.js");
  await prims.evaluate();
  const wanted = [...sources["appos.js"].js.matchAll(/import\s*\{([^}]*)\}\s*from\s*"\.\/appos-prims\.js"/g)].flatMap((m) => m[1].split(",").map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean));
  if (!wanted.length) failures.push("appos.js imports nothing from appos-prims.js: this check no longer matches the runtime");
  for (const name of wanted) if (prims.namespace[name] === undefined) failures.push(`appos-prims.js's ${name} is undefined`);
}
if (!failures.length) {
  const appos = load("appos.js");
  try {
    await appos.evaluate();
    const wrapped = appos.namespace.App;
    if (typeof wrapped !== "function") failures.push("appos.js doesn't export the app's class App");
    else if (wrapped === load("app.js").namespace.App) failures.push("appos.js exports the app's class App unwrapped");
  } catch (e) {
    failures.push(`running appos.js: ${e instanceof Error ? e.message : String(e)}`);
  }
}
if (failures.length) {
  console.error(`The runtime's modules don't load:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`runtime modules link and load: ${[...modules.keys()].join(", ")}`);
