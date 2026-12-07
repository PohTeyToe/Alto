// Every member of appos-client's `appos` object is named in the developer docs (apps/docs/content) as
// `appos.<member>` (not `env.appos.<member>`, a LiveWorker's), so a new member can't ship without a word on what it
// is for. The members come from the real object, not from reading its source.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const CONTENT = join(import.meta.dirname, "../../apps/docs/content");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("names every member of the appos object in apps/docs/content", async () => {
  // Just enough of a page for the SDK to load: no shell, no launch link.
  vi.stubGlobal("location", { hash: "", search: "", pathname: "/" });
  vi.stubGlobal("document", { title: "" });
  const { appos } = await import("../../packages/appos-client/src/index");

  const docs = readdirSync(CONTENT, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".md"))
    .map((f) => readFileSync(join(CONTENT, f), "utf8"))
    .join("\n");
  const members = Object.keys(appos);
  expect(members).toContain("liveWorkers");
  const unnamed = members.filter((m) => !new RegExp(`(?<![\\w$.])appos\\.${m}(?![\\w$])`).test(docs));
  expect(unnamed, "members of appos with no `appos.<member>` in apps/docs/content").toEqual([]);
});
