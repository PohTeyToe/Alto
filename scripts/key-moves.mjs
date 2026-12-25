#!/usr/bin/env node
// By hand, with the Cloudflare login wrangler has (workers/cloud/key-moves-entry.ts):
//   node scripts/key-moves.mjs lift <did:key:…>   an app whose move to a new key was stopped may move again, 72 hours anew.
//                                                Only at its maker's request: whoever copied its key could ask too.
// --local reaches a `wrangler dev` of the cloud Worker instead.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";

const local = process.argv.includes("--local");
const [what, did] = process.argv.slice(2).filter((a) => a !== "--local");
if (what !== "lift" || !did?.startsWith("did:key:")) {
  console.error("usage: key-moves.mjs lift <did:key:…>");
  process.exit(2);
}
const dir = mkdtempSync(join(tmpdir(), "alto-key-moves-"));
const configPath = join(dir, "wrangler.json");
const service = { binding: "MOVES", service: "appos-cloud", entrypoint: "KeyMovesEntry", ...(local ? {} : { remote: true }) };
writeFileSync(configPath, JSON.stringify({ name: "alto-key-moves", compatibility_date: "2026-12-01", account_id: "5c52327048f352f85fb041947c406ab4", services: [service] }));
let proxy;
try {
  proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: !local });
  console.log((await proxy.env.MOVES.lift(did)) ? "Lifted: its next move waits 72 hours." : "Nothing to lift: no move of this app is stopped.");
} finally {
  await proxy?.dispose();
  rmSync(dir, { recursive: true, force: true });
}
