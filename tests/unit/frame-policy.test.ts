// Who may be an app frame's shell, and whether the app runs on its own origin or one made for its parent.
import { describe, expect, it } from "vitest";
import { frameParent } from "../../sandbox/src/frame-policy";

const SHELLS = ["https://appos.assistant-ui.workers.dev", "http://localhost:10031"];
const SUFFIXES = ["apps.auiusercontent.com", "localhost"];
const APP = "https://abc.apps.auiusercontent.com";
const top = (origin: string) => frameParent(origin, true, SHELLS, SUFFIXES);
const framed = (origin: string) => frameParent(origin, false, SHELLS, SUFFIXES);

describe("frameParent", () => {
  it("trusts appOS shells, only as the top page", () => {
    expect(top("https://appos.assistant-ui.workers.dev")).toEqual({ origin: "https://appos.assistant-ui.workers.dev", trusted: true });
    expect(top("http://localhost:10031")).toEqual({ origin: "http://localhost:10031", trusted: true });
    // appOS inside another page (an app's, a site's) would drive the person's real copies for it.
    expect(framed("https://appos.assistant-ui.workers.dev")).toHaveProperty("refused");
  });

  it("lets any https site, or localhost or 127.0.0.1, embed an app on its own origin as the top page", () => {
    expect(top("https://docs.example.com")).toEqual({ origin: "https://docs.example.com", trusted: false });
    expect(top("https://mac-mini.taile68139.ts.net:10090")).toEqual({ origin: "https://mac-mini.taile68139.ts.net:10090", trusted: false });
    expect(top("http://127.0.0.1:5173")).toEqual({ origin: "http://127.0.0.1:5173", trusted: false });
  });

  it("runs an app under any framed parent on an origin made for that parent, with embedder powers only", () => {
    expect(framed(APP)).toEqual({ origin: APP, trusted: false, nested: true });
    expect(framed("http://xyz.localhost:10032")).toEqual({ origin: "http://xyz.localhost:10032", trusted: false, nested: true });
    // A site under appOS, or in another site: not appOS's copy, not the top site's.
    expect(framed("https://site.example")).toEqual({ origin: "https://site.example", trusted: false, nested: true });
  });

  it("refuses plain http sites, opaque or malformed origins, and an app's page as the top page", () => {
    expect(top("http://example.com")).toHaveProperty("refused");
    expect(framed("http://example.com")).toHaveProperty("refused");
    expect(framed("null")).toHaveProperty("refused");
    expect(framed(`${APP}/path`)).toHaveProperty("refused");
    expect(top(APP)).toHaveProperty("refused");
  });
});
