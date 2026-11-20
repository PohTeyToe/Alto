// Home's files (src/lib/files.ts, 01-spec/01-app-files.md): the list over
// every host and this device, the home rule, and appos.home.
import { describe, expect, it } from "vitest";
import { packFiles } from "../../src/lib/pack";
import { readManifest } from "../../src/lib/swbn/manifest";
import { createActor, registerActorHost, setDefaultActorHost, type ActorEntry, type ActorHost, type CloudSide } from "../../src/lib/actors/hosts";
import { homeFile, homeFiles } from "../../src/lib/files";
import type { AppSummary } from "../../src/lib/apps";
import type { Grain } from "../../src/lib/grains";

const app = (id: string, name: string) => ({ id, key: `k${id}`, bundleId: `did:key:z${id}`, name, size: 1, addedAt: 1 }) as AppSummary;
const grain = (g: Partial<Grain> & Pick<Grain, "id" | "app">): Grain => ({ did: "", kind: "local", from: "new", createdAt: 1, ...g });
const entry = (id: string, extra: Partial<ActorEntry> = {}): ActorEntry => ({ id, name: "Board", role: "owner", ...extra });

describe("appos.home in the manifest", () => {
  const manifest = (appos: unknown) =>
    readManifest(packFiles([{ path: "/index.html", body: "<!doctype html>" }, { path: "/manifest.webmanifest", body: JSON.stringify({ name: "Board", appos }) }]));

  it("is true or absent", () => {
    expect(manifest({ home: true }).home).toBe(true);
    expect(manifest({}).home).toBeUndefined();
    expect(manifest({ home: "yes" }).home).toBeUndefined();
    expect(manifest({ home: false }).home).toBeUndefined();
  });

  it("appos.multiple: true or absent", () => {
    expect(manifest({ multiple: true }).multiple).toBe(true);
    expect(manifest({ multiple: 2 }).multiple).toBeUndefined();
  });
});

describe("Home's list", () => {
  const board = app("a1", "Life Board");
  const draw = app("a2", "Draw");

  it("spans every host and this device, newest first; an actor opened here is one file", () => {
    const files = homeFiles(
      [board, draw],
      [
        grain({ id: "g1", app: "a2", kind: "cloud", actor: "cloud-Board-c1", title: "Sketch", openedAt: 50 }),
        grain({ id: "g2", app: "a2", createdAt: 10 }),
        grain({ id: "g3", app: "gone", createdAt: 99 }),
      ],
      new Map([
        ["a1", [entry("home.example.com-Board-main", { home: true })]],
        ["a2", [entry("cloud-Board-c1"), entry("work.example.com-Board-w1")]],
      ]),
    );
    expect(files.map((f) => [f.key, f.title, f.host, f.home ?? false, f.grain?.id ?? null])).toEqual([
      ["cloud-Board-c1", "Sketch", "cloud", false, "g1"],
      ["g2", "Draw", "device", false, "g2"],
      // Never opened here: no time, after the rest.
      ["work.example.com-Board-w1", "Draw", "work.example.com", false, null],
      ["home.example.com-Board-main", "Life Board", "home.example.com", true, null],
    ]);
  });

  it("shows a workspace instead of the actors it names", () => {
    const files = homeFiles(
      [draw],
      [grain({ id: "ws", app: "a2", kind: "cloud", actors: ["cloud-Board-c1", "work.example.com-Board-w1"], title: "Draw workspace", openedAt: 9 })],
      new Map([["a2", [entry("cloud-Board-c1"), entry("work.example.com-Board-w1"), entry("cloud-Board-c2")]]]),
    );
    expect(files.map((f) => [f.key, f.title, f.workspace?.length ?? 0])).toEqual([
      ["ws", "Draw workspace", 2],
      ["cloud-Board-c2", "Draw", 0],
    ]);
  });

  it("keeps an actor's file from its grain when its host doesn't list it (offline, or removed)", () => {
    const files = homeFiles([draw], [grain({ id: "g1", app: "a2", kind: "cloud", actor: "home.example.com-Board-h1" })], new Map());
    expect(files.map((f) => [f.key, f.host])).toEqual([["home.example.com-Board-h1", "home.example.com"]]);
  });
});

describe("the home rule", () => {
  /** A host that holds one home file once it is made. */
  function hosts(start: ActorEntry[] = []) {
    const actors = [...start];
    let made = 0;
    return {
      actors,
      made: () => made,
      deps: (defaultHost: string) => ({
        defaultHost,
        list: async () => actors,
        create: async () => {
          made++;
          const e = entry(`${defaultHost}-Board-new${made}`, { home: true });
          actors.push(e);
          return e;
        },
      }),
    };
  }

  it("makes the home file on first open, on the default host, and reuses it after", async () => {
    const h = hosts([entry("cloud-Board-other")]);
    expect(await homeFile(h.deps("cloud"))).toBe("cloud-Board-new1");
    expect(await homeFile(h.deps("cloud"))).toBe("cloud-Board-new1");
    expect(h.made()).toBe(1);
  });

  it("opens the default host's home file, not another host's", async () => {
    const h = hosts([entry("home.example.com-Board-main", { home: true }), entry("cloud-Board-c1", { home: true })]);
    expect(await homeFile(h.deps("cloud"))).toBe("cloud-Board-c1");
    expect(await homeFile(h.deps("home.example.com"))).toBe("home.example.com-Board-main");
    expect(h.made()).toBe(0);
  });

  it("a default host that can't make it: the home file another host has", async () => {
    const deps = {
      defaultHost: "cloud",
      list: async () => [entry("home.example.com-Board-main", { home: true })],
      create: async () => Promise.reject(new Error("This app declares no actors.")),
    };
    expect(await homeFile(deps)).toBe("home.example.com-Board-main");
    await expect(homeFile({ ...deps, list: async () => [] })).rejects.toThrow("declares no actors");
  });

  it("asks the default host for the home file (?home); an app's own create never does", async () => {
    const calls: string[] = [];
    const cloud: CloudSide = {
      signedIn: async () => true,
      declared: async () => true,
      link: async (id) => `https://appos.test/a/app/${id}`,
      fetch: async (path, init) => {
        calls.push(`${init.method} ${path}`);
        return Response.json({ id: "cloud-Board-h", name: "Board", role: "owner", home: true }, { status: 200 });
      },
    };
    const app = { did: "did:key:zApp", bundle: new ArrayBuffer(0) };
    const res = await createActor(app, "Board", cloud, { home: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "cloud-Board-h", host: "cloud", home: true });
    expect(calls).toEqual(["POST /actors/Board?home"]);

    const seen: unknown[] = [];
    const host: ActorHost = {
      id: "home.example.com",
      create: async (_app, name, opts) => (seen.push(opts), { id: `home.example.com-${name}-h1` }),
      list: async () => [],
      fetch: async () => new Response(null, { status: 404 }),
    };
    const off = registerActorHost(host);
    try {
      setDefaultActorHost("home.example.com");
      expect(await (await createActor(app, "Board", cloud, { home: true })).json()).toMatchObject({ host: "home.example.com", home: true });
      expect(await (await createActor(app, "Board", cloud)).json()).not.toHaveProperty("home");
      expect(seen).toEqual([{ home: true }, { home: false }]);
    } finally {
      off();
      setDefaultActorHost(undefined);
    }
  });
});
