import { describe, expect, it } from "vitest";
import { sortApps } from "../../src/lib/apps";

const app = (id: string, addedAt: number) => ({ id, addedAt });

describe("sortApps", () => {
  it("follows the saved order", () => {
    const apps = [app("a", 1), app("b", 2), app("c", 3)];
    expect(sortApps(apps, ["c", "a", "b"]).map((a) => a.id)).toEqual(["c", "a", "b"]);
  });

  it("puts apps missing from the order at the end, oldest first", () => {
    const apps = [app("new2", 9), app("a", 1), app("new1", 8), app("b", 2)];
    expect(sortApps(apps, ["b", "a"]).map((a) => a.id)).toEqual(["b", "a", "new1", "new2"]);
  });

  it("ignores removed apps in the order and falls back to install time", () => {
    const apps = [app("b", 2), app("a", 1)];
    expect(sortApps(apps, ["gone"]).map((a) => a.id)).toEqual(["a", "b"]);
    expect(sortApps(apps, []).map((a) => a.id)).toEqual(["a", "b"]);
  });
});
