// Grains (src/lib/grains.ts): the migration from installed apps, launchers,
// folders, and deleting files with their data.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("window", new EventTarget());

const { req, resetDb, store, META } = await import("../../src/lib/db");
const { listApps, resetMigration } = await import("../../src/lib/apps");
const g = await import("../../src/lib/grains");

const app = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  key: `k${id}`,
  bundleId: `did:key:z${id}`,
  name: id.toUpperCase(),
  size: 1,
  addedAt: Number(id.replace(/\D/g, "")) || 1,
  bundle: new ArrayBuffer(1),
  ...extra,
});

async function seed(apps: ReturnType<typeof app>[], order: string[]) {
  for (const a of apps) await req((await store("readwrite")).put(a));
  await req((await store("readwrite", META)).put(order, "home-order"));
}

beforeEach(() => {
  indexedDB = new IDBFactory();
  resetDb();
  resetMigration();
  g.resetGrainMigration();
});

describe("migration", () => {
  it("makes every installed app a launcher with one grain that keeps its id (and data)", async () => {
    await seed([app("a1"), app("a2"), app("a3", { temporary: true })], ["a2", "a1"]);
    expect(await g.getHome()).toEqual([
      { type: "app", id: "a2" },
      { type: "app", id: "a1" },
    ]);
    const grains = await g.listGrains();
    expect(grains.map((x) => [x.id, x.app, x.kind, x.kept, x.primary]).sort()).toEqual([
      ["a1", "a1", "local", true, true],
      ["a2", "a2", "local", true, true],
      // Open only from a link before: in Recent, not on Home.
      ["a3", "a3", "local", false, true],
    ]);
  });

  it("runs once: a launcher whose files were all deleted stays without one", async () => {
    await seed([app("a1")], ["a1"]);
    await g.deleteGrain("a1", async () => {});
    g.resetGrainMigration();
    expect(await g.listGrains()).toEqual([]);
    expect(await g.getHome()).toEqual([{ type: "app", id: "a1" }]);
  });
});

describe("files", () => {
  it("New makes a second grain with its own id and a numbered title", async () => {
    await seed([app("a1")], ["a1"]);
    const made = await g.createGrain(app("a1"), { from: "new", kept: true });
    expect(made.id).not.toBe("a1");
    expect(made.title).toBe("A1 2");
    expect(made.primary).toBeUndefined();
    const cloud = await g.createGrain(app("a1"), { kind: "cloud", actor: "cloud-Board-k1", from: "link", kept: true });
    expect(cloud.actor).toBe("cloud-Board-k1");
    expect((await g.grainsOf("a1")).length).toBe(3);
  });

  it("deleting a local grain erases the origin only when it was the app's last local one", async () => {
    await seed([app("a1")], ["a1"]);
    const second = await g.createGrain(app("a1"), { from: "new", kept: true });
    const erase = vi.fn(async () => {});
    await g.deleteGrain(second.id, erase);
    expect(erase).not.toHaveBeenCalled();
    // The app hears about it at its next launch, once.
    expect(await g.takeRemoved("a1")).toEqual([second.id]);
    expect(await g.takeRemoved("a1")).toEqual([]);
    await g.deleteGrain("a1", erase);
    expect(erase).toHaveBeenCalledTimes(1);
    // On Home, so the code stays: a launcher with New.
    expect((await listApps()).map((a) => a.id)).toEqual(["a1"]);
  });

  it("app code no grain and no launcher references is collected", async () => {
    await seed([app("a1"), app("a2", { temporary: true })], ["a1"]);
    await g.deleteGrain("a2", async () => {});
    expect((await listApps()).map((a) => a.id)).toEqual(["a1"]);
  });

  it("Add to Home puts a Recent grain's app on Home", async () => {
    await seed([app("a1", { temporary: true })], []);
    expect(await g.getHome()).toEqual([]);
    await g.keepGrain("a1");
    expect(await g.getHome()).toEqual([{ type: "app", id: "a1" }]);
  });

  it("Remove takes the launcher, every grain and the code", async () => {
    await seed([app("a1")], ["a1"]);
    await g.createGrain(app("a1"), { kind: "cloud", from: "new", kept: true });
    const erase = vi.fn(async () => {});
    await g.removeFromHome("a1", erase);
    expect(await g.listGrains()).toEqual([]);
    expect(await g.getHome()).toEqual([]);
    expect(await listApps()).toEqual([]);
    expect(erase).toHaveBeenCalled();
  });
});

describe("folders", () => {
  it("are made by dropping one app on another, renamed, filled and emptied", async () => {
    await seed([app("a1"), app("a2"), app("a3")], ["a1", "a2", "a3"]);
    const f = await g.makeFolder("a3", "a1");
    expect(await g.getHome()).toEqual([
      { type: "folder", id: f, name: "Folder", apps: ["a1", "a3"] },
      { type: "app", id: "a2" },
    ]);
    await g.renameFolder(f, "  Work  ");
    await g.moveToFolder("a2", f);
    expect(await g.getHome()).toEqual([{ type: "folder", id: f, name: "Work", apps: ["a1", "a3", "a2"] }]);
    await g.moveOutOfFolder("a1");
    expect(await g.getHome()).toEqual([
      { type: "folder", id: f, name: "Work", apps: ["a3", "a2"] },
      { type: "app", id: "a1" },
    ]);
    await g.moveOutOfFolder("a3");
    await g.moveOutOfFolder("a2");
    // An empty folder goes away.
    expect((await g.getHome()).map((e) => e.id)).toEqual(["a2", "a3", "a1"]);
  });

  it("a new folder from the menu sits where the app was", async () => {
    await seed([app("a1"), app("a2")], ["a1", "a2"]);
    const f = await g.moveToFolder("a2", undefined, "Games");
    expect(await g.getHome()).toEqual([
      { type: "app", id: "a1" },
      { type: "folder", id: f, name: "Games", apps: ["a2"] },
    ]);
  });
});
