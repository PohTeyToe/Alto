// The shell's end of the backend handle: which paths it sends on.
import { describe, expect, it } from "vitest";
import { backendUrl } from "../../src/lib/backend";

const ORIGIN = "https://appos.assistant-ui.workers.dev";
const at = (p: unknown) => backendUrl(p, ORIGIN)?.href;

describe("backend paths", () => {
  it("map into /api/cloud/app/v1 on the shell's own origin", () => {
    expect(at("/actor/cloud-Board-kitchen/sw/stream")).toBe(`${ORIGIN}/api/cloud/app/v1/actor/cloud-Board-kitchen/sw/stream`);
    expect(at("/instance/Notes/_rpc?x=1")).toBe(`${ORIGIN}/api/cloud/app/v1/instance/Notes/_rpc?x=1`);
  });

  it("never leave the backend namespace", () => {
    for (const p of [
      "/../../auth/logout",
      "/%2e%2e/%2e%2e/auth/logout",
      "/.%2e/token",
      "//evil.example/x",
      "https://evil.example/",
      "relative",
      "/\\evil",
      "/a\nb",
      "",
      42,
      null,
    ]) {
      expect(at(p), String(p)).toBeUndefined();
    }
  });
});
