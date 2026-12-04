// The shell's bundle upload (cloud.ts ensureUploaded): a redial while the bundle is going up waits on that upload.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureUploaded } from "../../src/lib/cloud";
import { makeApp, newSigner } from "../cloud/apps";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ensureUploaded", () => {
  it("sends a bundle once while it is going up, and not again once the cloud has it", async () => {
    const { swbn, did, hash } = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const bundle = swbn.slice().buffer as ArrayBuffer;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
      seen.push(`${init.method ?? "GET"} ${String(input)}`);
      if (init.method === "POST") {
        await held;
        return Response.json({ ok: true });
      }
      return Response.json({ error: "not-found" }, { status: 404 });
    });
    const first = ensureUploaded(did, bundle);
    const redial = ensureUploaded(did, bundle);
    await vi.waitFor(() => expect(seen.filter((s) => s.startsWith("POST"))).toHaveLength(1));
    release();
    expect(await first).toBe(hash);
    expect(await redial).toBe(hash);
    expect(await ensureUploaded(did, bundle)).toBe(hash);
    expect(seen).toEqual([`GET /api/cloud/bundles/${encodeURIComponent(did)}/${hash}/info`, `POST /api/cloud/bundles/${encodeURIComponent(did)}`]);
  });

  it("a failed upload is tried again by the next call", async () => {
    const { swbn, did, hash } = await makeApp({ signer: await newSigner(), version: "1.0.1" });
    const bundle = swbn.slice().buffer as ArrayBuffer;
    let fail = true;
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      if (init.method !== "POST") return Response.json({ error: "not-found" }, { status: 404 });
      return fail ? Response.json({ error: "unavailable" }, { status: 503 }) : Response.json({ ok: true });
    });
    await expect(ensureUploaded(did, bundle)).rejects.toThrow();
    fail = false;
    expect(await ensureUploaded(did, bundle)).toBe(hash);
  });
});
