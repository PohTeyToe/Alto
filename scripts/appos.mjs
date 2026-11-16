#!/usr/bin/env node
// appos: sign apps and send them to a running appOS. Zero dependencies
// (Node 20+), so it also runs on machines without this repo:
//   curl -fsSL "$APPOS_URL/__appos/cli.mjs" -o appos.mjs && node appos.mjs push .
//
//   appos push <dir|file.wbn|file.swbn> [--name <slot>] [--key <keyfile>] [--did <did>]
//              [--url <appos>] [--token <t>] [--no-build]
//   appos sign <dir|file.wbn> --key <keyfile> [--did <did>] [--out <file.swbn>] [--no-build]
//   appos publish <dir> --key <keyfile> [--did <did>] --out <dir> [--force] [--no-build]
//   appos keygen [<keyfile>] [--did did:web:<host>[:path]]
//   appos origin <did> [--sandbox <origin template>]
//
// A folder is built first if it has a package.json "build" script (or a
// vite.config.* when run from the appOS repo), then dist/ (or build/, out/,
// or the folder itself) is packed into a .wbn and signed into a .swbn.
// An app's identity is a DID: the key's own did:key by default, or a
// did:web / did:plc whose DID document lists the key. `push` signs with a
// key kept per folder in ~/.config/appos/keys/, so the app keeps its
// did:key, origin and data across pushes.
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
      "  appos push <dir|file.wbn|file.swbn> [--name <slot>] [--key <keyfile>] [--did <did>]\n" +
      "             [--url <appos-url>] [--token <token>] [--no-build]\n" +
      "  appos sign <dir|file.wbn> --key <keyfile> [--did <did>] [--out <file.swbn>] [--no-build]\n" +
      "  appos publish <dir> --key <keyfile> [--did <did>] --out <dir> [--force] [--no-build]\n" +
      "  appos keygen [<keyfile>] [--did did:web:<host>[:path]]\n" +
      "  appos origin <did>\n" +
      "  token: --token, $APPOS_TOKEN, or .appos-token in the appOS repo\n" +
      "  url:   --url, $APPOS_URL, default http://localhost:10031\n" +
      "  did:   the key's did:key by default; did:web:… or did:plc:… for published apps",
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
    else if (a === "--force") out.force = true;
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

/** The web app manifest of a built folder, parsed, if it has one. */
function manifestJson(root) {
  const html = existsSync(join(root, "index.html")) ? readFileSync(join(root, "index.html"), "utf8") : "";
  const files = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1] ?? "";
    const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (href && rel.toLowerCase().split(/\s+/).includes("manifest") && !/^[a-z]+:/i.test(href)) {
      files.push(join(root, href.replace(/^\/+/, "").split(/[?#]/)[0]));
    }
  }
  files.push(join(root, "manifest.webmanifest"), join(root, "manifest.json"));
  for (const f of files) {
    if (!existsSync(f)) continue;
    try {
      const json = JSON.parse(readFileSync(f, "utf8"));
      if (json && typeof json === "object") return { file: f, json };
    } catch {}
  }
  return undefined;
}

/** manifest.appos.did in a built folder, if set. */
function manifestDid(root) {
  const m = manifestJson(root);
  const did = m?.json.appos?.did;
  if (did === undefined) return undefined;
  if (typeof did !== "string") die(`${m.file}: appos.did must be a string.`);
  return did;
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
const VERSION = Buffer.from([0x32, 0x62, 0x00, 0x00]); // "2b\0\0", as wbn-sign and Chrome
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

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58btc(bytes) {
  let n = bytes.reduce((acc, b) => (acc << 8n) | BigInt(b), 0n);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

/** Ed25519 Multikey: "z" + base58btc(0xed 0x01 + key). */
function multikey(raw) {
  return `z${base58btc(Buffer.concat([Buffer.from([0xed, 0x01]), raw]))}`;
}

function didKey(raw) {
  return `did:key:${multikey(raw)}`;
}

/** Same rules as parseDid in src/lib/swbn/identity.ts. */
function supportedDid(did) {
  if (did.startsWith("did:key:")) return /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]+$/.test(did);
  if (/^did:plc:[a-z2-7]{24}$/.test(did)) return true;
  if (!did.startsWith("did:web:")) return false;
  const [hostname, ...path] = did.slice(8).split(":");
  const labels = hostname.split(".");
  return (
    hostname.length <= 253 &&
    !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|home\.arpa|onion|invalid|test|alt)$/.test(hostname) &&
    labels.length >= 2 &&
    labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) &&
    !/^[0-9]+$/.test(labels.at(-1)) &&
    path.every((s) => /^(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+$/.test(s) && s !== "." && s !== "..") &&
    [...path.join("").matchAll(/%([0-9A-F]{2})/g)].every((m) => !/[A-Za-z0-9._~-]/.test(String.fromCharCode(parseInt(m[1], 16))))
  );
}

/** The origin label: base32 of SHA-256 of the DID, all 52 characters. */
function originLabel(did) {
  return base32(crypto.createHash("sha256").update(did, "utf8").digest());
}

function didWebUrl(did) {
  const [host, ...path] = did.slice(8).split(":");
  return `https://${host}/${path.length ? `${path.join("/")}/did.json` : ".well-known/did.json"}`;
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

/**
 * Signs a .wbn into a .swbn as `id`. Uses wbn-sign's SignedWebBundle when
 * it is installed (in the appOS repo); the built-in signer below writes the
 * same bytes (tests/unit/cli.test.ts checks), for machines without it.
 */
async function signBundle(wbn, privateKey, id) {
  if (!isWebBundle(wbn)) die("Not a Web Bundle (.wbn).");
  const wbnSign = await import(pathToFileURL(resolve(here, "../node_modules/wbn-sign/lib/wbn-sign.js")).href).catch(() => undefined);
  if (wbnSign && !process.env.APPOS_BUILTIN_SIGNER) {
    const signed = await wbnSign.SignedWebBundle.fromWebBundle(
      wbn,
      [new wbnSign.NodeCryptoSigningStrategy(privateKey)],
      { webBundleId: id },
    );
    return Buffer.from(signed.getSignedWebBundleBytes());
  }
  return signBuiltin(wbn, privateKey, id);
}

function signBuiltin(wbn, privateKey, id) {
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

/** --did, else the manifest's appos.did, else the key's own did:key. */
function resolveDid(flag, privateKey, declared) {
  const own = didKey(rawPublicKey(privateKey));
  if (flag && declared && flag !== declared) {
    die(`The manifest's appos.did is ${declared} but --did is ${flag}; appOS refuses bundles where they differ.`);
  }
  const did = flag ?? declared ?? own;
  if (!supportedDid(did)) die(`"${did}" is not a supported DID. Use did:web:<host>[:path], did:plc:…, or leave --did off for ${own}.`);
  if (did.startsWith("did:key:") && did !== own) die(`${did} is a different key; this key signs as ${own}.`);
  return did;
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
  return {
    path,
    bytes: await pack(root, opts),
    slot: slotFor(path, root),
    declared: manifestDid(root),
    manifest: manifestJson(root),
  };
}

async function sign(target, opts) {
  if (!opts.key) die("appos sign needs --key <keyfile> (make one with appos keygen).");
  const { path, bytes, declared } = await load(target, opts);
  if (isSigned(bytes)) die(`${target} is already signed.`);
  const key = readKey(resolve(opts.key));
  const did = resolveDid(opts.did ?? opts.id, key, declared);
  const out = resolve(opts.out ?? `${path.replace(/\.wbn$/i, "").replace(/\/+$/, "")}.swbn`);
  writeFileSync(out, await signBundle(bytes, key, did));
  console.log(`Signed as ${did} → ${relative(process.cwd(), out) || out}`);
  if (!did.startsWith("did:key:")) {
    console.log(`The DID document must list ${multikey(rawPublicKey(key))} (Ed25519 Multikey).`);
  }
}

// --- Publishing updates (see src/lib/swbn/updates.ts for the format)

/** Same rule as parseVersion in src/lib/swbn/manifest.ts. */
const VERSION_RE = /^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){0,3}$/;

function compareVersions(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * Signs a folder as `<name>-<version>.swbn` in --out and adds it to
 * updates.json there (made if missing), the update manifest an app names
 * in its manifest's appos.update. Upload the folder's contents to where
 * that URL points.
 */
async function publish(target, opts) {
  if (!opts.key) die("appos publish needs --key <keyfile> (make one with appos keygen).");
  if (!opts.out) die("appos publish needs --out <dir> (where the .swbn files and updates.json live).");
  const base = process.env.INIT_CWD ?? process.cwd();
  if (!existsSync(resolve(base, target)) || !statSync(resolve(base, target)).isDirectory()) {
    die("appos publish takes an app folder.");
  }
  const { bytes, declared, manifest, slot } = await load(target, opts);
  if (!manifest) die("The app has no web app manifest; publish needs its \"version\".");
  const version = manifest.json.version;
  if (typeof version !== "string" || !VERSION_RE.test(version)) {
    die(`${manifest.file}: "version" must be like 1.2.3 (one to four numbers), got ${JSON.stringify(version)}.`);
  }
  const update = manifest.json.appos?.update;
  if (update === undefined) {
    console.error(`Warning: ${manifest.file} has no appos.update, so installed copies won't look for updates.`);
  } else if (typeof update !== "string" || !/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(update)) {
    // http only for local feeds (VITE_APPOS_DEV_UPDATE_ORIGINS in a dev dashboard).
    die(`${manifest.file}: appos.update must be an https URL.`);
  }
  const key = readKey(resolve(base, opts.key));
  const did = resolveDid(opts.did ?? opts.id, key, declared);
  const name = String(slot).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "app";
  const outDir = resolve(base, opts.out);
  mkdirSync(outDir, { recursive: true });
  const file = `${name}-${version}.swbn`;
  const out = join(outDir, file);
  if (existsSync(out) && !opts.force) die(`${out} exists. Bump "version" (installed copies only take higher versions), or pass --force.`);
  writeFileSync(out, await signBundle(bytes, key, did));

  const listFile = join(outDir, "updates.json");
  let list = { versions: [] };
  if (existsSync(listFile)) {
    try {
      list = JSON.parse(readFileSync(listFile, "utf8"));
    } catch {
      die(`${listFile} is not valid JSON; fix or remove it.`);
    }
    if (!list || typeof list !== "object" || !Array.isArray(list.versions)) die(`${listFile} is not { "versions": [...] }.`);
  }
  list.versions = [
    // hash: SHA-512 of the inner .wbn, so the appOS cloud can use a copy it holds.
    { version, src: file, hash: crypto.createHash("sha512").update(bytes).digest("hex") },
    ...list.versions.filter((v) => v?.version !== version),
  ].sort((a, b) => (VERSION_RE.test(a.version) && VERSION_RE.test(b.version) ? compareVersions(b.version, a.version) : 0));
  writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);
  console.log(`Signed ${name} ${version} as ${did} → ${relative(process.cwd(), out) || out}`);
  console.log(`updates.json lists ${list.versions.length} version${list.versions.length === 1 ? "" : "s"}: ${list.versions.map((v) => v.version).join(", ")}`);
  if (typeof update === "string") {
    console.log(`Upload ${relative(process.cwd(), outDir) || outDir}/ so that ${update} is its updates.json.`);
  }
}

function keygen(target, opts) {
  const file = resolve(target ?? "appos-signing.key");
  if (existsSync(file)) die(`${file} exists; not overwriting it.`);
  const did = opts.did ?? "did:web:example.com";
  if (!did.startsWith("did:web:") || !supportedDid(did)) die(`"${did}" is not a did:web like did:web:example.com:apps:todo.`);
  const key = writeKey(file);
  const raw = rawPublicKey(key);
  console.log(`Private key: ${file} (mode 600). Keep it secret.`);
  console.log(`did:key:     ${didKey(raw)}`);
  console.log(`Multikey:    ${multikey(raw)}`);
  console.log(`\nSigned as its did:key (the default), the app needs nothing published.`);
  console.log(`To publish it as ${did}, serve this at ${didWebUrl(did)}`);
  console.log(`(HTTPS, no redirects to other hosts):\n`);
  const vm = `${did}#appos`;
  console.log(
    JSON.stringify(
      {
        "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
        id: did,
        verificationMethod: [{ id: vm, type: "Multikey", controller: did, publicKeyMultibase: multikey(raw) }],
        assertionMethod: [vm],
      },
      null,
      2,
    ),
  );
  console.log(`\nThen: appos sign <dir> --key ${relative(process.cwd(), file) || file} --did ${did}`);
}

function origin(did, opts) {
  if (!supportedDid(did)) die(`"${did}" is not a supported DID (did:key, did:web or did:plc).`);
  const template = opts.sandbox ?? process.env.VITE_APPOS_SANDBOX_ORIGIN ?? "https://{key}.apps.auiusercontent.com";
  console.log(template.replace("{key}", originLabel(did)));
}

async function push(target, opts) {
  const url = appUrl(opts);
  const token = findToken(opts.token);
  let { path, bytes, slot, declared } = await load(target, opts);
  slot = opts.name ?? slot;
  if (!isSigned(bytes)) {
    const key = opts.key ? readKey(resolve(opts.key)) : devKey(path);
    const did = resolveDid(opts.did ?? opts.id, key, declared);
    bytes = await signBundle(bytes, key, did);
    console.error(`Signed as ${did}`);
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
else if (cmd === "publish" && opts._.length === 1) await publish(opts._[0], opts);
else if (cmd === "keygen" && opts._.length <= 1) keygen(opts._[0], opts);
else if (cmd === "origin" && opts._.length === 1) origin(opts._[0], opts);
else usage();
