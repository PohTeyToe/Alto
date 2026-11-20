import { expect, test, type Page } from "@playwright/test";
import { join, resolve } from "node:path";
import { dropFile, homeIcon, iconlessBundle, installByDrop, openLauncher, placeWindow, clickApp, openApps } from "./helpers";
import { mockBridge, useCanvasLayout } from "./desktop-mock";

// Notes on the canvas (src/canvas/Annotations.tsx): text, pen, rectangles
// and arrows under the windows, in world coordinates, kept in localStorage;
// plus the canvas background. Screenshots go to SCREENSHOT_DIR.
const dir = process.env.SCREENSHOT_DIR ?? "test-results/screens";
const DRAW = resolve(import.meta.dirname, "../../examples/draw.swbn");

const canvas = (page: Page) => page.getByTestId("canvas");
const world = (page: Page) => page.getByTestId("canvas-world");
const win = (page: Page, name: string) => page.locator(`.canvas-window[aria-label="${name}"]`);
const tool = (page: Page, name: string) => page.getByRole("toolbar", { name: "Annotate" }).getByRole("button", { name, exact: true });
const notes = (page: Page, type: string) => page.locator(`.canvas-notes [data-note-id].note-${type}`);

async function camera(page: Page) {
  const t = await world(page).evaluate((el) => (el as HTMLElement).style.transform);
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(t)!;
  return { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) };
}

async function settle(page: Page) {
  await expect(world(page)).not.toHaveClass(/flying/);
}

/** A screen point on bare canvas with room for a w×h shape to its lower right. */
async function bareSpot(page: Page, w = 160, h = 100, from?: { x: number; y: number }) {
  const p = await page.evaluate(
    ({ w, h, from }) => {
      const c = document.querySelector('[data-testid="canvas"]')!;
      const box = c.getBoundingClientRect();
      const bare = (x: number, y: number) => {
        const e = document.elementFromPoint(x, y);
        return e === c || !!e?.classList.contains("canvas-world");
      };
      for (let y = from?.y ?? box.top + 80; y < box.bottom - h - 80; y += 20) {
        for (let x = from?.x ?? box.left + 40; x < box.right - w - 200; x += 20) {
          const ok = [0, 0.5, 1].every((fx) => [0, 0.5, 1].every((fy) => bare(x + w * fx, y + h * fy)));
          if (ok) return { x, y };
        }
      }
      return null;
    },
    { w, h, from },
  );
  if (!p) throw new Error("no bare canvas");
  return p;
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/** A note's box in world coordinates, from the screen and the camera (read together). */
async function worldBox(page: Page, type: string) {
  return page.evaluate((type) => {
    // The ink, not the wide invisible hit stroke around it.
    const note = document.querySelector(`.canvas-notes [data-note-id].note-${type}`)!;
    const el = note.querySelector(".note-ink") ?? note;
    const b = el.getBoundingClientRect();
    const vp = document.querySelector('[data-testid="canvas"]')!.getBoundingClientRect();
    const t = (document.querySelector('[data-testid="canvas-world"]') as HTMLElement).style.transform;
    const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(t)!;
    const c = { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) };
    return { x: (b.x - vp.x - c.x) / c.z, y: (b.y - vp.y - c.y) / c.z, w: b.width / c.z, h: b.height / c.z };
  }, type);
}

async function setup(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await installByDrop(page);
  await useCanvasLayout(page);
  await settle(page);
  await openLauncher(page);
  await clickApp(page, "Todo");
  await placeWindow(page);
  await expect(win(page, "Todo").locator("iframe.app-frame.loaded")).toBeVisible({ timeout: 15_000 });
  await settle(page);
  // Room around the window.
  await canvas(page).focus();
  await page.keyboard.press("-");
  await settle(page);
}

test("notes: draw, write, sketch; they pan, zoom, persist and delete", async ({ page }) => {
  await setup(page);
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");

  // R, then drag: a rectangle, and back to Select with it selected.
  await page.keyboard.press("r");
  await expect(tool(page, "Rectangle")).toHaveAttribute("aria-pressed", "true");
  const r0 = await bareSpot(page);
  await drag(page, r0, { x: r0.x + 160, y: r0.y + 100 });
  await expect(notes(page, "rect")).toHaveCount(1);
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");

  // T, click, type (tool keys inside the text never switch tools), Escape.
  await page.keyboard.press("t");
  const t0 = await bareSpot(page, 200, 40);
  await page.mouse.click(t0.x + 4, t0.y + 20);
  const editor = page.getByTestId("note-editor");
  await expect(editor).toBeFocused();
  await page.keyboard.type("Tear pad");
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(notes(page, "text")).toHaveText("Tear pad");

  // P, a stroke.
  await canvas(page).focus();
  await page.keyboard.press("p");
  const p0 = await bareSpot(page, 140, 60);
  await page.mouse.move(p0.x, p0.y + 30);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) await page.mouse.move(p0.x + i * 10, p0.y + 30 + Math.sin(i / 2) * 20);
  await page.mouse.up();
  await expect(notes(page, "pen")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");

  // Pan and zoom: every note stays put in the world.
  const before = { rect: await worldBox(page, "rect"), text: await worldBox(page, "text"), pen: await worldBox(page, "pen") };
  const bare = await bareSpot(page, 120, 80);
  await drag(page, { x: bare.x + 60, y: bare.y + 40 }, { x: bare.x + 140, y: bare.y + 90 });
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 150);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await camera(page)).z).toBeLessThan(0.75);
  for (const type of ["rect", "text", "pen"] as const) {
    const now = await worldBox(page, type);
    expect(now.x).toBeCloseTo(before[type].x, 0);
    expect(now.y).toBeCloseTo(before[type].y, 0);
    expect(now.w).toBeCloseTo(before[type].w, 0);
  }
  // The minimap shows them.
  await expect(page.getByTestId("mini-notes").locator("> *")).toHaveCount(3);

  // Reload: they come back.
  await page.waitForTimeout(300); // the debounced write
  await page.reload();
  await expect(notes(page, "rect")).toHaveCount(1);
  await expect(notes(page, "text")).toHaveText("Tear pad");
  await expect(notes(page, "pen")).toHaveCount(1);

  // Click the rectangle's edge, Delete: gone. Cmd+Z brings it back.
  const rb = (await notes(page, "rect").locator(".note-ink").boundingBox())!;
  await page.mouse.click(rb.x + 1, rb.y + rb.height / 2);
  await expect(page.locator(".note-selection")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(notes(page, "rect")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(notes(page, "rect")).toHaveCount(1);

  // Double-click the text: edit in place.
  await notes(page, "text").dblclick();
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Desk");
  await canvas(page).click({ position: { x: 5, y: 450 } });
  await expect(notes(page, "text")).toHaveText("Desk");

  // The eraser takes the stroke.
  await page.keyboard.press("e");
  const pb = (await notes(page, "pen").locator(".note-ink").boundingBox())!;
  await drag(page, { x: pb.x - 10, y: pb.y + pb.height / 2 }, { x: pb.x + pb.width + 10, y: pb.y + pb.height / 2 }, 30);
  await expect(notes(page, "pen")).toHaveCount(0);
});

test("notes: double-click empty canvas to write; it stays, moves and edits", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);
  await settle(page);
  // An empty canvas: double-click, type, Escape.
  const at = { x: 520, y: 380 };
  await page.mouse.dblclick(at.x, at.y);
  const editor = page.getByTestId("note-editor");
  await expect(editor).toBeFocused();
  await page.keyboard.type("Hello appOS");
  await page.keyboard.press("Escape");
  const text = notes(page, "text");
  await expect(text).toHaveText("Hello appOS");
  // It sits where the double-click was.
  const tb = (await text.boundingBox())!;
  expect(Math.abs(tb.x - at.x)).toBeLessThan(12);
  expect(Math.abs(tb.y + tb.height / 2 - at.y)).toBeLessThan(16);

  // A second one, ended by a click outside.
  await page.mouse.dblclick(at.x, at.y + 200);
  await expect(editor).toBeFocused();
  await page.keyboard.type("Second");
  await page.mouse.click(at.x + 400, at.y + 300);
  await expect(text).toHaveCount(2);
  await expect(text.nth(1)).toHaveText("Second");

  // Drag it: it moves.
  const before = await worldBox(page, "text");
  await drag(page, { x: tb.x + 10, y: tb.y + tb.height / 2 }, { x: tb.x + 110, y: tb.y + tb.height / 2 + 60 });
  const z = (await camera(page)).z;
  const moved = await worldBox(page, "text");
  expect(moved.x - before.x).toBeCloseTo(100 / z, 0);
  expect(moved.y - before.y).toBeCloseTo(60 / z, 0);

  // Pan and zoom keep it in place in the world.
  await page.keyboard.down("Control");
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await camera(page)).z).toBeLessThan(z);
  const zoomed = await worldBox(page, "text");
  expect(zoomed.x).toBeCloseTo(moved.x, 0);
  expect(zoomed.y).toBeCloseTo(moved.y, 0);

  // Double-click it: edit in place.
  await text.first().dblclick();
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Edited");
  await page.keyboard.press("Escape");
  await expect(text.first()).toHaveText("Edited");

  // Reload: both come back.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(text).toHaveText(["Edited", "Second"]);
});

test("notes: text never wraps; Enter breaks lines; committing doesn't move it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);
  await settle(page);
  const at = { x: 300, y: 380 };
  await page.mouse.dblclick(at.x, at.y);
  const editor = page.getByTestId("note-editor");
  await expect(editor).toBeFocused();
  await page.keyboard.type("a fairly long line of text that just keeps on going");
  const one = (await editor.boundingBox())!;
  // One line, as wide as the text.
  expect(one.height).toBeLessThan(60);
  expect(one.width).toBeGreaterThan(400);
  // Enter is a newline, not a commit.
  await page.keyboard.press("Enter");
  await page.keyboard.type("second line");
  await expect(editor).toBeFocused();
  const two = (await editor.boundingBox())!;
  expect(two.height).toBeGreaterThan(one.height * 1.6);
  expect(two.width).toBeCloseTo(one.width, 0);
  await page.screenshot({ path: test.info().outputPath("editing.png"), clip: { x: two.x - 20, y: two.y - 20, width: two.width + 40, height: two.height + 40 } });
  // Cmd/Ctrl+Enter commits, in exactly the same place and size.
  await page.keyboard.press("ControlOrMeta+Enter");
  const text = notes(page, "text");
  await expect(text).toHaveText("a fairly long line of text that just keeps on going\nsecond line");
  const done = (await text.boundingBox())!;
  for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(done[k] - two[k])).toBeLessThan(1.5);
  await page.screenshot({ path: test.info().outputPath("committed.png"), clip: { x: two.x - 20, y: two.y - 20, width: two.width + 40, height: two.height + 40 } });
});

test("notes: a frame carries the windows inside it", async ({ page }) => {
  await setup(page);
  const wb = (await win(page, "Todo").boundingBox())!;
  const title = (await win(page, "Todo").locator(".canvas-window-title").boundingBox())!;
  await page.keyboard.press("r");
  const a = { x: wb.x - 30, y: title.y - 30 };
  const b = { x: wb.x + wb.width + 30, y: wb.y + wb.height + 30 };
  await drag(page, a, b);
  await expect(notes(page, "rect")).toHaveCount(1);
  // Drag the frame by its left edge.
  const edge = { x: a.x, y: (a.y + b.y) / 2 };
  await drag(page, edge, { x: edge.x + 120, y: edge.y + 40 });
  const after = (await win(page, "Todo").boundingBox())!;
  expect(after.x - wb.x).toBeCloseTo(120, 0);
  expect(after.y - wb.y).toBeCloseTo(40, 0);
});

test("notes: tool keys stay out of a focused app, and the background persists", async ({ page }) => {
  await setup(page);
  // Typing in the app: the keys go to it, never to the tools.
  await win(page, "Todo").locator(".canvas-window-title").click();
  await expect(win(page, "Todo")).toHaveClass(/interactive/);
  const todo = page.frameLocator('.canvas-window[aria-label="Todo"] iframe.app-frame');
  await todo.getByPlaceholder("Add a todo").click();
  await page.keyboard.type("trap");
  await expect(todo.getByPlaceholder("Add a todo")).toHaveValue("trap");
  await expect(tool(page, "Select")).toHaveAttribute("aria-pressed", "true");

  // Background: Desk, kept over a reload.
  await page.getByRole("button", { name: "Background" }).click();
  await page.getByRole("menuitemradio", { name: "Desk" }).click();
  await expect(canvas(page)).toHaveClass(/bg-desk/);
  await page.waitForTimeout(300);
  await page.reload();
  await expect(canvas(page)).toHaveClass(/bg-desk/);
  // In Tabs the canvas, its notes and tools are gone.
  await page.evaluate(() => window.__viewLayout("tabs"));
  await expect(canvas(page)).toHaveCount(0);
  await expect(page.getByRole("toolbar", { name: "Annotate" })).toHaveCount(0);
});

test("notes: screenshots, light and dark, on the Desk", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await installByDrop(page);
  await installByDrop(page, DRAW, "Draw");
  await dropFile(page, "notes.wbn", iconlessBundle("Notes"));
  await openApps(page);
  await expect(homeIcon(page, "Notes")).toBeVisible();
  await useCanvasLayout(page);
  for (const name of ["Todo", "Draw", "Notes"]) {
    await settle(page);
    await openLauncher(page);
    await clickApp(page, name);
    await placeWindow(page);
    await expect(win(page, name)).toBeVisible();
  }
  await settle(page);
  await page.getByRole("button", { name: "Background" }).click();
  await page.getByRole("menuitemradio", { name: "Desk" }).click();
  // A scene, in world coordinates, through the store.
  await page.evaluate(async () => {
    const canvasUrl = "/src/canvas/store.ts";
    const notesUrl = "/src/canvas/notes.ts";
    const store = (await import(/* @vite-ignore */ canvasUrl)) as typeof import("../../src/canvas/store");
    const n = (await import(/* @vite-ignore */ notesUrl)) as typeof import("../../src/canvas/notes");
    const ws = Object.entries(store.getCanvas().windows).filter(([id]) => id !== "home");
    // Two windows side by side, one below.
    const spots = [
      { x: 0, y: 0 },
      { x: 960, y: 0 },
      { x: 480, y: 820 },
    ];
    ws.forEach(([id, r], i) => store.setWindowRect(id, { ...r, ...spots[i], w: 900, h: 640 }));
    const pen: [number, number][] = [];
    for (let i = 0; i <= 40; i++) pen.push([-420 + i * 7, 1180 + Math.sin(i / 3.2) * 26 + i * 1.5]);
    const loop: [number, number][] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2.1;
      loop.push([1560 + Math.cos(a) * 120, 1150 + Math.sin(a) * 70]);
    }
    for (const note of [
      { id: "frame", type: "rect", x: -40, y: -110, w: 1940, h: 790, sw: 5 },
      { id: "label", type: "text", x: -36, y: -190, text: "Today", size: 60 },
      { id: "sub", type: "text", x: -440, y: 960, text: "ideas for the\nweekend build", size: 44 },
      { id: "arrow", type: "arrow", x1: -180, y1: 1110, x2: 440, y2: 1240, sw: 5 },
      { id: "pen", type: "pen", points: pen, sw: 9 },
      { id: "loop", type: "pen", points: loop, sw: 9 },
      { id: "todo", type: "text", x: 1462, y: 1122, text: "ship it", size: 44 },
      { id: "sticky1", type: "sticky", x: 1010, y: 1600, w: 260, h: 260, size: 30, color: "yellow", text: "I'll build these\n→ todos" },
      { id: "sticky2", type: "sticky", x: 1300, y: 1630, w: 260, h: 260, size: 30, color: "pink", text: "ask Ellie about the empty states" },
      { id: "sticky3", type: "sticky", x: 1590, y: 1600, w: 260, h: 260, size: 30, color: "blue", text: "demo Thursday" },
      { id: "arrow2", type: "arrow", x1: 880, y1: 1760, x2: 990, y2: 1740, sw: 5 },
    ] as const)
      n.addNote(note as never);
    // Three UI ideas as images (blobs in IndexedDB).
    const imagesUrl = "/src/canvas/images.ts";
    const im = (await import(/* @vite-ignore */ imagesUrl)) as typeof import("../../src/canvas/images");
    for (const [i, hue] of [210, 150, 20].entries()) {
      const c = document.createElement("canvas");
      c.width = 800;
      c.height = 560;
      const g = c.getContext("2d")!;
      g.fillStyle = `hsl(${hue} 40% 96%)`;
      g.fillRect(0, 0, 800, 560);
      g.fillStyle = `hsl(${hue} 30% 88%)`;
      g.fillRect(0, 0, 200, 560);
      g.fillStyle = `hsl(${hue} 60% 50%)`;
      g.fillRect(240, 40, 300, 36);
      g.fillStyle = `hsl(${hue} 20% 80%)`;
      for (let r = 0; r < 5; r++) g.fillRect(240, 120 + r * 80, 500 - r * 40, 44);
      const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));
      await im.putImage(`idea${i}`, blob);
      n.addNote({ id: `img${i}`, type: "image", x: -440 + i * 440, y: 1620, w: 400, h: 280, blob: `idea${i}` } as never);
    }
  });
  await canvas(page).focus();
  await page.keyboard.press("0");
  await settle(page);
  await page.screenshot({ path: join(dir, "notes-desk-light.png"), animations: "disabled" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(dir, "notes-desk-dark.png"), animations: "disabled" });
  // The other backgrounds.
  for (const bg of ["Whiteboard", "Paper", "Soft"]) {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(250); // the title bars' colour transition
      await page.getByRole("button", { name: "Background" }).click();
      await page.getByRole("menuitemradio", { name: bg }).click();
      await page.screenshot({ path: join(dir, `notes-${bg.toLowerCase()}-${scheme}.png`), animations: "disabled" });
    }
  }
  // The background menu open, and a selected note.
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "Background" }).click();
  await page.locator('.canvas-notes [data-note-id="label"]').click({ force: true }).catch(() => {});
  await page.getByRole("button", { name: "Background" }).click();
  await page.screenshot({ path: join(dir, "notes-menu.png"), animations: "disabled" });
});

/** Drops PNGs drawn in the page (w×h each) on the canvas at screen point `at`. */
async function dropImages(page: Page, at: { x: number; y: number }, sizes: [number, number][]) {
  await page.evaluate(
    async ({ at, sizes }) => {
      const dt = new DataTransfer();
      for (const [i, [w, h]] of sizes.entries()) {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d")!;
        g.fillStyle = ["#e4572e", "#29335c", "#f3a712"][i % 3];
        g.fillRect(0, 0, w, h);
        const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
        dt.items.add(new File([blob], `idea-${i}.png`, { type: "image/png" }));
      }
      const target = document.elementFromPoint(at.x, at.y)!;
      for (const type of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, dataTransfer: dt }));
      }
    },
    { at, sizes },
  );
}

test("notes: dropped images land in a row, resize in proportion and persist", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);
  await settle(page);
  const at = { x: 700, y: 420 };
  await dropImages(page, at, [
    [800, 600],
    [600, 600],
  ]);
  const images = notes(page, "image");
  await expect(images).toHaveCount(2);
  // Side by side, centred on the drop, and no install overlay or folder icon.
  const [a, b] = [(await images.nth(0).boundingBox())!, (await images.nth(1).boundingBox())!];
  expect(Math.abs(a.y - b.y)).toBeLessThan(1);
  expect(b.x).toBeGreaterThan(a.x + a.width);
  expect(Math.abs((a.x + b.x + b.width) / 2 - at.x)).toBeLessThan(2);
  await expect(page.locator(".canvas-icon")).toHaveCount(0);

  // The second is selected: drag its corner; it keeps its shape.
  const se = images.nth(1).locator('[data-note-handle="se"]');
  const h = (await se.boundingBox())!;
  await drag(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: h.x + 120, y: h.y + 40 });
  const big = (await images.nth(1).boundingBox())!;
  expect(big.width).toBeGreaterThan(b.width + 100);
  expect(Math.abs(big.width - big.height)).toBeLessThan(2);
  await expect(page.getByTestId("mini-notes").locator(".mini-image")).toHaveCount(2);
  await page.screenshot({ path: join(dir, "images-dropped.png") });

  // Reload: both come back with their pictures (from IndexedDB).
  await page.waitForTimeout(300);
  await page.reload();
  await expect(images).toHaveCount(2);
  await expect.poll(() => images.locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).naturalWidth))).toEqual([800, 600]);

  // Delete, undo.
  await images.nth(0).click();
  await page.keyboard.press("Delete");
  await expect(images).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(images).toHaveCount(2);
});

test("notes: a sticky note, typed into right away, wraps, grows and persists", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBridge(page);
  await page.goto("/");
  await useCanvasLayout(page);
  await settle(page);
  await canvas(page).focus();
  await page.keyboard.press("s");
  await expect(tool(page, "Sticky note")).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(600, 400);
  const editor = page.getByTestId("note-editor");
  await expect(editor).toBeFocused();
  const sticky = notes(page, "sticky");
  const before = (await sticky.boundingBox())!;
  expect(Math.abs(before.width - before.height)).toBeLessThan(1);
  await page.keyboard.type("Build todos from these ideas: the board, the sidebar, the settings sheet, the empty states, and the onboarding flow");
  await page.keyboard.press("Escape");
  await expect(sticky).toContainText("Build todos");
  // It wraps inside its width and grows taller.
  const after = (await sticky.boundingBox())!;
  expect(Math.abs(after.width - before.width)).toBeLessThan(1);
  expect(after.height).toBeGreaterThan(before.height + 20);
  // Pink.
  await page.getByRole("radio", { name: "Pink" }).click();
  await expect(sticky).toHaveClass(/sticky-pink/);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(dir, `sticky-selected-${scheme}.png`), clip: { x: 400, y: 200, width: 500, height: 450 } });
  }

  await page.waitForTimeout(300);
  await page.reload();
  await expect(sticky).toContainText("onboarding flow");
  await expect(sticky).toHaveClass(/sticky-pink/);
});
