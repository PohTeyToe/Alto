import { expect, test, type Frame, type Page } from "@playwright/test";
import { packFiles } from "../../src/lib/pack";
import { didKeyFor } from "../../src/lib/swbn/identity";
import { signBundle, webCryptoSigner, type Signer } from "../../src/lib/swbn/integrity";
import { ACTIVE_FRAME, activeTab, appFrame, installByDrop, openApp } from "./helpers";

// appos.install(bundle) from a real app frame, in Chromium and WebKit: every signal the asking frame gets (the answer,
// its timing, blur and focus, resize, visibility) for a new install, an update, and a release that isn't newer, which
// the person only closes. Until the person answers, the three look alike to the frame; after a no, or after the notice
// is closed, too. What the frame hears must not say whether the app is installed (src/lib/app-install.ts).

const NAME = "Signals target";
/** Big enough that hashing it takes a few milliseconds, as a bundle an app picks to time the prompt could. */
const PAD = 8 * 1024 * 1024;

async function newSigner(): Promise<Signer> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return webCryptoSigner(pair.privateKey, raw);
}

/** The target app at build `n`, padded to `PAD` bytes, signed for its did:key. */
async function target(signer: Signer, n: number): Promise<Uint8Array> {
  const pad = new Uint8Array(PAD);
  for (let i = 0; i < PAD; i += 65536) crypto.getRandomValues(pad.subarray(i, i + 65536));
  const wbn = packFiles([
    { path: "/index.html", body: `<!doctype html><link rel="manifest" href="/manifest.json"><title>${NAME}</title><p>Build ${n}</p>` },
    { path: "/manifest.json", body: JSON.stringify({ name: NAME, version: `1.${n}`, appos: { build: n } }) },
    { path: "/pad.bin", body: pad },
  ]);
  return signBundle(wbn, didKeyFor(signer.key.raw), [signer]);
}

interface Seen {
  type: string;
  at: number;
  visibility: string;
  size: string;
}
interface Asked {
  /** What the frame saw from its request until the person answered, and after. */
  before: Seen[];
  after: Seen[];
  /** The reply, without its id. */
  reply: Record<string, unknown>;
  /** Milliseconds from the request to the blur the prompt's opening gives the frame. */
  blurAt: number;
  /** The frame's size when it asked. */
  size: string;
}

/** The asking app's frame (Todo's), focused, with its signals recorded from now on. */
async function askingFrame(page: Page): Promise<Frame> {
  const frame = (await (await page.locator(ACTIVE_FRAME).elementHandle())!.contentFrame())!;
  await appFrame(page).locator("body").click({ position: { x: 5, y: 5 } });
  await expect.poll(() => frame.evaluate(() => document.hasFocus())).toBe(true);
  await frame.evaluate(() => {
    const w = window as unknown as { seen: Seen[]; t0: number };
    if (w.seen) return;
    w.seen = [];
    w.t0 = performance.now();
    const note = (type: string) => w.seen.push({ type, at: performance.now() - w.t0, visibility: document.visibilityState, size: `${innerWidth}x${innerHeight}` });
    for (const type of ["blur", "focus", "resize", "pagehide", "pageshow"]) addEventListener(type, () => note(type));
    document.addEventListener("visibilitychange", () => note("visibilitychange"));
  });
  return frame;
}

/** Hands `bytes` to appOS as appos.install does from the frame, then answers the prompt with `button`. */
async function ask(page: Page, bytes: Uint8Array, button: string, title: RegExp): Promise<Asked> {
  const frame = await askingFrame(page);
  const size = await frame.evaluate(() => `${innerWidth}x${innerHeight}`);
  await frame.evaluate((b64) => {
    const w = window as unknown as { seen: Seen[]; t0: number; reply?: Record<string, unknown>; sent: number };
    const bin = atob(b64);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    w.seen = [];
    w.reply = undefined;
    const id = `signals-${Math.random()}`;
    addEventListener("message", function on(e) {
      if (e.source !== parent || e.data?.type !== "appos:install:reply" || e.data.id !== id) return;
      removeEventListener("message", on);
      const { id: _, ...reply } = e.data;
      w.seen.push({ type: "reply", at: performance.now() - w.t0, visibility: document.visibilityState, size: `${innerWidth}x${innerHeight}` });
      w.reply = reply;
    });
    w.t0 = performance.now();
    parent.postMessage({ type: "appos:install", id, bundle: data.buffer }, "*", [data.buffer]);
  }, Buffer.from(bytes).toString("base64"));
  const prompt = page.getByTestId("install-prompt");
  await expect(prompt.getByRole("heading")).toHaveText(title);
  // Long enough for anything the prompt's opening sends the frame to arrive.
  await page.waitForTimeout(300);
  const before = await frame.evaluate(() => (window as unknown as { seen: Seen[] }).seen.splice(0));
  await prompt.getByRole("button", { name: button, exact: true }).click();
  await expect.poll(() => frame.evaluate(() => (window as unknown as { reply?: unknown }).reply !== undefined)).toBe(true);
  await page.waitForTimeout(300);
  const { after, reply } = await frame.evaluate(() => {
    const w = window as unknown as { seen: Seen[]; reply: Record<string, unknown> };
    return { after: w.seen.splice(0), reply: w.reply };
  });
  const blur = before.find((s) => s.type === "blur");
  return { before, after, reply, blurAt: blur ? blur.at : NaN, size };
}

/** The signals without their times. */
const kinds = (seen: Seen[]) => seen.map(({ type, visibility, size }) => ({ type, visibility, size }));

/** Back to Todo's tab after an install opened the new app in its own. */
async function backToTodo(page: Page) {
  await page.locator(".app-tabs .app-tab", { hasText: "Todo" }).click();
  await expect(activeTab(page)).toContainText("Todo");
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();
}

test("an app asking to install can't tell a new install, an update and a release that isn't newer apart until the person answers, nor a closed notice from a no", async ({ page }, info) => {
  test.setTimeout(90_000);
  const signer = await newSigner();
  const [b1, b2] = [await target(signer, 1), await target(signer, 2)];

  await page.goto("/");
  await installByDrop(page);
  await openApp(page, "Todo");
  await expect(appFrame(page).getByText("Drop a bundle into appOS")).toBeVisible();

  // Not installed: a no, then a yes.
  const newNo = await ask(page, b1, "Cancel", new RegExp(`^Install ${NAME} from Todo\\?$`));
  const newYes = await ask(page, b1, "Install and open", new RegExp(`^Install ${NAME} from Todo\\?$`));
  await backToTodo(page);
  // Installed at build 1: build 2 is an update; a no, then a yes.
  const updateNo = await ask(page, b2, "Cancel", new RegExp(`^Update ${NAME} to 1\\.2 \\(2\\), from Todo\\?$`));
  const updateYes = await ask(page, b2, "Update and open", new RegExp(`^Update ${NAME} to 1\\.2 \\(2\\), from Todo\\?$`));
  await backToTodo(page);
  // Installed at build 2: build 1 isn't newer; the person closes the notice.
  const current = await ask(page, b1, "OK", new RegExp(`^${NAME} is already on 1\\.1 \\(1\\) or newer$`));

  const all = { newNo, newYes, updateNo, updateYes, current };
  const record = Object.entries(all).map(([k, a]) => `${k}: blur at ${a.blurAt.toFixed(1)} ms; before ${JSON.stringify(kinds(a.before))}; after ${JSON.stringify(kinds(a.after))}; ${JSON.stringify(a.reply)}`);
  info.annotations.push({ type: "signals", description: record.join("\n") });
  console.log(`signals (${info.project.name}):\n${record.join("\n")}`);

  // Until the person answers, each gives the frame its blur as the prompt opens, and nothing else: no reply, no
  // resize, no change of visibility.
  for (const a of Object.values(all)) expect(kinds(a.before)).toEqual([{ type: "blur", visibility: "visible", size: a.size }]);
  // A no and a closed notice: the same reply and nothing else (focus stays in appOS, where the prompt was).
  const declined = { error: "declined", message: `${NAME} wasn't installed.`, type: "appos:install:reply" };
  for (const a of [newNo, updateNo, current]) {
    expect(a.reply).toEqual(declined);
    expect(kinds(a.after)).toEqual([{ type: "reply", visibility: "visible", size: a.size }]);
  }
  // A yes installs, and the app it installed opens: beside the asking app on a wide screen, which narrows its frame.
  for (const a of [newYes, updateYes]) expect(a.reply).toMatchObject({ type: "appos:install:reply", app: { name: NAME } });
});
