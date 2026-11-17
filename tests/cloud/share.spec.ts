// Shared canvas frames (cloud/share.ts) through the dashboard worker: who
// may create, connect and stop a share, and that view-only guests' edits
// never reach the owner. No browser: WebSockets from Node.
import { expect, test } from "@playwright/test";
import { DASHBOARD } from "./apps";
import { Shell, auiToken } from "./client";
import { KEY_PROTOCOL, SHARE_PROTOCOL, type RoomMessage } from "../../src/share/protocol";

const WS = DASHBOARD.replace(/^http/, "ws");

async function create(shell: Shell, access: "read" | "write" = "read") {
  const res = await shell.fetch("/api/cloud/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ access }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { id: string; key: string; access: string };
}

/** A socket and the messages it got. Rejects if the room refuses it. */
async function connect(id: string, key: string, opts: { role?: "owner" | "guest"; as?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { origin: opts.origin ?? DASHBOARD };
  if (opts.as) headers.cookie = `aui-appos-test.at=${await auiToken(opts.as)}`;
  const ws = new WebSocket(`${WS}/api/cloud/share/${id}/connect?role=${opts.role ?? "guest"}`, {
    protocols: [SHARE_PROTOCOL, KEY_PROTOCOL + key],
    headers,
  } as never);
  const got: RoomMessage[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data))));
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("refused")));
  });
  const next = async (t: RoomMessage["t"]) => {
    await expect.poll(() => got.some((m) => m.t === t), { timeout: 5000 }).toBe(true);
    return got.find((m) => m.t === t)!;
  };
  return { ws, got, next, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}

const settle = () => new Promise((r) => setTimeout(r, 400));

test("creating a share needs a sign-in", async () => {
  const res = await Shell.anonymous().fetch("/api/cloud/share", { method: "POST", body: "{}" });
  expect(res.status).toBe(401);
});

test("the key, the owner and the origin are checked before a socket opens", async () => {
  const s = await create(await Shell.as("alice"));
  await expect(connect(s.id, "x".repeat(43))).rejects.toThrow();
  await expect(connect(s.id, s.key, { role: "owner", as: "bob" })).rejects.toThrow();
  await expect(connect(s.id, s.key, { role: "owner" })).rejects.toThrow();
  await expect(connect(s.id, s.key, { origin: "https://evil.example" })).rejects.toThrow();
  const owner = await connect(s.id, s.key, { role: "owner", as: "alice" });
  expect(((await owner.next("welcome")) as { you: { role: string } }).you.role).toBe("owner");
  owner.ws.close();
});

test("view-only guests point but can't edit; write access forwards edits to the owner", async () => {
  const s = await create(await Shell.as("alice"), "read");
  const owner = await connect(s.id, s.key, { role: "owner", as: "alice" });
  const guest = await connect(s.id, s.key);
  await guest.next("welcome");
  await owner.next("joined");

  const op = { t: "op", op: { k: "window.focus", id: "terminal-1" } };
  guest.send({ t: "cursor", x: 10, y: 20 });
  guest.send(op);
  expect(((await guest.next("error")) as { code: string }).code).toBe("read-only");
  await expect.poll(() => owner.got.some((m) => m.t === "cursor")).toBe(true);
  await settle();
  expect(owner.got.some((m) => m.t === "op")).toBe(false);

  // A guest can't speak for the owner either.
  guest.send({ t: "access", access: "write" });
  guest.send({ t: "scene", scene: { frame: {}, notes: [], windows: [] } });
  await settle();
  expect(guest.got.some((m) => m.t === "access")).toBe(false);

  owner.send({ t: "access", access: "write" });
  await guest.next("access");
  guest.send(op);
  const fwd = (await owner.next("op")) as { op: unknown };
  expect(fwd.op).toEqual(op.op);

  // Owner's scene reaches guests.
  owner.send({ t: "scene", scene: { frame: { id: "f", x: 0, y: 0, w: 10, h: 10 }, notes: [], windows: [], background: "plain" } });
  await guest.next("scene");
  owner.ws.close();
  guest.ws.close();
});

test("stopping ends the share for everyone", async () => {
  const alice = await Shell.as("alice");
  const s = await create(alice, "write");
  const guest = await connect(s.id, s.key);
  expect((await (await Shell.as("bob")).fetch(`/api/cloud/share/${s.id}`, { method: "DELETE" })).status).toBe(404);
  expect((await alice.fetch(`/api/cloud/share/${s.id}`, { method: "DELETE" })).status).toBe(204);
  await guest.next("ended");
  await expect(connect(s.id, s.key)).rejects.toThrow();
});
