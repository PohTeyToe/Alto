// The backend half of the app load check (check-app-load.mjs): an app's built LiveWorker (dist/backend.js) started as the
// cloud starts it (workers/cloud/app-runner.ts), in workerd (Miniflare, wrangler's own copy). The Worker Loader loads it
// among the runtime's modules, with the runtime's date and flags and no network. Each class in alto.actors gets a new file
// as a facet, is attached, and answers one request of its owner's: the list of its tools where the app has alto.mcp, else
// GET /. It fails when the module throws as it loads, a class isn't there or can't be made, or the request throws or is
// answered with a 5xx.
//
// A page's stand-in can't see any of this, and a browser has what a Worker doesn't: on Dec 28, 2026 a Slides whose module
// asked for `document` passed the page's check, and no deck could have started.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { build } from "esbuild-wasm";

const repo = resolve(import.meta.dirname, "..");
const OWNER = "user_check";

/** The runtime as this repository has it: its modules are strings in a TypeScript file. */
let runtime;
const loadRuntime = () =>
  (runtime ??= build({ entryPoints: [join(repo, "workers/cloud/runtime.ts")], bundle: true, write: false, format: "esm", platform: "neutral", external: ["cloudflare:*", "node:*"], logLevel: "error" }).then(
    ({ outputFiles }) => import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`),
  ));

/** The file's supervisor: it starts the class as a facet and asks it one thing. What went wrong, or null. */
const supervisor = (load, ask) => `import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
const load = ${JSON.stringify(load)};
const ask = ${JSON.stringify(ask)};
/** Of what env.alto asks the cloud for (its InstanceApi), only who is on the file: the owner alone. */
export class Platform extends WorkerEntrypoint {
  members() {
    return { owner: "${OWNER}", members: [], roles: {} };
  }
  profiles() {
    return [{ id: "${OWNER}", role: "owner", name: "Check" }];
  }
}
export class File extends DurableObject {
  async start(name) {
    let step = "didn't start";
    try {
      const facet = this.ctx.facets.get("app", () => ({
        class: this.env.LOADER.get("check", () => ({ ...load, env: {}, globalOutbound: null })).getDurableObjectClass(name, { props: { room: 0, at: Date.now() } }),
      }));
      await facet.__altoAttach(this.ctx.exports.Platform({ props: {} }), { app: "did:web:check.example", owner: "${OWNER}", version: "0.0.1", instance: { className: name, name: name + "-check", owner: "${OWNER}" }, origins: ["https://alto-os.com"] });
      step = "threw on " + ask.what;
      const res = await facet.fetch(new Request("https://check.example" + ask.path, ask.init));
      const said = (await res.text()).slice(0, 300);
      return res.status >= 500 && res.status !== 501 ? "answered " + ask.what + " with " + res.status + ": " + said : null;
    } catch (e) {
      return step + ": " + (e?.stack ?? e);
    }
  }
}
export default {
  async fetch(request, env) {
    const problems = [];
    for (const name of await request.json()) {
      const problem = await env.FILE.get(env.FILE.idFromName(name)).start(name);
      if (problem) problems.push("its LiveWorker " + name + " " + problem);
    }
    return Response.json(problems);
  },
};`;

/** The problems with `dist`'s backend.js started as the cloud starts it; empty when every class did. */
export async function checkAppBackend(dist) {
  const { alto = {} } = JSON.parse(readFileSync(join(dist, "manifest.webmanifest"), "utf8"));
  const classes = Object.keys(alto.actors ?? {});
  if (!classes.length) return ["it has a backend.js, and its manifest's alto.actors names no class"];
  const { backendModules, CLOUD_BACKEND, COMPATIBILITY_DATE, COMPATIBILITY_FLAGS } = await loadRuntime();
  const settings = { compatibilityDate: COMPATIBILITY_DATE, compatibilityFlags: [...COMPATIBILITY_FLAGS] };
  const load = { ...settings, mainModule: "alto.js", modules: backendModules(readFileSync(join(dist, "backend.js"), "utf8"), classes, { ...CLOUD_BACKEND, storageBytes: 1 << 28 }) };
  const headers = { "x-alto-user": OWNER, "x-alto-roles": "owner" };
  const ask = alto.mcp
    ? { what: "tools/list", path: "/mcp", init: { method: "POST", headers: { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) } }
    : { what: "GET /", path: "/", init: { headers } };
  const { Miniflare } = await import(createRequire(createRequire(import.meta.url).resolve("wrangler/package.json")).resolve("miniflare"));
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "app-backend-check",
          ...settings,
          manifest: { mainModule: "check.js", modules: { "check.js": { type: "esm", contents: supervisor(load, ask) } } },
          env: { LOADER: { type: "worker-loader" }, FILE: { type: "durable-object", worker: "app-backend-check", exportName: "File" } },
          exports: { File: { type: "durable-object", storage: "sqlite" } },
        },
      },
    ],
  });
  try {
    const text = await (await mf.dispatchFetch("http://check/", { method: "POST", body: JSON.stringify(classes) })).text();
    try {
      return JSON.parse(text);
    } catch {
      return [`its backend's check didn't run: ${text.slice(0, 500)}`];
    }
  } catch (e) {
    return [`its backend's check didn't run: ${e instanceof Error ? e.message : String(e)}`];
  } finally {
    await mf.dispose().catch(() => {});
  }
}
