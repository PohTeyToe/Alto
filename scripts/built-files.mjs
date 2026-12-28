// Keeps the site's built files (dist/assets, dist/explore/assets: named by their contents' hash, never a page) in the R2
// bucket BUCKET too, before the version that names them goes live. A Worker version serves only the files it was
// uploaded with, and for some seconds after a promote some of Cloudflare's machines still run the version before: that
// one answers for a file it doesn't have from this bucket (workers/dashboard/worker.ts keptFile), as every version does
// for a tab older than the files it carries. scripts/deploy-dashboard.mjs runs it with the version's upload; when it
// fails the deploy stops, nothing live.
//
// What goes when: index.json in the bucket (no file's name, so the Worker never serves it) has, for each file, when it
// was last known to be in the newest build: as that build came, and as the next one took its place. A file stays
// KEEP_MS after that, longer than any tab runs one version (src/lib/pwa.ts updates it hourly, or as it's hidden).
//
// ALTO_BUILT_FILES_R2_TOKEN: a Cloudflare account token with Object Read & Write on the bucket alone. R2's S3 API takes
// its id and its value's SHA-256 as the key pair (developers.cloudflare.com/r2/api/tokens).
import { createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { HASHED_FILE } from "../workers/dashboard/built-files.ts";

const BUCKET = "alto-built-files";
const INDEX = "index.json";
const KEEP_MS = 30 * 24 * 60 * 60_000;
const TYPES = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".wasm": "application/wasm", ".json": "application/json" };

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

/** The bucket, by R2's S3 API: `(method, key, body?, type?)` to the answer, tried three times; a GET's 404 is an answer. */
export function bucketOf({ endpoint, id, secret, bucket = BUCKET }) {
  return async (method, key, body, type) => {
    const url = new URL(`${endpoint}/${bucket}/${key}`);
    for (let tries = 1; ; tries++) {
      // AWS Signature Version 4, over the headers sent.
      const at = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
      const scope = `${at.slice(0, 8)}/auto/s3/aws4_request`;
      const hash = sha256(body ?? "");
      const headers = { ...(type && { "content-type": type }), host: url.host, "x-amz-content-sha256": hash, "x-amz-date": at };
      const names = Object.keys(headers).sort();
      const request = [method, url.pathname, "", ...names.map((n) => `${n}:${headers[n]}`), "", names.join(";"), hash].join("\n");
      const signingKey = ["auto", "s3", "aws4_request"].reduce(hmac, hmac(`AWS4${secret}`, at.slice(0, 8)));
      const signature = createHmac("sha256", signingKey).update(["AWS4-HMAC-SHA256", at, scope, sha256(request)].join("\n")).digest("hex");
      const { host: _, ...sent } = headers;
      const res = await fetch(url, { method, body, headers: { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` }, signal: AbortSignal.timeout(20_000) }).catch((e) => ({ ok: false, status: e.message }));
      if (res.ok || (method === "GET" && res.status === 404)) return res;
      if (tries === 3 || (res.status >= 400 && res.status < 500 && res.status !== 429)) throw new Error(`built-files: ${method} ${key} in ${bucket}: ${res.status}`);
      await new Promise((r) => setTimeout(r, 300 * tries));
    }
  };
}

/** The bucket for the deploy's token. */
export async function builtFilesBucket(token, account) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/tokens/verify`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  const id = (await res.json().catch(() => ({}))).result?.id;
  if (!id) throw new Error(`built-files: Cloudflare doesn't know ALTO_BUILT_FILES_R2_TOKEN (${res.status}).`);
  return bucketOf({ endpoint: `https://${account}.r2.cloudflarestorage.com`, id, secret: sha256(token) });
}

/** Up to `n` of `items` at a time; the first failure is thrown once those running have ended. */
async function each(items, n, work) {
  const queue = [...items];
  const results = await Promise.allSettled(Array.from({ length: n }, async () => { for (let item; (item = queue.shift()) !== undefined; ) await work(item); }));
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}

/**
 * The hashed files of the build in `dist`, by the path they're served at (their key in the bucket). Not their compressed
 * copies (scripts/brotli.ts): a version answers with its own, and another's file comes from here as it is.
 */
export function builtFiles(dist) {
  return ["assets", "explore/assets"].flatMap((dir) => readdirSync(join(dist, dir)).filter((name) => !name.endsWith(".br")).map((name) => `${dir}/${name}`)).map((key) => {
    if (!HASHED_FILE.test(`/${key}`) || !TYPES[extname(key)]) throw new Error(`built-files: ${key} isn't a hashed file of a known type (scripts/built-files.mjs TYPES, workers/dashboard/built-files.ts).`);
    return key;
  });
}

/** Puts `files` (keys, read from `dist`) in the bucket, then drops the ones no build has had for KEEP_MS. */
export async function keepBuiltFiles(bucket, dist, files, now = Date.now()) {
  const found = await bucket("GET", INDEX);
  const index = found.status === 404 ? { current: [], seen: {} } : await found.json();
  const fresh = files.filter((key) => !index.seen[key]);
  await each(fresh, 16, (key) => bucket("PUT", key, readFileSync(join(dist, key)), TYPES[extname(key)]));
  // The build before was the newest until now.
  for (const key of [...index.current, ...files]) index.seen[key] = now;
  const old = Object.keys(index.seen).filter((key) => now - index.seen[key] > KEEP_MS);
  for (const key of old) delete index.seen[key];
  // The index first: a file it doesn't name is put again, where one it named but that is gone never would be.
  await bucket("PUT", INDEX, JSON.stringify({ current: files, seen: index.seen }), "application/json");
  await each(old, 16, (key) => bucket("DELETE", key));
  console.log(`built-files: ${fresh.length} new of ${files.length} file(s) put in ${BUCKET}, ${old.length} old one(s) dropped, ${Object.keys(index.seen).length} there.`);
}
