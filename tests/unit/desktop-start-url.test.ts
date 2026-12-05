import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { startUrl } = require("../../apps/desktop/start-url.cjs");

describe("desktop: where the app opens", () => {
  it("a packaged app opens appOS's page on app-os, never the old address that has no page (AUI-691)", () => {
    const url = startUrl({ argv: [], env: {}, packaged: true });
    expect(url.origin).toBe("https://app-os.assistant-ui.workers.dev");
    expect(url.origin).not.toBe("https://appos.assistant-ui.workers.dev");
  });

  it("a dev run opens the local dashboard", () => {
    expect(startUrl({ argv: [], env: {}, packaged: false }).origin).toBe("http://localhost:10031");
  });

  it("--url wins over APPOS_URL, which wins over the default", () => {
    const env = { APPOS_URL: "http://localhost:10141" };
    expect(startUrl({ argv: ["electron", "--url=http://localhost:9000"], env, packaged: true }).origin).toBe("http://localhost:9000");
    expect(startUrl({ argv: [], env, packaged: true }).origin).toBe("http://localhost:10141");
  });
});
