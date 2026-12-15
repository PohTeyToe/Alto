// node --test workers/dashboard/src/lib/dev-store.test.ts
// A draft stays off Home only while the app it was promoted to is installed: delete that app and it's a draft again.
import assert from "node:assert/strict";
import { test } from "node:test";

// dev-store listens on a BroadcastChannel for other tabs, which would keep this process alive.
Reflect.deleteProperty(globalThis, "BroadcastChannel");
const { isPromoted } = await import("./dev-store.ts");

test("a draft is promoted only while its installed app is there", () => {
  const draft = { promotedAppId: "app-1" };
  assert.equal(isPromoted(draft, new Set(["app-1"])), true);
  assert.equal(isPromoted(draft, new Set()), false, "its installed app was deleted");
  assert.equal(isPromoted({}, new Set(["app-1"])), false, "never promoted");
});
