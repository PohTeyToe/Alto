// The shell's actor hosts (01-spec/08-web-actors.md). An app asks for an
// actor; the shell decides where it runs and routes every request to it.
//
// Requests arrive on the backend handle (src/lib/backend.ts) as paths:
//   GET  /actors              the user's actors on every host
//   POST /actors/<Name>       a new actor; body { placement? }
//   *    /actor/<id>/<rest>   one actor, on the host its id names
// The cloud host is the appOS cloud (Durable Objects, cloud/worker.ts).
// Other hosts (one on this device, a peer) plug in with registerActorHost.
import { choosePlacement, parseActorId, type ActorRef, type Role } from "./model";

export interface ActorEntry {
  id: string;
  name: string;
  role: Role;
  /** A link that opens the app on this actor, for people who hold a role. */
  url?: string;
}

/** A request to one actor, as the handle carries it. */
export interface ActorHostRequest {
  method: string;
  /** Below the actor: "/_rpc", "/_info", "/live". */
  path: string;
  headers: Headers;
  body?: ArrayBuffer;
  signal?: AbortSignal;
}

/** The app on the other end of the handle. */
export interface HostedApp {
  did: string;
  /** Its signed bundle (.swbn), for hosts that run its actor code from it. */
  bundle?: ArrayBuffer;
}

/**
 * A place actors run other than the appOS cloud: this device, a peer. It
 * gives each request the same claims the cloud does ({ app, user, roles }),
 * and runs the app's actor class unchanged.
 */
export interface ActorHost {
  /** Its actors' id prefix, like "local". Lowercase letters; never "cloud". */
  readonly id: string;
  /** Whether it can run this app's actors now. */
  available(app: HostedApp): Promise<boolean>;
  create(app: HostedApp, name: string): Promise<{ id: string }>;
  list(app: HostedApp): Promise<ActorEntry[]>;
  fetch(app: HostedApp, ref: ActorRef, req: ActorHostRequest): Promise<Response>;
}

const hosts = new Map<string, ActorHost>();

/** Adds a host; returns its removal. */
export function registerActorHost(host: ActorHost): () => void {
  if (!/^[a-z]{1,16}$/.test(host.id) || host.id === "cloud") throw new Error(`"${host.id}" can't name an actor host.`);
  hosts.set(host.id, host);
  return () => {
    if (hosts.get(host.id) === host) hosts.delete(host.id);
  };
}

export function actorHosts(): ActorHost[] {
  return [...hosts.values()];
}

/** How the router reaches the appOS cloud for this app. */
export interface CloudSide {
  /** The handle path under /api/cloud/app/v1, as the cloud worker reads it. */
  fetch(path: string, init: { method: string; headers?: Headers; body?: ArrayBuffer; signal?: AbortSignal }): Promise<Response>;
  signedIn(): Promise<boolean>;
  /** The link that opens the app on an actor. */
  link(id: string): Promise<string>;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function firstAvailable(app: HostedApp): Promise<ActorHost | undefined> {
  for (const h of hosts.values()) if (await h.available(app).catch(() => false)) return h;
  return undefined;
}

async function withLinks(entries: ActorEntry[], cloud: CloudSide): Promise<ActorEntry[]> {
  return Promise.all(entries.map(async (e) => ({ ...e, url: e.url ?? (await cloud.link(e.id)) })));
}

/**
 * Routes an actor request: a Response, or undefined when it goes to the
 * cloud as it is (an actor in the cloud, or any non-actor path).
 */
export async function routeActor(app: HostedApp, req: ActorHostRequest, cloud: CloudSide): Promise<Response | undefined> {
  const pathname = req.path.split("?")[0];
  if (pathname === "/actors" && req.method === "GET") {
    const signedIn = await cloud.signedIn();
    const local = await Promise.all(
      actorHosts().map(async (h) => ((await h.available(app).catch(() => false)) ? h.list(app).catch(() => []) : [])),
    );
    // Signed out with nothing local: the cloud's own answer (signed-out).
    if (!signedIn && local.length === 0) return undefined;
    let remote: ActorEntry[] = [];
    if (signedIn) {
      const res = await cloud.fetch("/actors", { method: "GET", signal: req.signal });
      if (!res.ok) return res;
      remote = ((await res.json()) as { actors: ActorEntry[] }).actors;
    }
    return json({ actors: await withLinks([...remote, ...local.flat()], cloud) });
  }

  const create = /^\/actors\/([A-Z][A-Za-z0-9_]{0,63})$/.exec(pathname);
  if (create && req.method === "POST") {
    const name = create[1];
    let body: { placement?: unknown } = {};
    try {
      body = req.body?.byteLength ? (JSON.parse(new TextDecoder().decode(req.body)) as typeof body) ?? {} : {};
    } catch {
      return json({ error: "bad-request", message: "Send { placement? } as JSON." }, 400);
    }
    const local = await firstAvailable(app);
    const placed = choosePlacement(body.placement, { cloud: await cloud.signedIn(), local: local !== undefined });
    if ("error" in placed) return json({ error: placed.error, message: placed.message }, placed.error === "bad-placement" ? 400 : 409);
    if (placed.host === "local") {
      let id: string;
      try {
        ({ id } = await local!.create(app, name));
      } catch (e) {
        // A host's refusal ({ code, status }) or no answer at all.
        const { code, status } = e as { code?: unknown; status?: unknown };
        const message = e instanceof Error ? e.message : String(e);
        return typeof code === "string" && typeof status === "number" && status >= 400 && status < 600
          ? json({ error: code, message }, status)
          : json({ error: "no-host", message: `The local host didn't answer: ${message}` }, 503);
      }
      return json({ id, name, role: "owner", placement: "local", url: await cloud.link(id) }, 201);
    }
    const res = await cloud.fetch(`/actors/${name}`, { method: "POST", headers: req.headers, signal: req.signal });
    if (!res.ok) return res;
    const made = (await res.json()) as { id: string; name: string; role: Role };
    return json({ ...made, placement: "cloud", url: await cloud.link(made.id) }, 201);
  }

  const one = /^\/actor\/([^/?]+)(\/.*)?$/.exec(pathname);
  if (one) {
    const ref = parseActorId(one[1]);
    if (!ref) return json({ error: "bad-actor", message: "Not an actor id." }, 404);
    if (ref.host === "cloud") return undefined;
    const host = hosts.get(ref.host);
    if (!host || !(await host.available(app).catch(() => false))) {
      return json({ error: "no-host", message: `This device can't reach the host of ${one[1]}.` }, 503);
    }
    const rest = req.path.slice(`/actor/${one[1]}`.length) || "/";
    return host.fetch(app, ref, { ...req, path: rest });
  }
  return undefined;
}
