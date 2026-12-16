// The main module of a host's box for one LiveWorker (box.ts boxModules), run in the box as it is: Node strips its
// types. It makes the app's class, wrapped as the cloud wraps it (appos.js), over the box's own SQLite file, and answers
// the host's calls into it (box.ts boxedLiveWorker), which arrive as requests carrying CALL_HEADER. env.appos's platform
// calls go to the host through the box's PLATFORM_BINDING (box.ts boxPlatform), the facet's InstanceApi in the cloud. It
// runs beside the app's code, so it holds nothing that code may not have: the host takes every answer from here as the
// app's, and answers its platform calls for this LiveWorker alone.
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { PLATFORM_CALLS, fromWire, toWire } from "./box-wire.ts";
import { fileStorage } from "./durable-sql.ts";

/** The header on the host's own calls (box.ts's CALL_HEADER), which a client's request never keeps. */
const CALL_HEADER = "x-appos-call";
/** The binding in the box's env whose fetch reaches the host's platform (box.ts BOX_PLATFORM). Not in the class's env. */
const PLATFORM_BINDING = "APPOS_PLATFORM";
/** The LiveWorker's storage: one SQLite file in the box's folder, its working directory. */
const DATABASE = "liveworker.sqlite";
/** The calls env.appos looks for before making them: one the host doesn't offer is left out, and the app sees the feature absent. */
const OPTIONAL = new Set(["people", "signUrl", "sealKey", "oauthClient", "removeNotification", "connections", "hostCall", "blobPut", "storageChanged"]);

type Platform = Partial<Record<string, (...args: unknown[]) => unknown>>;

type Binding = { fetch(input: string, init?: RequestInit): Promise<Response> };

type Facet = {
  fetch(request: Request): Response | Promise<Response>;
  __apposAttach(platform: object, info: unknown): unknown;
  __apposRpc(method: unknown, args: unknown, caller: unknown): Promise<unknown>;
  __apposUpgrade(from: unknown, to: unknown): Promise<unknown>;
};

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "cloudflare:workers" ? { url: new URL("./cloudflare-workers.ts", import.meta.url).href, shortCircuit: true } : next(specifier, context),
});
// A path in a variable, so TypeScript leaves the import of a module it can't see alone.
const APPOS = "./appos.js";
const classes = Object.values((await import(APPOS)) as Record<string, unknown>);
if (classes.length !== 1 || typeof classes[0] !== "function") throw new Error("appos.js exports one class, the LiveWorker's.");
const LiveWorker = classes[0] as new (ctx: object, env: Record<string, string>) => Facet;

/** A failed notification keeps its ID so the host can retry the original timestamp. */
function changeReporter(changed: () => boolean, notify: (id: string) => unknown) {
  let pending: string | undefined;
  let sending = Promise.resolve();
  const send = async () => {
    const id = pending;
    if (!id) return;
    try {
      await notify(id);
      if (pending === id) pending = undefined;
    } catch (e) {
      console.error("Could not report a storage change:", e);
    }
  };
  return () => {
    if (changed()) pending = randomUUID();
    if (pending) sending = sending.then(send);
    return sending;
  };
}

/** The platform env.appos calls: the host's answer for each call it offers, through its binding. */
async function platformOf(binding: Binding | undefined): Promise<Platform> {
  const offered = new Set<string>();
  if (binding) {
    const answer: unknown = await (await binding.fetch("http://appos.invalid/")).json();
    const methods = typeof answer === "object" && answer !== null && "methods" in answer ? answer.methods : undefined;
    if (!Array.isArray(methods)) throw new Error("The host's platform didn't say which calls it offers.");
    for (const name of methods) if (PLATFORM_CALLS.includes(name)) offered.add(name);
  }
  const platform: Platform = {};
  for (const name of PLATFORM_CALLS) {
    if (offered.has(name)) platform[name] = (...args) => ask(binding!, name, args);
    else if (!OPTIONAL.has(name))
      // A rejection, not a throw, as the call it stands for would fail: an app's .catch() sees it.
      platform[name] = () => Promise.reject(new Error(`unsupported: this host doesn't give a LiveWorker the platform's ${name} yet.`));
  }
  return Object.freeze(platform);
}

async function ask(binding: Binding, name: string, args: unknown[]): Promise<unknown> {
  const response = await binding.fetch(`http://appos.invalid/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(toWire(args)) });
  const answer: unknown = await response.json();
  if (typeof answer === "object" && answer !== null) {
    if ("error" in answer && typeof answer.error === "string") throw new Error(answer.error);
    if ("result" in answer) return fromWire(answer.result);
  }
  throw new Error(`The host answered the platform's ${name} with ${response.status} and no result.`);
}

const CALLS: Record<string, (worker: Facet, args: unknown[], platform: object) => unknown> = {
  attach: (worker, [info], platform) => worker.__apposAttach(platform, info),
  rpc: (worker, [method, args, caller]) => worker.__apposRpc(method, args, caller),
  upgrade: (worker, [from, to]) => worker.__apposUpgrade(from, to),
};

async function dispatch(request: Request, worker: Facet, platform: object): Promise<Response> {
  const op = request.headers.get(CALL_HEADER);
  if (op === null) return worker.fetch(request);
  const call = Object.hasOwn(CALLS, op) ? CALLS[op] : undefined;
  if (!call) return Response.json({ error: `There's no call ${JSON.stringify(op)} into a LiveWorker.` }, { status: 400 });
  try {
    const args: unknown = await request.json();
    return Response.json({ result: (await call(worker, Array.isArray(args) ? args : [], platform)) ?? null });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

let worker: Facet | undefined;
let platform: Promise<Platform> | undefined;
let storage: ReturnType<typeof fileStorage> | undefined;
let reporter: ReturnType<typeof changeReporter> | undefined;

export default {
  async fetch(request: Request, env: Record<string, unknown>): Promise<Response> {
    const { [PLATFORM_BINDING]: binding, ...secrets } = env;
    const offered = await (platform ??= platformOf(binding as Binding | undefined).catch((e: unknown) => {
      platform = undefined;
      throw e;
    }));
    try {
      if (!storage) {
        storage = fileStorage(join(process.cwd(), DATABASE), !!offered.storageChanged);
        if (storage.changed && offered.storageChanged) reporter = changeReporter(storage.changed, offered.storageChanged);
      }
      worker ??= new LiveWorker({ storage: storage.storage }, secrets as Record<string, string>);
      return await dispatch(request, worker, offered);
    } finally {
      await reporter?.();
    }
  },
};
