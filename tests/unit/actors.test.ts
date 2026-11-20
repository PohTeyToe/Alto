// Web actors: manifest parsing, ids, claims and grants, and the shell's
// router over many hosts with a default (01-spec/08-web-actors.md).
import { describe, expect, it } from "vitest";
import { parseTarget } from "../../cloud/routing";
import { parseBackend } from "../../src/lib/swbn/manifest";
import {
  GrantError,
  actorId,
  applyGrant,
  grantsFrom,
  hostActorId,
  parseActorId,
  parseHostActorId,
  rolesOf,
} from "../../src/lib/actors/model";
import { registerActorHost, routeActor, setDefaultActorHost, type ActorHost, type CloudSide } from "../../src/lib/actors/hosts";

describe("appos.actors in the manifest", () => {
  it("names each actor's class and their one module", () => {
    expect(parseBackend({ actors: { Board: { main: "board.js" }, Notes: { main: "/board.js" } } })).toEqual({
      network: "none",
      backend: { main: "board.js", classes: ["Board", "Notes"] },
      actors: { Board: { main: "board.js" }, Notes: { main: "board.js" } },
    });
  });

  it("is the only form: appos.backend declares nothing", () => {
    expect(parseBackend({ backend: { main: "b.js", classes: ["Board"] } })).toEqual({ network: "none" });
  });

  it("refuses bad names, paths, mixed modules and empty lists", () => {
    for (const bad of [
      { actors: {} },
      { actors: [] },
      { actors: { board: { main: "b.js" } } },
      { actors: { Board: {} } },
      { actors: { Board: { main: "../b.js" } } },
      { actors: { Board: { main: "b.js" }, Notes: { main: "n.js" } } },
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
    expect(parseActorId("home.example.com-My_Board-k1")).toEqual({ host: "home.example.com", name: "My_Board", key: "k1" });
    expect(parseActorId("my-box.example.com-Board-a-B")).toEqual({ host: "my-box.example.com", name: "Board", key: "a-B" });
    expect(parseActorId("localhost:8787-Board-k")).toEqual({ host: "localhost:8787", name: "Board", key: "k" });
    expect(actorId({ host: "home.example.com", name: "Board", key: "main" })).toBe("home.example.com-Board-main");
  });

  it("on a host's own wire have no host part", () => {
    expect(hostActorId({ name: "Board", key: "a-b" })).toBe("Board-a-b");
    expect(parseHostActorId("Board-a-b")).toEqual({ name: "Board", key: "a-b" });
    for (const bad of ["", "Board", "board-k", "Board-", "-k", "cloud-Board-k", 7]) expect(parseHostActorId(bad), String(bad)).toBeUndefined();
  });

  it("refuse anything else", () => {
    for (const bad of ["", "cloud", "cloud-Board", "cloud-board-k", "Cloud-Board-k", "cloud-Board-", "cloud-Board-a/b", "cloud-Board-a.b", "-Board-k", ".x-Board-k", "a_b-Board-k", "[::1]-Board-k", 7, null]) {
      expect(parseActorId(bad), String(bad)).toBeUndefined();
    }
    expect(() => actorId({ host: "cloud", name: "Board", key: "a/b" })).toThrow();
  });

  it("route in the cloud to the actor of that class and key", () => {
    expect(parseTarget("/v1/actor/cloud-Board-k3y/_rpc")).toEqual({ kind: "actor", className: "Board", name: "k3y", call: "_rpc", path: "/" });
    expect(parseTarget("/v1/actor/cloud-Board-k3y/live")).toEqual({ kind: "actor", className: "Board", name: "k3y", path: "/live" });
    expect(parseTarget("/v1/actor/home.example.com-Board-k3y/_rpc")).toBeUndefined();
    expect(parseTarget("/v1/actor/cloud-Board-k3y/_create")).toBeUndefined();
    expect(parseTarget("/v1/actors")).toEqual({ kind: "actors" });
    expect(parseTarget("/v1/actors/Board")).toEqual({ kind: "create", className: "Board" });
    expect(parseTarget("/v1/actors/board")).toBeUndefined();
  });
});

describe("claims and grants", () => {
  it("give the owner owner, grantees their role, everyone else nothing", () => {
    const g = grantsFrom("alice", { bob: "viewer" });
    expect(rolesOf(g, "alice")).toEqual(["owner"]);
    expect(rolesOf(g, "bob")).toEqual(["viewer"]);
    expect(rolesOf(g, "carol")).toEqual([]);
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

  function cloud(signedIn = true, declared = true): CloudSide & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      signedIn: async () => signedIn,
      declared: async () => declared,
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

  function host(id: string): ActorHost & { seen: string[] } {
    const seen: string[] = [];
    return {
      id,
      seen,
      create: async (_app, name) => ({ id: `${id}-${name}-h1` }),
      list: async () => [{ id: `${id}-Board-h1`, name: "Board", role: "owner" }],
      files: async () => [],
      fetch: async (_app, ref, r) => {
        seen.push(`${r.method} ${ref.key} ${r.path}`);
        return Response.json({ result: { user: "me", roles: ["owner"] } });
      },
    };
  }

  it("creates in the cloud by default, with a link; the app's body has no say", async () => {
    const c = cloud();
    const res = (await routeActor(app, req("POST", "/actors/Board", { placement: "local" }), c))!;
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: "cloud-Board-new",
      name: "Board",
      role: "owner",
      host: "cloud",
      url: "https://appos.test/a/app/cloud-Board-new",
    });
    expect(c.calls).toEqual(["POST /actors/Board"]);
  });

  it("passes cloud actors through, and an actor on a host it isn't signed in to is no-host", async () => {
    const c = cloud();
    expect(await routeActor(app, req("POST", "/actor/cloud-Board-c1/_rpc", { method: "x" }), c)).toBeUndefined();
    expect(await routeActor(app, req("GET", "/instance/Notes/_info"), c)).toBeUndefined();
    const lost = (await routeActor(app, req("GET", "/actor/home.example.com-Board-h1/_info"), c))!;
    expect(lost.status).toBe(503);
    expect(((await lost.json()) as { error: string }).error).toBe("no-host");
  });

  it("many hosts: new actors on the default, each id to its own host, one list over all", async () => {
    const home = host("home.example.com");
    const work = host("work.example.com");
    const offs = [registerActorHost(home), registerActorHost(work)];
    try {
      const c = cloud();
      setDefaultActorHost("work.example.com");
      const made = (await routeActor(app, req("POST", "/actors/Board"), c))!;
      expect(await made.json()).toMatchObject({ id: "work.example.com-Board-h1", host: "work.example.com" });
      setDefaultActorHost("home.example.com");
      expect(await (await routeActor(app, req("POST", "/actors/Board"), cloud(false)))!.json()).toMatchObject({ host: "home.example.com" });
      // A default that isn't registered (removed) means the cloud.
      setDefaultActorHost("gone.example.com");
      expect(await (await routeActor(app, req("POST", "/actors/Board"), c))!.json()).toMatchObject({ host: "cloud" });
      const res = (await routeActor(app, req("POST", "/actor/home.example.com-Board-h1/_rpc?x=1", { method: "identity" }), c))!;
      expect(await res.json()).toEqual({ result: { user: "me", roles: ["owner"] } });
      await routeActor(app, req("GET", "/actor/work.example.com-Board-h1/_info"), c);
      expect(home.seen).toEqual(["POST h1 /_rpc?x=1"]);
      expect(work.seen).toEqual(["GET h1 /_info"]);
      const list = (await (await routeActor(app, req("GET", "/actors"), c))!.json()) as { actors: { id: string; url: string }[] };
      expect(list.actors.map((a) => a.id)).toEqual(["cloud-Board-c1", "home.example.com-Board-h1", "work.example.com-Board-h1"]);
      expect(list.actors[1].url).toBe("https://appos.test/a/app/home.example.com-Board-h1");
      // Signed out of the cloud, the other hosts still list.
      const out = (await (await routeActor(app, req("GET", "/actors"), cloud(false)))!.json()) as { actors: { id: string }[] };
      expect(out.actors.map((a) => a.id)).toEqual(["home.example.com-Board-h1", "work.example.com-Board-h1"]);
    } finally {
      setDefaultActorHost(undefined);
      for (const off of offs) off();
    }
  });

  it("an app that declares no actors lists none in the cloud, only its hosts' (never asks the cloud)", async () => {
    const c = cloud(true, false);
    const empty = (await routeActor(app, req("GET", "/actors"), c))!;
    expect(await empty.json()).toEqual({ actors: [] });
    expect((await (await routeActor(app, req("GET", "/actors"), cloud(false, false)))!.json())).toEqual({ actors: [] });
    const off = registerActorHost(host("home.example.com"));
    try {
      const list = (await (await routeActor(app, req("GET", "/actors"), c))!.json()) as { actors: { id: string }[] };
      expect(list.actors.map((a) => a.id)).toEqual(["home.example.com-Board-h1"]);
    } finally {
      off();
    }
    expect(c.calls).toEqual([]);
  });

  it("takes an id the app percent-encoded (a host with a port)", async () => {
    const local = host("localhost:8787");
    const off = registerActorHost(local);
    try {
      const res = (await routeActor(app, req("GET", `/actor/${encodeURIComponent("localhost:8787-Board-h1")}/api/x?y=1`), cloud()))!;
      expect(res.status).toBe(200);
      expect(local.seen).toEqual(["GET h1 /api/x?y=1"]);
      expect((await routeActor(app, req("GET", "/actor/%E0%A4%A/_info"), cloud()))!.status).toBe(404);
    } finally {
      off();
    }
  });

  it("refuses to register the cloud's name or odd ids", () => {
    expect(() => registerActorHost(host("cloud"))).toThrow();
    expect(() => registerActorHost(host("Home.example.com"))).toThrow();
    expect(() => registerActorHost(host("a_b"))).toThrow();
  });
});
