// The demo app signed outside this repo (wbn-sign) for
// did:web:simonfarshid.com:apps:notes, with a snapshot of its DID document
// from https://simonfarshid.com/apps/notes/did.json.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkIdentity, keysFromDidDocument, labelForId } from "../../src/lib/swbn/identity";
import { parseSignedBundle, verifySignatures } from "../../src/lib/swbn/integrity";
import { readManifest } from "../../src/lib/swbn/manifest";

const fixture = (f: string) => readFileSync(resolve(import.meta.dirname, "../fixtures", f));
const DID = "did:web:simonfarshid.com:apps:notes";

describe("demo notes.swbn", () => {
  it("verifies against its DID document", async () => {
    const signed = parseSignedBundle(new Uint8Array(fixture("notes.swbn")));
    expect(signed.webBundleId).toBe(DID);
    const signers = await verifySignatures(signed);
    const doc = JSON.parse(fixture("notes.did.json").toString("utf8"));
    expect(keysFromDidDocument(doc, DID)).toEqual(signers);
    const label = await labelForId(DID);
    expect(label).toMatch(/^[a-z2-7]{52}$/);
    const identity = await checkIdentity(DID, signers, label, { fetcher: async () => Response.json(doc) });
    expect(identity).toMatchObject({ method: "web", pinnedKeys: signers });
    // No version yet: it counts as 0.
    expect(readManifest(signed.bundle).version).toBeUndefined();
  });
});
