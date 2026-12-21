#!/usr/bin/env node
// The catalog apps still on an Ed25519 did:key (Riff, Indexical, PR Summaries: the catalog's did:key entries) move to
// did:web:alto-os.com:apps:<app> (AUI-1139, workers/dashboard/app-moves.ts). Their new key and the old one's signature
// stay in Mint: no key file is read or made here, but by cancel.
//
//   node scripts/didkey-moves.mjs keys      Mint makes each new DID's P-384 key (mint key create), and its document,
//                                           workers/dashboard/public/apps/<app>/did.json, lists it, its feed
//                                           (alto-os.com/apps/<app>/feed.json) and the old DID in alsoKnownAs. Live once
//                                           landed; its first build is `pnpm app publish <app> --did <new DID>`.
//   node scripts/didkey-moves.mjs sign      Mint signs each move op with the old key it holds (key-sign-move), into
//                                           workers/dashboard/didkey-moves.json, checked against the did:key: what
//                                           post sends. Simon's to approve.
//   node scripts/didkey-moves.mjs dry-run   per app, read live: the new document, the new DID's newest build, the op,
//                                           and whether the host would take the op. Writes nothing.
//   node scripts/didkey-moves.mjs post      posts each op to the host (POST /api/cloud/did-moves): its 72 hours start.
//                                           A `to: null` op signed by the old key cancels it until then. Simon's to approve.
//   node scripts/didkey-moves.mjs cancel <app> --key <old key's pem> [--post]
//                                           signs that `to: null` op here (Mint signs only a move to a DID) and prints
//                                           it; --post sends it. For good: the host takes no move of that did:key after.
//
// ALTO_HOST (https://alto-os.com) and MINT_HOST (Mint's own default) point it at another Alto: a local one, for a test.
import { execFileSync } from "node:child_process";
import { createPrivateKey, sign as cryptoSign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { NEW_HOST, newDid, newFeedPath } from "../workers/dashboard/app-moves.ts";
import { keysFromDidDocument, movedFromDidDocument, parseDid, signMoveOp, verifyMoveOp } from "../workers/dashboard/src/lib/swbn/identity.ts";
import { MINT_HOST, mintHeaders } from "../apps/mint/cli/sign-client.ts";

const repo = resolve(import.meta.dirname, "..");
const opsFile = join(repo, "workers/dashboard/didkey-moves.json");
const ALTO = (process.env.ALTO_HOST || `https://${NEW_HOST}`).replace(/\/$/, "");
const catalog = JSON.parse(readFileSync(join(repo, "workers/dashboard/public/apps/catalog.json"), "utf8"));

/** The catalog's did:key apps, by folder (their feed's), with the old DID and the new. */
const apps = catalog.apps
  .filter((a) => parseDid(a.id)?.method === "key" && !/^[a-z]+:/i.test(a.feed))
  .map((a) => ({ app: a.feed.split("/")[0], from: a.id, to: newDid(a.feed.split("/")[0]) }));
const docFile = (app) => join(repo, "workers/dashboard/public/apps", app, "did.json");

const [command] = process.argv.slice(2);

if (command === "keys") {
  for (const { app, from, to } of apps) {
    if (existsSync(docFile(app))) {
      console.log(`${app}: ${docFile(app)} is there already.`);
      continue;
    }
    mkdirSync(dirname(docFile(app)), { recursive: true });
    // Mint says why it refused (not signed in: mint login) on stderr. A DID with no document yet needs no proof.
    const out = execFileSync(process.execPath, [join(repo, "apps/mint/cli/mint.ts"), "key", "create", to, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    const key = JSON.parse(out).key;
    if (typeof key !== "string" || parseDid(`did:key:${key}`)?.key.type !== "p384") throw new Error(`${app}: Mint didn't answer a P-384 key for ${to}.`);
    const vm = `${to}#mint`;
    const doc = {
      "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
      id: to,
      alsoKnownAs: [from],
      verificationMethod: [{ id: vm, type: "Multikey", controller: to, publicKeyMultibase: key }],
      assertionMethod: [vm],
      service: [{ id: `${to}#updates`, type: "AltoUpdates", serviceEndpoint: `https://${NEW_HOST}${newFeedPath(app)}` }],
    };
    writeFileSync(docFile(app), `${JSON.stringify(doc, null, 2)}\n`);
    console.log(`${app}: Mint holds ${to}'s key ${key}; wrote ${docFile(app)}.`);
  }
} else if (command === "sign") {
  // An op there already stays: one signed again is newer (its `at`) and would replace it at the host, which isn't this
  // tool's call.
  const ops = JSON.parse(readFileSync(opsFile, "utf8"));
  for (const { app, from, to } of apps) {
    if (ops[app]) continue;
    const op = await mintOp(from, to).catch((e) => console.error(`${app}: Mint: ${e.message}`));
    const checked = op && (await verifyMoveOp(op));
    if (!checked || checked.did !== from || checked.to !== to) {
      if (op) console.error(`${app}: Mint's op isn't ${from}'s move to ${to}, signed by it. Left out.`);
      continue;
    }
    ops[app] = checked;
  }
  writeFileSync(opsFile, `${JSON.stringify(ops, null, 2)}\n`);
  console.log(`${Object.keys(ops).length} of ${apps.length} apps have a signed op in ${opsFile}.`);
} else if (command === "dry-run") {
  const ops = JSON.parse(readFileSync(opsFile, "utf8"));
  let ready = 0;
  for (const a of apps) {
    const { ok, text } = await readiness(a, ops[a.app]);
    if (ok) ready++;
    console.log(text);
  }
  console.log(`${ready} of ${apps.length} ready (against ${ALTO}).`);
} else if (command === "post") {
  const ops = JSON.parse(readFileSync(opsFile, "utf8"));
  for (const { app } of apps) {
    if (!ops[app]) {
      console.log(`${app}: no op (sign first).`);
      continue;
    }
    console.log(`${app}: ${await postOp(ops[app])}`);
  }
} else if (command === "cancel") {
  const [, name, , pem] = process.argv.slice(2);
  const app = apps.find((a) => a.app === name);
  if (!app || process.argv[4] !== "--key" || !pem) throw new Error(`cancel <${apps.map((a) => a.app).join("|")}> --key <old key's pem> [--post]`);
  const key = createPrivateKey(readFileSync(pem));
  const op = await verifyMoveOp(await signMoveOp(app.from, null, async (data) => cryptoSign(null, data, key)));
  if (!op) throw new Error(`${pem} isn't ${app.from}'s key.`);
  console.log(JSON.stringify(op));
  console.log(process.argv.includes("--post") ? `${name}: ${await postOp(op)}` : "Not posted: --post sends it, and ends this did:key's moves for good.");
} else {
  console.error("usage: node scripts/didkey-moves.mjs keys | sign | dry-run | post | cancel");
  process.exit(1);
}

/** Posts an op to the host; what it answered. */
async function postOp(op) {
  // The cloud takes writes only as from its own page (worker.ts); the op needs no session.
  const res = await fetch(`${ALTO}/api/cloud/did-moves`, { method: "POST", headers: { "content-type": "application/json", origin: ALTO }, body: JSON.stringify(op) });
  const body = await res.json().catch(() => ({}));
  return `${res.status} ${JSON.stringify(body.move ?? body)}`;
}

/** The op Mint signs with the old key it holds (key-sign-move): `to`'s live document must name `from` back. */
async function mintOp(from, to) {
  const url = `${MINT_HOST}/api/cloud/cli/mint/call`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(await mintHeaders(MINT_HOST, "POST", url)) },
    body: JSON.stringify({ op: "key-sign-move", input: { did: from, to } }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message ?? `answered ${res.status}`);
  if (!body.op) throw new Error("answered no op (a Mint from before ops)");
  return body.op;
}

/** Whether `app`'s move would be taken once its op is posted, read live, with what was found. */
async function readiness({ app, from, to }, op) {
  const lines = [];
  const res = await fetch(`${ALTO}/apps/${app}/did.json`).catch(() => undefined);
  const doc = res?.ok ? await res.json().catch(() => undefined) : undefined;
  const keys = doc ? keysFromDidDocument(doc, to) : [];
  const named = !!doc && movedFromDidDocument(doc, to).includes(from);
  const p384 = keys.length > 0 && keys.every((k) => k.startsWith("p384:"));
  lines.push(`new document (${ALTO}/apps/${app}/did.json): ${doc ? `${p384 ? "P-384 keys only" : `KEYS: ${keys.join(", ") || "none"}`}, ${named ? "alsoKnownAs the old DID" : "DOESN'T NAME the old DID"}` : `none there (${!res ? "unreachable" : res.ok ? "not a DID document" : res.status})`}`);
  // The newest build's number is public; its hash, which opens it, is members' (a store-only app): Mint signed it.
  const latest = await fetch(`${ALTO}/api/cloud/bundles/${encodeURIComponent(to)}/latest`).catch(() => undefined);
  const build = latest?.ok ? (await latest.json()).build : undefined;
  lines.push(`new DID's newest build: ${build ?? `none (${latest ? latest.status : "unreachable"})`}`);
  const checked = op ? await verifyMoveOp(op) : undefined;
  const opOk = !!checked && checked.did === from && checked.to === to;
  lines.push(`op: ${!op ? "none yet (sign)" : opOk ? "signed by the old did:key, for this move" : "DOESN'T VERIFY for this move"}`);
  const ok = !!doc && named && p384 && build !== undefined && opOk;
  lines.push(`=> ${ok ? "ready: posting it starts the 72 hours" : "NOT ready"}`);
  return { ok, text: `${app}  ${from} -> ${to}\n  ${lines.join("\n  ")}\n` };
}
