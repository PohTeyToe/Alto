#!/usr/bin/env node
// appos: sign apps and send them to a running appOS. Zero dependencies
// (Node 20+), so it also runs on machines without this repo:
//   curl -fsSL "$APPOS_URL/__appos/cli.mjs" -o appos.mjs && node appos.mjs push .
//
//   appos push <dir|file.wbn|file.swbn> [--name <slot>] [--key <keyfile>] [--id <app id>]
//              [--url <appos>] [--token <t>] [--no-build]
//   appos sign <dir|file.wbn> --key <keyfile> [--id <app id>] [--out <file.swbn>] [--no-build]
//   appos keygen [<keyfile>] [--id <app.domain>]
//
// A folder is built first if it has a package.json "build" script (or a
// vite.config.* when run from the appOS repo), then dist/ (or build/, out/,
// or the folder itself) is packed into a .wbn and signed into a .swbn.
// `push` signs with a key kept per folder in ~/.config/appos/keys/, so the
// app keeps its id (k-<key hash>), origin and data across pushes.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SKIP = new Set(["node_modules", ".git", ".DS_Store"]);

function usage(code = 1) {
  console.error(
    "usage:\n" +
      "  appos push <dir|file.wbn|file.swbn> [--name <slot>] [--key <keyfile>] [--id <app id>]\n" +
      "             [--url <appos-url>] [--token <token>] [--no-build]\n" +
      "  appos sign <dir|file.wbn> --key <keyfile> [--id <app id>] [--out <file.swbn>] [--no-build]\n" +
      "  appos keygen [<keyfile>] [--id <app.domain>]\n" +
      "  token: --token, $APPOS_TOKEN, or .appos-token in the appOS repo\n" +
      "  url:   --url, $APPOS_URL, default http://localhost:10031\n" +
      "  id:    todo.example.com for a published app, default k-<key hash>",
  );
  process.exit(code);
}

function die(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  const out = { _: [], build: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-build") out.build = false;
    else if (a === "-h" || a === "--help") usage(0);
    else if (a.startsWith("--")) {
      const [k, v] = a.includes("=") ? a.slice(2).split(/=(.*)/s) : [a.slice(2), argv[++i]];
      if (v === undefined) usage();
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

function findToken(flag) {
  if (flag) return flag;
  if (process.env.APPOS_TOKEN) return process.env.APPOS_TOKEN.trim();
  for (const dir of [resolve(here, ".."), process.cwd()]) {
    const f = join(dir, ".appos-token");
    if (existsSync(f)) return readFileSync(f, "utf8").trim();
  }
  die("No token. Set APPOS_TOKEN (see .appos-token in the appOS repo) or pass --token.");
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name) || name.startsWith(".")) return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function run(cmd, args, cwd) {
  console.error(`$ ${[cmd, ...args].join(" ")}`);
  execFileSync(cmd, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
}

function build(dir) {
  const pkgPath = join(dir, "package.json");
  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (pkg.scripts?.build) {
      const pm = existsSync(join(dir, "pnpm-lock.yaml"))
        ? "pnpm"
        : existsSync(join(dir, "yarn.lock"))
          ? "yarn"
          : existsSync(join(dir, "bun.lockb")) || existsSync(join(dir, "bun.lock"))
            ? "bun"
            : "npm";
      run(pm, ["run", "build"], dir);
      return;
    }
  }
  // Example apps in the appOS repo have a vite.config.ts and use the repo's Vite.
  const config = ["vite.config.ts", "vite.config.js", "vite.config.mjs"]
    .map((f) => join(dir, f))
    .find(existsSync);
  const vite = resolve(here, "../node_modules/vite/bin/vite.js");
  if (config && existsSync(vite)) run(process.execPath, [vite, "build", "--config", config, "--logLevel", "warn"], dir);
}

function appRoot(dir) {
  for (const sub of ["dist", "build", "out"]) {
    if (existsSync(join(dir, sub, "index.html"))) return join(dir, sub);
  }
  if (existsSync(join(dir, "index.html"))) return dir;
  die(`No index.html in ${dir} (or its dist/, build/, out/).`);
}

function slotFor(dir, root) {
  for (const f of ["manifest.webmanifest", "manifest.json"]) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    try {
      const m = JSON.parse(readFileSync(p, "utf8"));
      if (m.short_name || m.name) return String(m.short_name || m.name);
    } catch {}
  }
  return basename(dir);
}

// --- Signed Web Bundles (see src/lib/swbn/integrity.ts for the format)

const MAGIC = Buffer.from([0xf0, 0x9f, 0x96, 0x8b, 0xf0, 0x9f, 0x93, 0xa6]);
const VERSION = Buffer.from([0x32, 0x00, 0x00, 0x00]);
const WBN_MAGIC = Buffer.from([0xf0, 0x9f, 0x8c, 0x90, 0xf0, 0x9f, 0x93, 0xa6]);
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

function cborHead(major, n) {
  const m = major << 5;
  if (n < 24) return Buffer.from([m | n]);
  if (n < 0x100) return Buffer.from([m | 24, n]);
  if (n < 0x10000) return Buffer.from([m | 25, n >> 8, n & 0xff]);
  const b = Buffer.alloc(5);
  b[0] = m | 26;
  b.writeUInt32BE(n, 1);
  return b;
}

/** Deterministic CBOR for byte strings, text, arrays and string-keyed maps. */
function cbor(v) {
  if (v instanceof Uint8Array) return Buffer.concat([cborHead(2, v.length), v]);
  if (typeof v === "string") {
    const b = Buffer.from(v, "utf8");
    return Buffer.concat([cborHead(3, b.length), b]);
  }
  if (Array.isArray(v)) return Buffer.concat([cborHead(4, v.length), ...v.map(cbor)]);
  if (v instanceof Map) {
    const entries = [...v].map(([k, val]) => [cbor(k), cbor(val)]).sort((a, b) => Buffer.compare(a[0], b[0]));
    return Buffer.concat([cborHead(5, entries.length), ...entries.flat()]);
  }
  throw new Error("cbor: unsupported value");
}

function u64(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}

function isSigned(bytes) {
  return bytes.length > 10 && bytes[0] === 0x84 && bytes[1] === 0x48 && MAGIC.equals(bytes.subarray(2, 10));
}

function isWebBundle(bytes) {
  return bytes.length > 10 && bytes[1] === 0x48 && WBN_MAGIC.equals(bytes.subarray(2, 10));
}

function base32(bytes) {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function rawPublicKey(privateKey) {
  return Buffer.from(crypto.createPublicKey(privateKey).export({ format: "jwk" }).x, "base64url");
}

function keyString(raw) {
  return `ed25519:${raw.toString("base64url")}`;
}

function keyAppId(raw) {
  return `k-${base32(crypto.createHash("sha256").update(raw).digest()).slice(0, 32)}`;
}

function readKey(file) {
  if (!existsSync(file)) die(`No key file at ${file}. Make one with: appos keygen ${file}`);
  const key = crypto.createPrivateKey(readFileSync(file));
  if (key.asymmetricKeyType !== "ed25519") die(`${file} is not an Ed25519 private key.`);
  return key;
}

function writeKey(file) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  writeFileSync(file, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600, flag: "wx" });
  return privateKey;
}

/** Signs a .wbn into a .swbn as `id`. */
function signBundle(wbn, privateKey, id) {
  if (!isWebBundle(wbn)) die("Not a Web Bundle (.wbn).");
  const raw = rawPublicKey(privateKey);
  const attributes = new Map([["webBundleId", id]]);
  const stripped = cbor([MAGIC, VERSION, attributes, []]);
  const sigAttrs = new Map([["ed25519PublicKey", raw]]);
  const attrBytes = cbor(sigAttrs);
  const hash = crypto.createHash("sha512").update(wbn).digest();
  const data = Buffer.concat([u64(hash.length), hash, u64(stripped.length), stripped, u64(attrBytes.length), attrBytes]);
  const signature = crypto.sign(null, data, privateKey);
  return Buffer.concat([cbor([MAGIC, VERSION, attributes, [[sigAttrs, signature]]]), wbn]);
}

function validId(id) {
  if (/^k-[a-z2-7]{32}$/.test(id) || /^dev-[a-z2-7]{32}$/.test(id)) return true;
  const labels = id.split(".");
  return (
    id.length <= 253 &&
    labels.length >= 3 &&
    labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) &&
    !/^[0-9]+$/.test(labels.at(-1)) &&
    !/^(k|dev|h|plc)(-|$)/.test(labels[0])
  );
}

function resolveId(flag, privateKey) {
  const ownId = keyAppId(rawPublicKey(privateKey));
  const id = flag ?? ownId;
  if (!validId(id)) die(`"${id}" is not a valid app id. Use app.yourdomain.com, or leave --id off for ${ownId}.`);
  if (/^(k|dev)-/.test(id) && id.slice(id.indexOf("-") + 1) !== ownId.slice(2)) {
    die(`${id} names a different key; this key signs as ${ownId}.`);
  }
  return id;
}

/** The stable dev key for a folder or file: ~/.config/appos/keys/<name>-<hash>.pem */
function devKeyFile(path) {
  const dir = process.env.APPOS_KEYS_DIR ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "appos", "keys");
  const tag = crypto.createHash("sha256").update(resolve(path)).digest("hex").slice(0, 12);
  const name = basename(path).replace(/\.s?wbn$/i, "").replace(/[^\w.-]+/g, "_").slice(0, 40) || "app";
  return join(dir, `${name}-${tag}.pem`);
}

function devKey(path) {
  const file = devKeyFile(path);
  if (existsSync(file)) return readKey(file);
  console.error(`New signing key for ${basename(path)}: ${file}`);
  return writeKey(file);
}

// --- Packing folders into .wbn

/** Packs with the repo's own packer if present, else asks appOS to. */
async function pack(root, opts) {
  const files = walk(root).map((f) => ({
    path: "/" + relative(root, f).split(sep).join("/"),
    body: readFileSync(f),
  }));
  console.error(`Packing ${files.length} files from ${relative(process.cwd(), root) || "."}`);
  const local = resolve(here, "../src/lib/pack.ts");
  if (existsSync(local) && existsSync(resolve(here, "../node_modules/wbn"))) {
    try {
      const { packFiles } = await import(pathToFileURL(local).href);
      return Buffer.from(packFiles(files));
    } catch (error) {
      if (!(error instanceof Error) || !/Unknown file extension|ERR_UNKNOWN_FILE_EXTENSION/.test(String(error))) throw error;
    }
  }
  const url = appUrl(opts);
  const res = await fetch(`${url}/__appos/pack`, {
    method: "POST",
    headers: { authorization: `Bearer ${findToken(opts.token)}`, "content-type": "application/json" },
    body: JSON.stringify({ files: files.map((f) => ({ path: f.path, data: f.body.toString("base64") })) }),
  }).catch((e) => die(`Could not reach appOS at ${url} to pack: ${e.cause?.message ?? e.message}`));
  if (!res.ok) die(`appOS could not pack the app: ${res.status} ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

function appUrl(opts) {
  return (opts.url ?? process.env.APPOS_URL ?? "http://localhost:10031").replace(/\/+$/, "");
}

/** Reads a target into a .wbn (building and packing folders) or a .swbn. */
async function load(target, opts) {
  const base = process.env.INIT_CWD ?? process.cwd();
  const path = resolve(base, target);
  if (!existsSync(path)) die(`Not found: ${path}`);
  if (statSync(path).isFile()) {
    if (!/\.s?wbn$/i.test(path)) usage();
    return { path, bytes: readFileSync(path), slot: basename(path).replace(/\.s?wbn$/i, "") };
  }
  if (opts.build) build(path);
  const root = appRoot(path);
  return { path, bytes: await pack(root, opts), slot: slotFor(path, root) };
}

async function sign(target, opts) {
  if (!opts.key) die("appos sign needs --key <keyfile> (make one with appos keygen).");
  const { path, bytes } = await load(target, opts);
  if (isSigned(bytes)) die(`${target} is already signed.`);
  const key = readKey(resolve(opts.key));
  const id = resolveId(opts.id, key);
  const out = resolve(opts.out ?? `${path.replace(/\.wbn$/i, "").replace(/\/+$/, "")}.swbn`);
  writeFileSync(out, signBundle(bytes, key, id));
  console.log(`Signed ${id} → ${relative(process.cwd(), out) || out}`);
}

function keygen(target, opts) {
  const file = resolve(target ?? "appos-signing.key");
  if (existsSync(file)) die(`${file} exists; not overwriting it.`);
  const key = writeKey(file);
  const pub = keyString(rawPublicKey(key));
  const id = opts.id;
  if (id && (!validId(id) || /^(k|dev)-/.test(id))) die(`"${id}" is not a domain app id like todo.example.com.`);
  const [app, ...rest] = (id ?? "myapp.example.com").split(".");
  const domain = rest.join(".");
  console.log(`Private key: ${file} (mode 600). Keep it secret.`);
  console.log(`Public key:  ${pub}`);
  console.log(`Key app id:  ${keyAppId(rawPublicKey(key))}`);
  console.log(`\nTo publish ${app}.${domain}, do either of these:\n`);
  console.log(`1. Serve https://${domain}/.well-known/appos.json (HTTPS, no redirects to other hosts):\n`);
  console.log(JSON.stringify({ apps: { [app]: { keys: [pub] } } }, null, 2));
  console.log(`\n2. Add a TXT record (the zone must be DNSSEC-signed):\n`);
  console.log(`   _appos.${domain}.  TXT  "v=appos1; app=${app}; k=${pub}"`);
  console.log(`\nThen sign with: appos sign <dir> --key ${relative(process.cwd(), file) || file} --id ${app}.${domain}`);
}

async function push(target, opts) {
  const url = appUrl(opts);
  const token = findToken(opts.token);
  let { path, bytes, slot } = await load(target, opts);
  slot = opts.name ?? slot;
  if (!isSigned(bytes)) {
    const key = opts.key ? readKey(resolve(opts.key)) : devKey(path);
    const id = resolveId(opts.id, key);
    bytes = signBundle(bytes, key, id);
    console.error(`Signed as ${id}`);
  }
  const res = await fetch(`${url}/__appos/push?slot=${encodeURIComponent(slot)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/webbundle" },
    body: bytes,
  }).catch((e) => die(`Could not reach appOS at ${url}: ${e.cause?.message ?? e.message}`));
  const text = await res.text();
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    out = { message: text };
  }
  if (res.status === 200) {
    console.log(`${out.status === "updated" ? "Updated" : "Installed"} ${out.name} → ${url}/apps/${out.appId}`);
  } else if (res.status === 202) {
    console.log(out.message);
  } else {
    die(`appOS: ${res.status} ${out.message ?? out.error ?? text}`);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const opts = parseArgs(rest);
if (cmd === "push" && opts._.length === 1) await push(opts._[0], opts);
else if (cmd === "sign" && opts._.length === 1) await sign(opts._[0], opts);
else if (cmd === "keygen" && opts._.length <= 1) keygen(opts._[0], opts);
else usage();
