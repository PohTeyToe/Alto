// Web actors: manifest parsing, ids, placement, claims and grants, and the
// shell's router over pluggable hosts (01-spec/08-web-actors.md).
import { describe, expect, it } from "vitest";
import { parseTarget } from "../../cloud/routing";
import { parseBackend } from "../../src/lib/swbn/manifest";
import {
  GrantError,
  actorId,
  applyGrant,
  choosePlacement,
  grantsFrom,
  parseActorId,
  rolesOf,
} from "../../src/lib/actors/model";
import { registerActorHost, routeActor, type ActorHost, type CloudSide } from "../../src/lib/actors/hosts";

describe("appos.actors in the manifest", () => {
  it("is the new form of appos.backend: same normalized backend", () => {
    expect(parseBackend({ actors: { Board: { main: "board.js" }, Notes: { main: "/board.js" } } })).toEqual({
      network: "none",
      backend: { main: "board.js", classes: ["Board", "Notes"] },
      actors: { Board: { main: "board.js" }, Notes: { main: "board.js" } },
    });
  });

  it("takes backend as an alias, alone or next to actors", () => {
    expect(parseBackend({ backend: { main: "b.js", classes: ["Board"] } }).actors).toEqual({ Board: { main: "b.js" } });
    // backend may carry only minClient when actors names the module.
    expect(parseBackend({ actors: { Board: { main: "b.js" } }, backend: { minClient: 3 } }).backend).toEqual({
      main: "b.js",
      classes: ["Board"],
      minClient: 3,
    });
    // Both list classes: the union, one module.
    expect(parseBackend({ actors: { Board: { main: "b.js" } }, backend: { main: "b.js", classes: ["Room"] } }).backend?.classes).toEqual([
      "Board",
      "Room",
    ]);
  });

  it("refuses bad names, paths, mixed modules and empty lists", () => {
    for (const bad of [
      { actors: {} },
      { actors: [] },
      { actors: { board: { main: "b.js" } } },
      { actors: { Board: {} } },
      { actors: { Board: { main: "../b.js" } } },
      { actors: { Board: { main: "b.js" }, Notes: { main: "n.js" } } },
      { actors: { Board: { main: "b.js" } }, backend: { main: "other.js", classes: ["Board"] } },
      { actors: { Board: { main: "b.js" } }, backend: { minClient: "latest" } },
    ]) {
      const out = parseBackend(bad);
      expect(out.backendError, JSON.stringify(bad)).toBeTruthy();
      expect(out.backend).toBeUndefined();
    }
  });
});

describe("actor ids", () => {
  it("name host, class and key, and round-trip", () => {
    const id = actorId({ host: "cloud", name: "Board", key: "a-b_c" });
    expect(id).toBe("cloud-Board-a-b_c");
    expect(parseActorId(id)).toEqual({ host: "cloud", name: "Board", key: "a-b_c" });
    expect(parseActorId("local-My_Board-k1")).toEqual({ host: "local", name: "My_Board", key: "k1" });
  });

  it("refuse anything else", () => {
    for (const bad of ["", "cloud", "cloud-Board", "cloud-board-k", "Cloud-Board-k", "cloud-Board-", "cloud-Board-a/b", "cloud-Board-a.b", 7, null]) {
      expect(parseActorId(bad), String(bad)).toBeUndefined();
    }
    expect(() => actorId({ host: "cloud", name: "Board", key: "a/b" })).toThrow();
  });

  it("route in the cloud to the room of that class and key", () => {
    expect(parseTarget("/v1/actor/cloud-Board-k3y/_rpc")).toEqual({ kind: "room", className: "Board", name: "k3y", call: "_rpc", path: "/" });
    expect(parseTarget("/v1/actor/cloud-Board-k3y/live")).toEqual({ kind: "room", className: "Board", name: "k3y", path: "/live" });
    expect(parseTarget("/v1/actor/local-Board-k3y/_rpc")).toBeUndefined();
    expect(parseTarget("/v1/actor/cloud-Board-k3y/_create")).toBeUndefined();
    expect(parseTarget("/v1/actors")).toEqual({ kind: "actors" });
    expect(parseTarget("/v1/actors/Board")).toEqual({ kind: "create", className: "Board" });
    expect(parseTarget("/v1/actors/board")).toBeUndefined();
  });
});

describe("placement", () => {
  it("is the host's call; the app's preference is a hint", () => {
    expect(choosePlacement(undefined, { cloud: true, local: true })).toEqual({ host: "cloud" });
    expect(choosePlacement("auto", { cloud: false, local: true })).toEqual({ host: "local" });
    expect(choosePlacement("auto", { cloud: false, local: false })).toEqual({ host: "cloud" });
    expect(choosePlacement("local", { cloud: true, local: true })).toEqual({ host: "local" });
    expect(choosePlacement("cloud", { cloud: false, local: true })).toEqual({ host: "cloud" });
  });

  it("refuses local without a local host, and unknown placements", () => {
    expect(choosePlacement("local", { cloud: true, local: false })).toMatchObject({ error: "no-local-host" });
    expect(choosePlacement("mars", { cloud: true, local: true })).toMatchObject({ error: "bad-placement" });
  });
});

describe("claims and grants", () => {
  it("give the owner owner, grantees their role, everyone else nothing", () => {
    const g = grantsFrom("alice", { bob: "viewer" });
    expect(rolesOf(g, "alice")).toEqual(["owner"]);
    expect(rolesOf(g, "bob")).toEqual(["viewer"]);
    expect(rolesOf(g, "carol")).toEqual([]);
  });

  it("read members from before roles as editors; stored grants win", () => {
    const g = grantsFrom("alice", { bob: "viewer" }, ["bob", "carol", "alice"]);
    expect(g.grants).toEqual({ bob: "viewer", carol: "editor" });
  });

  it("only the owner grants and revokes; never the owner role", () => {
    const g = grantsFrom("alice", {});
    const next = applyGrant(g, "alice", "bob", "viewer");
    expect(next.grants).toEqual({ bob: "viewer" });
    expect(applyGrant(next, "alice", "bob", "editor").grants).toEqual({ bob: "editor" });
    expect(applyGrant(next, "alice", "bob", null).grants).toEqual({});
    const err = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return (e as GrantError).code;
      }
      return "none";
    };
    expect(err(() => applyGrant(next, "bob", "carol", "editor"))).toBe("forbidden");
    expect(err(() => applyGrant(g, "alice", "bob", "owner"))).toBe("bad-role");
    expect(err(() => applyGrant(g, "alice", "alice", "editor"))).toBe("bad-user");
    expect(err(() => applyGrant(g, "alice", "has space", "editor"))).toBe("bad-user");
    expect(err(() => applyGrant(next, "alice", "carol", "editor", 1))).toBe("quota");
    // The input is never changed.
    expect(g.grants).toEqual({});
  });
});

describe("the shell's actor router", () => {
  const app = { did: "did:key:zApp" };
  const enc = new TextEncoder();
  const req = (method: string, path: string, body?: unknown) => ({
    method,
    path,
    headers: new Headers(),
    ...(body !== undefined ? { body: enc.encode(JSON.stringify(body)).buffer as ArrayBuffer } : {}),
  });

  function cloud(signedIn = true): CloudSide & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      signedIn: async () => signedIn,
      link: async (id) => `https://appos.test/a/app/${id}`,
      fetch: async (path, init) => {
        calls.push(`${init.method} ${path}`);
        if (path === "/actors" && init.method === "GET") {
          return Response.json({ actors: [{ id: "cloud-Board-c1", name: "Board", role: "owner" }] });
        }
        return Response.json({ id: "cloud-Board-new", name: "Board", role: "owner" }, { status: 201 });
      },
    };
  }

  function localHost(): ActorHost & { seen: string[] } {
    const seen: string[] = [];
    return {
      id: "local",
      seen,
      available: async () => true,
      create: async (_app, name) => ({ id: `local-${name}-l1` }),
      list: async () => [{ id: "local-Board-l1", name: "Board", role: "owner" }],
      fetch: async (_app, ref, r) => {
        seen.push(`${r.method} ${ref.key} ${r.path}`);
        return Response.json({ result: { user: "me", roles: ["owner"] } });
      },
    };
  }

  it("creates in the cloud by default, with a link", async () => {
    const c = cloud();
    const res = (await routeActor(app, req("POST", "/actors/Board", {}), c))!;
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: "cloud-Board-new",
      name: "Board",
      role: "owner",
      placement: "cloud",
      url: "https://appos.test/a/app/cloud-Board-new",
    });
    expect(c.calls).toEqual(["POST /actors/Board"]);
  });

  it("without a local host, local placement is refused and cloud actors pass through", async () => {
    const c = cloud();
    const res = (await routeActor(app, req("POST", "/actors/Board", { placement: "local" }), c))!;
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("no-local-host");
    expect(await routeActor(app, req("POST", "/actor/cloud-Board-c1/_rpc", { method: "x" }), c)).toBeUndefined();
    expect(await routeActor(app, req("GET", "/instance/Notes/_info"), c)).toBeUndefined();
    const lost = (await routeActor(app, req("GET", "/actor/local-Board-l1/_info"), c))!;
    expect(lost.status).toBe(503);
  });

  it("plugs in a local host: placement, routing and one list over both", async () => {
    const host = localHost();
    const off = registerActorHost(host);
    try {
      const c = cloud();
      const made = (await routeActor(app, req("POST", "/actors/Board", { placement: "local" }), c))!;
      expect(await made.json()).toMatchObject({ id: "local-Board-l1", placement: "local" });
      // Signed out, "auto" goes local.
      const auto = (await routeActor(app, req("POST", "/actors/Board", {}), cloud(false)))!;
      expect(await auto.json()).toMatchObject({ placement: "local" });
      const res = (await routeActor(app, req("POST", "/actor/local-Board-l1/_rpc?x=1", { method: "identity" }), c))!;
      expect(await res.json()).toEqual({ result: { user: "me", roles: ["owner"] } });
      expect(host.seen).toEqual(["POST l1 /_rpc?x=1"]);
      const list = (await (await routeActor(app, req("GET", "/actors"), c))!.json()) as { actors: { id: string; url: string }[] };
      expect(list.actors.map((a) => a.id)).toEqual(["cloud-Board-c1", "local-Board-l1"]);
      expect(list.actors[1].url).toBe("https://appos.test/a/app/local-Board-l1");
    } finally {
      off();
    }
  });

  it("refuses to register the cloud's name or odd ids", () => {
    expect(() => registerActorHost({ ...localHost(), id: "cloud" })).toThrow();
    expect(() => registerActorHost({ ...localHost(), id: "Local" })).toThrow();
  });
});
