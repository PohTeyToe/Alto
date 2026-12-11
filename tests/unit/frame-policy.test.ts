// Who may be an app frame's shell: appOS shells, embedding sites, or nobody.
import { describe, expect, it } from "vitest";
import { frameParent } from "../../sandbox/src/frame-policy";

const SHELLS = ["https://appos.assistant-ui.workers.dev", "http://localhost:10031"];
const SUFFIXES = ["apps.auiusercontent.com", "localhost"];
const APP = "https://abc.apps.auiusercontent.com";
const decide = (chain: string[] | undefined, referrer?: string) => frameParent(chain, referrer, SHELLS, SUFFIXES);

describe("frameParent", () => {
  it("trusts appOS shells", () => {
    expect(decide(["https://appos.assistant-ui.workers.dev"])).toEqual({ origin: "https://appos.assistant-ui.workers.dev", trusted: true });
    // Without ancestorOrigins, a shell is still known by the referrer.
    expect(decide(undefined, "http://localhost:10031/apps/x")).toEqual({ origin: "http://localhost:10031", trusted: true });
  });

  it("lets any https site, or localhost or 127.0.0.1, embed", () => {
    expect(decide(["https://docs.example.com"])).toEqual({ origin: "https://docs.example.com", trusted: false });
    expect(decide(["https://mac-mini.taile68139.ts.net:10090"])).toMatchObject({ trusted: false });
    expect(decide(["http://localhost:10081"])).toMatchObject({ trusted: false });
    expect(decide(["http://127.0.0.1:5173"])).toEqual({ origin: "http://127.0.0.1:5173", trusted: false });
  });

  it("refuses plain http sites", () => {
    expect(decide(["http://example.com"])).toHaveProperty("refused");
  });

  it("runs an app inside another app on an origin of its own for the whole chain, at any depth", () => {
    const top = "https://appos.assistant-ui.workers.dev";
    expect(decide([APP, top])).toEqual({ origin: APP, trusted: false, nested: [APP, top] });
    const B = "https://bbb.apps.auiusercontent.com";
    expect(decide([B, APP, top])).toEqual({ origin: B, trusted: false, nested: [B, APP, top] });
    // A site between them, or on top.
    expect(decide(["https://site.example", APP, top])).toMatchObject({ trusted: false, nested: ["https://site.example", APP, top] });
    expect(decide([APP, "https://site.example"])).toMatchObject({ trusted: false, nested: [APP, "https://site.example"] });
    expect(decide(["http://xyz.localhost:10032", "http://localhost:10031"])).toMatchObject({ nested: ["http://xyz.localhost:10032", "http://localhost:10031"] });
  });

  it("gives a nested app embedder powers only, never a shell's", () => {
    expect(decide([APP, "https://appos.assistant-ui.workers.dev"])).toHaveProperty("trusted", false);
    // appOS framed inside an app is no shell: it would drive the person's real copies for that app.
    expect(decide(["https://appos.assistant-ui.workers.dev", APP, "https://appos.assistant-ui.workers.dev"])).toMatchObject({ appAncestor: true });
  });

  it("refuses an app's page as the top page, and any chain with a page that isn't appOS, an app or a site", () => {
    expect(decide(["http://xyz.localhost:10032"])).toMatchObject({ appAncestor: true });
    expect(decide([APP, "http://example.com"])).toMatchObject({ appAncestor: true });
    // An origin a referrer policy or a sandboxed frame hides.
    expect(decide([APP, "null"])).toMatchObject({ appAncestor: true });
    expect(decide(["null", APP])).toHaveProperty("refused");
    expect(decide([`${APP}/path`, "https://top.example"])).toHaveProperty("refused");
  });

  it("runs an embed under a site under appOS on its own chain's origin, not appOS's copy", () => {
    expect(decide(["https://site.example", "https://appos.assistant-ui.workers.dev"])).toMatchObject({ trusted: false, nested: ["https://site.example", "https://appos.assistant-ui.workers.dev"] });
    // A site in a site, too: the top site's own embed of the app is another copy.
    expect(decide(["https://inner.example", "https://top.example"])).toMatchObject({ nested: ["https://inner.example", "https://top.example"] });
  });

  it("needs the whole chain for an embed", () => {
    expect(decide(undefined, "https://docs.example.com/page")).toMatchObject({ refused: expect.stringContaining("ancestorOrigins") });
    expect(decide(undefined, undefined)).toHaveProperty("refused");
  });
});
