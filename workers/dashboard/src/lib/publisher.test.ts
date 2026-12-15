// node --test workers/dashboard/src/lib/publisher.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { authorLine, publisherLabel } from "./publisher.ts";

const did = "did:web:simonfarshid.com";
const identity = (verifiedAt: number) => ({ id: did, method: "web" as const, signers: ["k"], keys: ["k"], verifiedAt });

test("a ✓ only for a DID check that holds", () => {
  assert.equal(authorLine({ bundleId: did, trust: { identity: identity(Date.now() - 1000) } }), "By simonfarshid.com ✓");
  assert.equal(authorLine({ bundleId: did, sandbox: { origin: "", hash: "", primaryPath: "", identity: { id: did, method: "web", verifiedAt: 1, signers: [] } } }), "By simonfarshid.com ✓");
  assert.equal(authorLine({ bundleId: did }), "By simonfarshid.com, not verified");
  // A read too old to open offline on proves nothing now.
  assert.equal(authorLine({ bundleId: did, trust: { identity: identity(Date.now() - 30 * 24 * 3600_000) } }), "By simonfarshid.com, not verified");
});

test("revoked or changed keys never get a ✓, even beside an earlier report", () => {
  const revoked = { bundleId: did, trust: { identity: identity(0) }, verifiedId: did };
  assert.equal(publisherLabel(revoked).verified, false);
  assert.equal(publisherLabel(revoked).text, "by simonfarshid.com: its keys changed, not verified");
  assert.equal(authorLine(revoked), "By simonfarshid.com: its keys changed, not verified");
});
