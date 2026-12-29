/**
 * Uploads a new version of a Worker with static assets over Cloudflare's API, not live, as `wrangler versions upload`
 * does, in the three calls it takes: the list of the assets (which answers with the ones Cloudflare doesn't have), those
 * files, and the version. Wrangler makes three more before them (the service, its secrets, its settings: ~0.7 s) and
 * takes ~0.35 s to start. scripts/deploy-dashboard.mjs uploads the dashboard's two Workers with it.
 *
 * It sends what wrangler sends, and only what it knows how to: a config key, a kind of binding or a kind of file it
 * doesn't know throws before anything is sent, and the caller uploads with wrangler. So does every failure: an upload
 * puts nothing live.
 * - An asset is named by BLAKE3 of its contents in base64 and its extension, 32 hex characters, as wrangler names it:
 *   Cloudflare keeps the files it has by that name, so only changed ones are sent, whichever of the two uploaded before.
 * - Its content type is wrangler's (the `mime` package's), for the kinds of files the site has: TYPES.
 * - The module goes with its source map, which Cloudflare reads an error's lines from, its sources named from the
 *   Worker's folder, as wrangler names them (sourceMapOf).
 * - The bindings are the config's, each as wrangler sends it; the Worker's secrets, which no config has, are kept
 *   (`keep_bindings`).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";
import { blake3 } from "./blake3.mjs";

/** Content types by extension, as wrangler's `mime` has them; null for one it has none for ("application/null"). */
const TYPES = {
  js: "text/javascript",
  mjs: "text/javascript",
  html: "text/html",
  css: "text/css",
  json: "application/json",
  map: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  woff2: "font/woff2",
  webmanifest: "application/manifest+json",
  md: "text/markdown",
  txt: "text/plain",
  zip: "application/zip",
  pdf: "application/pdf",
  wasm: "application/wasm",
  br: null,
  tgz: null,
};
/** Files at the assets' root that wrangler reads as rules, not as assets. The site has none. */
const RULES = [".assetsignore", "_redirects", "_headers", "_worker.js"];
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
/** The config keys this knows what to do with; `name`, `workers_dev`, `routes` and `preview_urls` are no version's. */
const KNOWN = ["$schema", "name", "main", "account_id", "compatibility_date", "compatibility_flags", "workers_dev", "routes", "preview_urls", "assets", "vars", "services", "r2_buckets", "ratelimits", "oidc_tokens", "observability"];

/** Throws unless `object` has only `keys`: what a config says more than this sends would be dropped silently. */
function only(object, keys, what) {
  const more = Object.keys(object).filter((k) => !keys.includes(k));
  if (more.length) throw new Error(`${what} has ${more.join(", ")}, which this upload doesn't know`);
}

/** The config's bindings as the API takes them, and its assets' settings. */
export function metadataOf(config) {
  only(config, KNOWN, "the config");
  const { assets = {} } = config;
  only(assets, ["directory", "binding", "run_worker_first", "not_found_handling", "html_handling"], "the config's assets");
  if (assets.run_worker_first !== undefined && typeof assets.run_worker_first !== "boolean") throw new Error("assets.run_worker_first is a list of routes, which this upload doesn't know");
  // In wrangler's order, so that what is sent is what it sends, to the byte.
  const bindings = [
    ...Object.entries(config.vars ?? {}).map(([name, value]) => (typeof value === "string" ? { name, type: "plain_text", text: value } : { name, type: "json", json: value })),
    ...(config.r2_buckets ?? []).map((b) => (only(b, ["binding", "bucket_name", "jurisdiction"], `bucket ${b.binding}`), { name: b.binding, type: "r2_bucket", bucket_name: b.bucket_name, ...(b.jurisdiction && { jurisdiction: b.jurisdiction }) })),
    ...(config.ratelimits ?? []).map((r) => (only(r, ["name", "namespace_id", "simple"], `rate limit ${r.name}`), { name: r.name, type: "ratelimit", namespace_id: r.namespace_id, simple: r.simple })),
    ...(config.services ?? []).map((s) => (only(s, ["binding", "service", "environment", "entrypoint"], `service ${s.binding}`), { name: s.binding, type: "service", service: s.service, ...(s.environment && { environment: s.environment }), ...(s.entrypoint && { entrypoint: s.entrypoint }) })),
    ...(config.oidc_tokens ?? []).map((o) => (only(o, ["binding", "audience"], `OIDC token ${o.binding}`), { name: o.binding, type: "oidc_token", audience: o.audience })),
    ...(assets.binding ? [{ name: assets.binding, type: "assets" }] : []),
  ];
  return {
    bindings,
    // The Worker's secrets stay as they are: no config has them.
    keep_bindings: ["secret_text", "secret_key"],
    ...(config.compatibility_date && { compatibility_date: config.compatibility_date }),
    compatibility_flags: config.compatibility_flags ?? [],
    assetConfig: { html_handling: assets.html_handling, not_found_handling: assets.not_found_handling, run_worker_first: assets.run_worker_first },
  };
}

/**
 * The source map wrangler's dry run wrote beside `bundle`, as wrangler uploads it: named as the module's, its sources
 * by their paths from `folder`, the Worker's (where its config is), where the dry run has them from where it wrote.
 */
export function sourceMapOf(bundle, folder) {
  const file = `${bundle}.map`;
  const map = JSON.parse(readFileSync(file, "utf8"));
  map.file = basename(bundle);
  if (map.sourceRoot) map.sourceRoot = relative(dirname(file), map.sourceRoot);
  map.sources = map.sources.map((source) => relative(folder, join(dirname(bundle), source)));
  return JSON.stringify(map);
}

/** The assets in `dir`: each by its address, with its name at Cloudflare, its size, its file and its content type. */
export function assetsOf(dir) {
  for (const name of RULES) if (statSync(join(dir, name), { throwIfNoEntry: false })) throw new Error(`the assets have a ${name}, which this upload doesn't read`);
  const assets = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    if (!entry.isFile()) throw new Error(`${file} is no plain file`);
    const extension = extname(file).substring(1);
    const type = TYPES[extension.toLowerCase()];
    if (type === undefined) throw new Error(`${file} is of a kind this upload has no content type for (scripts/deploy/upload.mjs TYPES)`);
    const base64 = readFileSync(file).toString("base64");
    const size = statSync(file).size;
    if (size > MAX_ASSET_BYTES) throw new Error(`${file} is over 25 MiB`);
    const path = `/${file.slice(dir.length).split(/[\\/]/).filter(Boolean).join("/")}`;
    assets[path] = { hash: blake3(Buffer.from(base64 + extension)).slice(0, 32), size, base64, type: type === null ? "application/null" : type.startsWith("text/") ? `${type}; charset=utf-8` : type };
  }
  return assets;
}

/**
 * Uploads `bundle` (the Worker's one module, as wrangler's dry run wrote it: its path, or a promise of it, awaited
 * once the assets are there) and `assets` (assetsOf) as a new version of the Worker `config` names, whose folder is
 * `folder`; answers its id. `annotations`: the version's message and tag.
 */
export async function uploadVersion({ config, folder, bundle, assets, token, account = config.account_id, annotations }) {
  const { assetConfig, ...metadata } = metadataOf(config);
  const call = async (path, init, what) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers }, signal: AbortSignal.timeout(60_000) });
    const body = await res.json().catch(() => ({}));
    if (!body.success) throw new Error(`${config.name}: ${what}: ${res.status} ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
    return body.result ?? {};
  };

  const manifest = Object.fromEntries(Object.entries(assets).map(([path, { hash, size }]) => [path, { hash, size }]));
  const session = await call(`scripts/${config.name}/assets-upload-session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ manifest }) }, "the assets' list");
  if (!session.jwt) throw new Error(`${config.name}: the assets' list was answered without a token`);
  // Another way of sending the files, one at a time, which Cloudflare turns on by this mark: wrangler knows it.
  if (JSON.parse(Buffer.from(session.jwt.split(".")[1] ?? "", "base64url").toString() || "{}").wrangler_single_asset_uploads === true) throw new Error(`${config.name}: Cloudflare asks for the files one at a time`);
  const byHash = new Map(Object.values(assets).map((a) => [a.hash, a]));
  let jwt = (session.buckets ?? []).length ? undefined : session.jwt;
  let sent = 0;
  await Promise.all(
    (session.buckets ?? []).map(async (bucket) => {
      const form = new FormData();
      for (const hash of bucket) {
        const asset = byHash.get(hash);
        if (!asset) throw new Error(`${config.name}: Cloudflare asks for a file the list doesn't have`);
        form.append(hash, new File([asset.base64], hash, { type: asset.type }), hash);
      }
      // With the session's token, not the account's. The answer that completes the upload has the token the version takes.
      const done = await call("assets/upload?base64=true", { method: "POST", headers: { authorization: `Bearer ${session.jwt}` }, body: form }, "the assets");
      if (done.jwt) jwt = done.jwt;
      sent += bucket.length;
    }),
  );
  if (!jwt) throw new Error(`${config.name}: the assets were sent, but no answer completed the upload`);

  const main = await bundle;
  const form = new FormData();
  form.set("metadata", JSON.stringify({ main_module: basename(main), ...metadata, annotations, assets: { jwt, config: assetConfig } }));
  form.set(basename(main), new File([readFileSync(main)], basename(main), { type: "application/javascript+module" }));
  form.set(`${basename(main)}.map`, new File([sourceMapOf(main, folder)], `${basename(main)}.map`, { type: "application/source-map" }));
  const version = await call(`scripts/${config.name}/versions?bindings_inherit=strict`, { method: "POST", body: form }, "the version");
  if (!version.id) throw new Error(`${config.name}: the version was answered without an id`);
  console.log(`${config.name}: version ${version.id} uploaded, not live: ${sent} of ${Object.keys(assets).length} assets were new.`);
  return version.id;
}
