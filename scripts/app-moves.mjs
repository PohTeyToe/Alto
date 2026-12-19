#!/usr/bin/env node
// The first-party apps' move to alto-os.com (AUI-1063, workers/dashboard/app-moves.ts): every app whose DID is
// did:web:appos.assistant-ui.workers.dev:apps:<app> (a did.json in workers/dashboard/public/apps/<app>/) moves to
// did:web:alto-os.com:apps:<app>, which the same Worker serves on alto-os.com with the same keys and AltoMovedFrom.
//
//   node scripts/app-moves.mjs prove     signs each move's proof with the app's key on this machine
//                                        (~/.config/alto/keys/appos-<app>.pem, the nomOS secret APPOS_<APP>_KEY), else
//                                        the one Mint holds (once the new document is live), into
//                                        workers/dashboard/app-moves.json, checked against the old document's keys
//   node scripts/app-moves.mjs dry-run   what `flip` changes, read live: per app, the entry its old document gains,
//                                        and whether the move would hold (proof, new document, a build on its feed)
//   node scripts/app-moves.mjs flip      refuses unless every app with a proof is ready (dry-run); then sets ALTO_APPS_MOVED to "1" in workers/dashboard/wrangler.jsonc: once landed
//                                        and deployed, every old document says AltoMovedTo, and the host's 72 hours
//                                        start for each app. Simon's to approve; nothing here lands it.
import { createPrivateKey, sign } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { configDir } from "../packages/cli/src/config.ts";
import { movedToEntry, newDid, newDocument, newFeedPath, NEW_HOST, oldApp, oldDid, oldDocument, OLD_HOST } from "../workers/dashboard/app-moves.ts";
import { checkMove, keysFromDidDocument, movedFromDidDocument, movedToFromDidDocument, moveStatement, verifyMoveProof } from "../workers/dashboard/src/lib/swbn/identity.ts";
import { fetchDidDocument } from "../workers/dashboard/src/lib/swbn/did-fetch.ts";
import { verifyBundle } from "../workers/dashboard/src/lib/swbn/verify.ts";
import { MINT_HOST, mintHeaders } from "../apps/mint/cli/sign-client.ts";

const repo = resolve(import.meta.dirname, "..");
const dir = join(repo, "workers/dashboard/public/apps");
const proofsFile = join(repo, "workers/dashboard/app-moves.json");
const wrangler = join(repo, "workers/dashboard/wrangler.jsonc");

/** Every first-party app with a DID document here, by folder, with its document. */
const apps = readdirSync(dir)
  .filter((a) => existsSync(join(dir, a, "did.json")))
  .map((app) => ({ app, doc: JSON.parse(readFileSync(join(dir, app, "did.json"), "utf8")) }))
  // Only apps this repo publishes (apps/<app>): a DID document alone has no build to move to.
  .filter(({ app, doc }) => oldApp(doc.id) === app && existsSync(join(repo, "apps", app, "manifest.json")));

/** DID documents as Alto reads them: straight from their hosts, no redirects. */
const fetcher = (u) => fetchDidDocument(new URL(u, "https://cli.invalid"));

const [command] = process.argv.slice(2);

if (command === "prove") {
  const proofs = {};
  const missing = [];
  for (const { app, doc } of apps) {
    const from = oldDid(app);
    const pem = keyPem(app);
    let proof;
    if (pem) {
      const k = createPrivateKey(pem);
      const data = moveStatement(from, newDid(app));
      proof = (k.asymmetricKeyType === "ec" ? sign("sha384", data, { key: k, dsaEncoding: "ieee-p1363" }) : sign(null, data, k)).toString("base64url");
    }
    else proof = await mintProof(from, newDid(app)).catch((e) => console.error(`${app}: no key here, and Mint: ${e.message}`));
    // The proof counts only if a key the old document lists signed it.
    if (!proof || !(await verifyMoveProof(from, newDid(app), proof, keysFromDidDocument(doc, from)))) {
      if (proof) console.error(`${app}: ${pem ? "this machine's key" : "Mint's key"} isn't one ${from}'s document lists. Left out.`);
      missing.push(app);
      continue;
    }
    proofs[app] = proof;
  }
  writeFileSync(proofsFile, `${JSON.stringify(proofs, null, 2)}\n`);
  console.log(`Signed ${Object.keys(proofs).length} of ${apps.length} moves into ${proofsFile}.`);
  if (missing.length) console.log(`No key here for: ${missing.join(", ")}.`);
} else if (command === "dry-run") {
  const live = /"ALTO_APPS_MOVED":\s*"1"/.test(readFileSync(wrangler, "utf8"));
  console.log(`ALTO_APPS_MOVED is ${live ? "set: landed, the old documents say AltoMovedTo" : "unset: flip sets it"}.\n`);
  let ready = 0;
  for (const a of apps) {
    const { ok, text } = await readiness(a);
    if (ok) ready++;
    console.log(text);
  }
  console.log(`${ready} of ${apps.length} ready. Not moved here: a DID document with no app here, did:key apps, other hosts' did:web, Mint's did:web:${OLD_HOST}:mint:… apps.`);
} else if (command === "flip") {
  const text = readFileSync(wrangler, "utf8");
  if (/"ALTO_APPS_MOVED":\s*"1"/.test(text)) {
    console.log("ALTO_APPS_MOVED is set already.");
    process.exit(0);
  }
  // Every app with a proof moves at once: each must be ready (dry-run), or its proof comes out of app-moves.json first.
  const flipping = apps.filter(({ app }) => movedToEntry(app));
  const notReady = [];
  for (const a of flipping) if (!(await readiness(a)).ok) notReady.push(a.app);
  if (notReady.length) {
    console.error(`app-moves: not ready: ${notReady.join(", ")} (dry-run says why). Make them ready, or take their proofs out of ${proofsFile}.`);
    process.exit(1);
  }
  const next = text.replace(/("ALTO_MOVED_TO": "https:\/\/alto-os\.com")/, '$1, "ALTO_APPS_MOVED": "1"');
  if (next === text) throw new Error(`app-moves: no "ALTO_MOVED_TO" var in ${wrangler} to set ALTO_APPS_MOVED beside.`);
  writeFileSync(wrangler, next);
  console.log(`Set ALTO_APPS_MOVED in ${wrangler}. Landing it deploys the AltoMovedTo entries (dry-run shows them).`);
} else {
  console.error("usage: node scripts/app-moves.mjs prove | dry-run | flip");
  process.exit(1);
}

/** The proof signed by the key Mint holds for `from` (mint key sign-move): `to`'s live document must name `from` back. */
async function mintProof(from, to) {
  const url = `${MINT_HOST}/api/cloud/cli/mint/call`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(await mintHeaders(MINT_HOST, "POST", url)) },
    body: JSON.stringify({ op: "key-sign-move", input: { did: from, to } }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message ?? `answered ${res.status}`);
  return body.proof;
}

/** The app's key on this machine, PEM: its key file, else its nomOS secret. Never printed. */
function keyPem(app) {
  const file = join(configDir(), `keys/appos-${app}.pem`);
  if (existsSync(file)) return readFileSync(file);
  const secret = process.env[`APPOS_${app.toUpperCase().replaceAll("-", "_")}_KEY`];
  return secret?.includes("PRIVATE KEY") ? secret : undefined;
}

async function readDoc(did) {
  const res = await fetcher(`/__alto/did?id=${encodeURIComponent(did)}`);
  return res.ok ? res.json() : undefined;
}

function sameSet(a, b) {
  return a.length === b.length && a.every((k) => b.includes(k));
}

/** The newest build the new DID's feed lists, checked as signed by the new DID; or why not. */
async function newestOnFeed(app, did) {
  const res = await fetch(`https://${NEW_HOST}${newFeedPath(app)}`).catch(() => undefined);
  if (!res?.ok) return `none (${res ? res.status : "unreachable"})`;
  const newest = (await res.json()).versions?.[0];
  if (!newest) return "none";
  const bytes = new Uint8Array(await (await fetch(newest.src)).arrayBuffer());
  try {
    const v = await verifyBundle(bytes, { fetcher });
    return v.identity?.id === did ? `build ${newest.build}, signed as ${did} by ${v.identity.signers.map((s) => s.slice(0, 16)).join(", ")}…` : `build ${newest.build} is signed as ${v.identity?.id}`;
  } catch (e) {
    return `build ${newest.build} DOESN'T verify: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Whether `app`'s move would hold once its old document says it moved, read live, with what was found, for the dry-run. */
async function readiness({ app, doc }) {
  const [from, to] = [oldDid(app), newDid(app)];
  const lines = [];
  const old = await readDoc(from);
  const next = await readDoc(to);
  const entry = movedToEntry(app);
  if (!old) lines.push(`old document: couldn't read it`);
  else if (movedToFromDidDocument(old, from)) lines.push(`old document: says AltoMovedTo ${movedToFromDidDocument(old, from).to} already`);
  else lines.push(`old document: no AltoMovedTo (as it should be until the flip)`);
  if (!entry) lines.push(`flip adds: nothing (no proof: run prove with its key)`);
  else lines.push(`flip adds to ${from}'s service: ${JSON.stringify(entry)}`);
  // The document as the old host will serve it, checked as the host checks a move.
  const after = old && entry ? oldDocument(old, true) : undefined;
  const proofOk = !!after && (await verifyMoveProof(from, to, entry.proof, keysFromDidDocument(old, from)));
  if (entry) lines.push(`proof: ${proofOk ? "verifies against the old document's keys" : "DOESN'T verify"}`);
  const sameKeys = !!next && !!old && sameSet(keysFromDidDocument(next, to), keysFromDidDocument(old, from));
  const backed = !!next && movedFromDidDocument(next, to).includes(from);
  const expected = JSON.stringify(newDocument(doc)) === JSON.stringify(next);
  lines.push(`new document (https://${NEW_HOST}/apps/${app}/did.json): ${next ? `${sameKeys ? "same keys" : "OTHER KEYS"}, ${backed ? "AltoMovedFrom the old DID" : "NO AltoMovedFrom"}${expected ? "" : ", not what this checkout makes"}` : "couldn't read it"}`);
  const build = await newestOnFeed(app, to);
  lines.push(`new feed (https://${NEW_HOST}${newFeedPath(app)}): ${build}`);
  // What the host would find once the old document says it moved: the documents pointing at each other.
  const check = after ? await checkMove(from, to, async (u) => (new URL(u, "https://x").searchParams.get("id") === from ? Response.json(after) : fetcher(u))) : undefined;
  const ok = !!check?.ok && proofOk && sameKeys && build.startsWith("build ");
  if (check && !check.ok) lines.push(`host check: ${check.why}`);
  lines.push(`=> ${ok ? "ready" : "NOT ready"}`);
  return { ok, text: `${app}  ${from} -> ${to}\n  ${lines.join("\n  ")}\n` };
}
