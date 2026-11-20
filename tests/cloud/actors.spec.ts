// Web actors in the cloud, through the real stack under wrangler dev
// (01-spec/08-web-actors.md): an app declared with appos.actors creates an
// actor, opens it, and its class reads platform-issued claims.
import { expect, test } from "@playwright/test";
import { makeApp, newSigner } from "./apps";
import { Frame, Shell } from "./client";

const uniq = () => Math.random().toString(36).slice(2, 10);

test("create an actor in the cloud, open it, and read claims; grants and invites set roles", async () => {
  const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
  const [a, b, c, d] = [`alice-${uniq()}`, `bob-${uniq()}`, `carol-${uniq()}`, `dave-${uniq()}`];
  const alice = await Frame.open(await Shell.as(a), app, "1.0.0");
  const bob = await Frame.open(await Shell.as(b), app, "1.0.0");
  const carol = await Frame.open(await Shell.as(c), app, "1.0.0");
  const dave = await Frame.open(await Shell.as(d), app, "1.0.0");

  // Create: the cloud names it; the creator owns it.
  const made = await alice.json("/actors/Probe", { method: "POST", body: "{}" });
  expect(made.status).toBe(201);
  const id = made.body.id as string;
  expect(id).toMatch(/^cloud-Probe-[A-Za-z0-9_-]{22}$/);
  expect(made.body.role).toBe("owner");
  expect((await alice.json("/actors/Nope", { method: "POST" })).body.error).toBe("no-class");

  // Open: RPC and fetch both carry { app, user, roles }.
  const base = `/actor/${id}`;
  expect((await alice.rpc(base, "identity")).result).toEqual({ app: app.did, user: a, roles: ["owner"] });
  expect((await alice.json(`${base}/claims`)).body).toEqual({ app: app.did, user: a, roles: ["owner"] });
  expect((await alice.json(`${base}/_info`)).body).toMatchObject({ id, isOwner: true, roles: ["owner"] });

  // Nobody else gets in until the owner grants a role.
  expect((await bob.rpc(base, "identity")).error).toBe("not-member");
  expect((await bob.json(`${base}/_members`, { method: "POST", body: JSON.stringify({ user: c, role: "editor" }) })).status).toBe(403);
  const granted = await alice.json(`${base}/_members`, { method: "POST", body: JSON.stringify({ user: b, role: "viewer" }) });
  expect(granted.body).toEqual({ owner: a, members: [b], roles: { [b]: "viewer" } });
  expect((await bob.rpc(base, "identity")).result).toEqual({ app: app.did, user: b, roles: ["viewer"] });
  expect((await bob.json(`${base}/claims`)).body.roles).toEqual(["viewer"]);
  expect((await alice.json(`${base}/_members`, { method: "POST", body: JSON.stringify({ user: b, role: "owner" }) })).body.error).toBe("bad-role");

  // Invites name their role; viewers can't hand out editor links.
  expect((await bob.json(`${base}/_invite?role=editor`)).status).toBe(403);
  const viewerKey = (await bob.json(`${base}/_invite?role=viewer`)).body.key as string;
  const editorKey = (await alice.json(`${base}/_invite?role=editor`)).body.key as string;
  expect(viewerKey).not.toBe(editorKey);
  expect((await carol.json(`${base}/_join`, { method: "POST", body: JSON.stringify({ key: viewerKey }) })).body).toEqual({ joined: true, role: "viewer" });
  expect((await dave.json(`${base}/_join`, { method: "POST", body: JSON.stringify({ key: editorKey }) })).body).toEqual({ joined: true, role: "editor" });
  expect((await dave.rpc<{ roles: string[] }>(base, "identity")).result?.roles).toEqual(["editor"]);

  // list(): every actor the user owns or holds a role in.
  expect((await alice.json("/actors")).body.actors).toEqual([{ id, name: "Probe", role: "owner" }]);
  expect((await bob.json("/actors")).body.actors).toEqual([{ id, name: "Probe", role: "viewer" }]);
  expect((await dave.json("/actors")).body.actors).toEqual([{ id, name: "Probe", role: "editor" }]);

  // Revoke.
  await alice.json(`${base}/_members`, { method: "DELETE", body: JSON.stringify({ user: b }) });
  expect((await bob.rpc(base, "identity")).error).toBe("not-member");
  expect((await bob.json("/actors")).body.actors).toEqual([]);

  // Only cloud ids reach the cloud.
  expect((await alice.json(`/actor/home.example.com-Probe-x/_info`)).status).toBe(404);
});

test("?home: the user's home file of the app, made once and the same one after; list() marks it", async () => {
  const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
  const [a, b] = [`alice-${uniq()}`, `bob-${uniq()}`];
  const alice = await Frame.open(await Shell.as(a), app, "1.0.0");
  const bob = await Frame.open(await Shell.as(b), app, "1.0.0");
  const other = await alice.json("/actors/Probe", { method: "POST" });
  const first = await alice.json("/actors/Probe?home", { method: "POST" });
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({ name: "Probe", role: "owner", home: true });
  const again = await alice.json("/actors/Probe?home", { method: "POST" });
  expect(again.status).toBe(200);
  expect(again.body.id).toBe(first.body.id);
  const list = (await alice.json("/actors")).body.actors as { id: string; home?: boolean }[];
  expect(list.filter((x) => x.home).map((x) => x.id)).toEqual([first.body.id]);
  expect(list.find((x) => x.id === other.body.id)?.home).toBeUndefined();
  // Each user has their own.
  const theirs = await bob.json("/actors/Probe?home", { method: "POST" });
  expect(theirs.status).toBe(201);
  expect(theirs.body.id).not.toBe(first.body.id);
});
