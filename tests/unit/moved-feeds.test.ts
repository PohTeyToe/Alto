// Riff, Indexical and Board builds name their update feed on appOS's old address, whose App Store folders answer
// only a member's sign-in, and the sign-in lives on app-os. On app-os the shell reads those files from itself,
// signed in; everything else is fetched as before (src/lib/updates.ts updateLocation, AUI-697).
import { afterEach, describe, expect, test, vi } from "vitest";
import { proxyFetch, updateLocation } from "../../src/lib/updates";
import { parseUpdateManifest } from "../../src/lib/swbn/updates";

const OLD = "https://appos.assistant-ui.workers.dev";
const APP_OS = "https://app-os.assistant-ui.workers.dev";
const app = { key: "riff" } as never;

function recording() {
  const calls: { url: string; credentials?: RequestCredentials }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit = {}) => {
      calls.push({ url, credentials: init.credentials });
      return Promise.resolve(Response.json({ versions: [] }));
    }),
  );
  return calls;
}

describe("App Store feeds on the old address (AUI-697)", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("on app-os, Riff's, Indexical's and Board's feeds and builds are read from app-os, signed in", async () => {
    vi.stubGlobal("location", { origin: APP_OS });
    for (const path of ["/apps/riff/updates.json", "/apps/indexical/updates.json", "/apps/board/did-web/updates.json", "/apps/riff/riff-0.0.6-6.swbn"]) {
      expect(updateLocation(`${OLD}${path}`)).toBe(`${APP_OS}${path}`);
    }
    const calls = recording();
    await proxyFetch(app, "manifest", `${OLD}/apps/riff/updates.json`);
    expect(calls).toEqual([{ url: `${APP_OS}/apps/riff/updates.json`, credentials: "same-origin" }]);
  });

  test("a build its feed lists on the old address is downloaded from app-os, signed in; an upload's public bundle as before", async () => {
    vi.stubGlobal("location", { origin: APP_OS });
    const feed = `${OLD}/apps/board/did-web/updates.json`;
    const hash = "a".repeat(128);
    const entries = parseUpdateManifest(
      { versions: [{ version: "0.0.3", build: 3, src: `/api/cloud/bundles/x/${hash}`, hash }, { version: "0.0.2", build: 2, src: "board-0.0.2-2.swbn", hash }] },
      feed,
    );
    const listed = entries.find((e) => e.build === 2);
    const uploaded = entries.find((e) => e.build === 3);
    expect(updateLocation(listed!.src)).toBe(`${APP_OS}/apps/board/did-web/board-0.0.2-2.swbn`);
    expect(updateLocation(uploaded!.src)).toBe(uploaded!.src);
    const calls = recording();
    await proxyFetch(app, "bundle", listed!.src);
    await proxyFetch(app, "bundle", uploaded!.src);
    expect(calls[0]).toEqual({ url: `${APP_OS}/apps/board/did-web/board-0.0.2-2.swbn`, credentials: "same-origin" });
    expect(calls[1]!.url).toContain("/__appos/fetch-update?type=bundle&");
    expect(calls[1]!.credentials).toBe("omit");
  });

  test("the old address's public folders, and every other address, go through the sandbox as before", async () => {
    vi.stubGlobal("location", { origin: APP_OS });
    for (const url of [`${OLD}/apps/docs/updates.json`, `${OLD}/apps/catalog-x/updates.json`, "https://example.com/apps/riff/updates.json"]) {
      expect(updateLocation(url)).toBe(url);
    }
    const calls = recording();
    await proxyFetch(app, "manifest", `${OLD}/apps/docs/updates.json`);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("/__appos/fetch-update?");
    expect(calls[0]!.credentials).toBe("omit");
  });

  test("a shell anywhere but app-os moves nothing", () => {
    for (const origin of [OLD, "http://localhost:10031", "https://shell.example.com"]) {
      vi.stubGlobal("location", { origin });
      expect(updateLocation(`${OLD}/apps/riff/updates.json`)).toBe(`${OLD}/apps/riff/updates.json`);
    }
  });

  test("odd spellings of a store folder move too; what isn't a URL is left alone", () => {
    vi.stubGlobal("location", { origin: APP_OS });
    expect(updateLocation(`${OLD}/apps/Riff/updates.json`)).toBe(`${APP_OS}/apps/Riff/updates.json`);
    expect(updateLocation(`${OLD}//apps/%72iff/updates.json`)).toBe(`${APP_OS}//apps/%72iff/updates.json`);
    expect(updateLocation("not a url")).toBe("not a url");
  });
});
