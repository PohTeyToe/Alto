// More room for files (docs/backend.md, "More room for files"): a LiveWorker's blobs have a room (1 GB; here 32 MB,
// APPOS_TEST_BLOB_BYTES, so the suite can fill it). An app that declares appos.storage asks with
// appos.requestStorage(bytes); appOS, not the app, asks the file's owner; the grant is the shell's _storage call on the
// LiveWorker, within the most the cloud gives one (20 GB). Taking it back deletes nothing: puts fail `full`.
import { expect, test, type Page } from "@playwright/test";
import { clickApp, dropFile, signInToCloud } from "../e2e/helpers";
import { makeApp, newSigner, probePage } from "./apps";
import { Cli, Frame, Shell } from "./client";

const uniq = () => Math.random().toString(36).slice(2, 10);
const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const MB = 1024 * 1024;
const BASE = 32 * MB;
const MOST = 20 * 1024 ** 3;

/** Puts `n` parts of 1 MB under `key` (the first replaces); the last answer's status and error code. */
async function fill(frame: Frame, liveWorker: string, key: string, n: number) {
  let last = { status: 200, error: "" };
  for (let i = 0; i < n && last.status === 200; i++) {
    const res = await frame.fetch(`${liveWorker}/blob/${key}${i ? "?append=1" : ""}`, { method: "PUT", body: new Uint8Array(MB).fill(i) as BodyInit });
    last = { status: res.status, error: res.ok ? "" : ((await res.json()) as { error: string }).error };
  }
  return last;
}
const putOne = async (frame: Frame, liveWorker: string, key: string) => {
  const res = await frame.fetch(`${liveWorker}/blob/${key}`, { method: "PUT", body: new Uint8Array(1) as BodyInit });
  return res.ok ? "ok" : ((await res.json()) as { error: string }).error;
};

test("the owner gives a file more room within the cloud's most; its blobs use it; taking it back deletes nothing", async () => {
  test.setTimeout(120_000);
  const app = await makeApp({ signer: await newSigner(), version: "1.0.0", appos: { storage: true } });
  const sub = `owner-${uniq()}`;
  const owner = await Frame.open(await Shell.as(sub), app, "1.0.0");
  const liveWorker = await owner.liveWorker();
  expect((await owner.json(`${liveWorker}/_info`)).body.storage).toEqual({ bytes: BASE, blobs: 10_000, most: MOST });

  // Full at its room.
  expect(await fill(owner, liveWorker, "a", 32)).toEqual({ status: 200, error: "" });
  expect(await putOne(owner, liveWorker, "b")).toBe("full");

  // Only its owner gives room, never their CLI (an agent on their account), and never past the cloud's most.
  const bob = `bob-${uniq()}`;
  expect((await owner.json(`${liveWorker}/_members`, post({ user: bob, role: "editor" }))).status).toBe(200);
  const editor = await Frame.open(await Shell.as(bob), app, "1.0.0");
  expect((await editor.json(`${liveWorker}/_storage`, post({ bytes: 2 * BASE }))).body.error).toBe("forbidden");
  const cli = await Cli.as(sub, app.did);
  expect((await cli.json(`${liveWorker}/_storage`, post({ bytes: 2 * BASE }))).body.error).toBe("forbidden");
  expect((await owner.json(`${liveWorker}/_storage`, post({ bytes: "lots" }))).status).toBe(400);
  const over = await owner.json(`${liveWorker}/_storage`, post({ bytes: MOST + 1 }));
  expect([over.status, over.body.error, over.body.most]).toEqual([409, "host-limit", MOST]);
  expect(await putOne(owner, liveWorker, "b")).toBe("full");

  // Given: the LiveWorker's blobs have it at once, and the listing says so (App info shows it).
  const given = await owner.json(`${liveWorker}/_storage`, post({ bytes: 2 * BASE }));
  expect(given.body.storage).toEqual({ bytes: 2 * BASE, blobs: 20_000, most: MOST });
  expect((await owner.json(`${liveWorker}/_info`)).body.storage).toEqual(given.body.storage);
  expect(((await owner.json("/actors")).body.actors as { id: string; storage?: number }[]).find((a) => liveWorker.endsWith(a.id))?.storage).toBe(2 * BASE);
  expect(await fill(owner, liveWorker, "c", 8)).toEqual({ status: 200, error: "" });

  // Taken back: nothing is deleted and everything reads back; new puts are full until the app deletes enough.
  expect((await owner.json(`${liveWorker}/_storage`, post({ bytes: 0 }))).body.storage).toEqual({ bytes: BASE, blobs: 10_000, most: MOST });
  expect(((await owner.json("/actors")).body.actors as { id: string; storage?: number }[]).find((a) => liveWorker.endsWith(a.id))?.storage).toBeUndefined();
  expect((await (await owner.fetch(`${liveWorker}/blobs`)).json()).map((b: { key: string }) => b.key)).toEqual(["a", "c"]);
  // A page at a time: the last blob of one is the cursor for the next.
  const page = (await (await owner.fetch(`${liveWorker}/blobs?limit=1`)).json()) as { key: string }[];
  expect(page.map((b) => b.key)).toEqual(["a"]);
  const next = (await (await owner.fetch(`${liveWorker}/blobs?limit=1&after=${encodeURIComponent(JSON.stringify(page[0]))}`)).json()) as { key: string }[];
  expect(next.map((b) => b.key)).toEqual(["c"]);
  const c = await owner.fetch(`${liveWorker}/blob/c`);
  expect([c.status, (await c.arrayBuffer()).byteLength]).toEqual([200, 8 * MB]);
  expect(await putOne(owner, liveWorker, "b")).toBe("full");
  expect(await (await owner.fetch(`${liveWorker}/blob/a`, { method: "DELETE" })).json()).toEqual({ deleted: true });
  expect(await putOne(owner, liveWorker, "b")).toBe("ok");
});

test("a build without appos.storage can't be given more room; its owner can still take room back", async () => {
  const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
  const owner = await Frame.open(await Shell.as(`owner-${uniq()}`), app, "1.0.0");
  const liveWorker = await owner.liveWorker();
  const more = await owner.json(`${liveWorker}/_storage`, post({ bytes: 2 * BASE }));
  expect([more.status, more.body.error]).toEqual([409, "not-declared"]);
  expect((await owner.json(`${liveWorker}/_storage`, post({ bytes: 0 }))).body.storage).toMatchObject({ bytes: BASE });
});

/** appos.requestStorage(bytes) from inside the app's own page, as appos-client sends it. */
async function askStorage(page: Page, id: string, bytes: number) {
  const frame = await probePage(page);
  return frame.evaluate(
    ([id, bytes]) =>
      new Promise<Record<string, unknown>>((resolve) => {
        addEventListener("message", (e) => {
          const d = e.data as { type?: string; id?: string };
          if (d?.type === "appos:storage:reply" && d.id === id) resolve(e.data as Record<string, unknown>);
        });
        parent.postMessage({ type: "appos:storage", id, bytes }, "*");
      }),
    [id, bytes] as const,
  );
}

test("appOS asks the owner for more room with the app's name and the amount; Don't allow keeps it; App info takes it back", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(120_000);
  const me = `simon-${uniq()}`;
  const app = await makeApp({ signer: await newSigner(), version: "1.0.0", name: "Traces", appos: { storage: true } });
  await signInToCloud(page, me);
  await dropFile(page, "Traces.swbn", app.swbn);
  await expect(page.getByText("Added Traces")).toBeVisible();
  await clickApp(page, "Traces");
  await probePage(page);
  const mine = await Frame.open(await Shell.as(me), app, "1.0.0");
  let id = "";
  await expect.poll(async () => ((id = ((await mine.json("/actors")).body.actors as { id: string }[])[0]?.id ?? ""), id)).not.toBe("");

  // Room enough already: no prompt.
  expect(await askStorage(page, "s-0", BASE)).toMatchObject({ allowed: true, bytes: BASE });
  // More than the cloud gives: refused before anyone is asked, with its most.
  expect(await askStorage(page, "s-1", MOST + 1)).toMatchObject({ error: "host-limit", most: MOST });

  const prompt = page.getByRole("dialog", { name: "Let Traces keep up to 2 GB of files in Traces?" });
  let reply = askStorage(page, "s-2", 2 * 1024 ** 3);
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText("It has room for 32 MB now.");
  if (process.env.APPOS_SHOTS) await page.screenshot({ path: `${process.env.APPOS_SHOTS}/storage-prompt.png` });
  await prompt.getByRole("button", { name: "Don't allow" }).click();
  expect(await reply).toMatchObject({ allowed: false, bytes: BASE });
  expect((await mine.json(`/actor/${id}/_info`)).body.storage.bytes).toBe(BASE);

  reply = askStorage(page, "s-3", 2 * 1024 ** 3);
  await prompt.getByRole("button", { name: "Allow", exact: true }).click();
  expect(await reply).toMatchObject({ allowed: true, bytes: 2 * 1024 ** 3 });
  expect((await mine.json(`/actor/${id}/_info`)).body.storage.bytes).toBe(2 * 1024 ** 3);

  await page.goto("/");
  await clickApp(page, "Traces", { button: "right" });
  await page.getByRole("menuitem", { name: "App info" }).click();
  const info = page.getByRole("dialog", { name: "Traces" });
  await expect(info.getByRole("list", { name: "Traces files" })).toContainText("Room for 2 GB of files");
  if (process.env.APPOS_SHOTS) await page.screenshot({ path: `${process.env.APPOS_SHOTS}/storage-app-info.png` });
  await info.getByRole("button", { name: /^Take back .*'s extra room$/ }).click();
  await expect(info.getByRole("list", { name: "Traces files" })).not.toContainText("Room for");
  expect((await mine.json(`/actor/${id}/_info`)).body.storage.bytes).toBe(BASE);
});
