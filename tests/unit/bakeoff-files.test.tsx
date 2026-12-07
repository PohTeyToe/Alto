// @vitest-environment happy-dom
// A Bakeoff run's Files tab against its base (apps/bakeoff/src/files.tsx, AUI-764): a run with no files yet says why,
// never a base's files as removed; and a file's line diff is made only when its box is open, once, and not past
// appos-ui/diff's DIFF_MAX or its time limit.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Detail, File, Run } from "../../apps/bakeoff/backend/src/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Every line diff the page makes, by the texts it was asked for. */
const diffs = vi.hoisted(() => [] as [string, string][]);
vi.mock("appos-ui/diff", async (original) => {
  const real = await original<typeof import("appos-ui/diff")>();
  return {
    ...real,
    lineDiff: (before: string, after: string) => {
      diffs.push([before, after]);
      return real.lineDiff(before, after);
    },
  };
});

const { Files } = await import("../../apps/bakeoff/src/files");
const { DIFF_MAX, lineDiff } = await import("appos-ui/diff");

const run = (status: Run["status"]): Run => ({ id: 2, prompt: "p", agent: "claude-code", status, created: 2, files: 0, lines: 0, from: 1 });
const base: Run = { id: 1, prompt: "p", agent: "claude-code", status: "done", created: 1, files: 3, lines: 3 };
const file = (path: string, text: string): File => ({ path, size: text.length, lines: text.split("\n").length - 1, text });
const detail = (files: File[]): Detail => ({ log: [], files, commits: [], trace: [] });

let root: Root | undefined;
let host: HTMLElement;
async function show(r: Run, files: File[], baseFiles: File[]) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Files run={r} runs={[r, base]} detail={detail(files)} base={1} fallback={1} baseRun={base} baseFiles={baseFiles} onBase={() => {}} />));
}
const box = (path: string) => host.querySelector(`section[aria-label="${path}"]`)!;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  diffs.length = 0;
});

describe("A Bakeoff run's files against its base", () => {
  const baseFiles = [file("a.ts", "a\n"), file("b.ts", "b\n"), file("c.ts", "c\n")];

  it("says a run with no files yet waits or works, never that the base's files were removed", async () => {
    for (const [status, says] of [
      ["queued", "The run waits for a runner."],
      ["running", "No files yet. They show here as the agent writes them."],
      ["failed", "The agent left no files."],
    ] as const) {
      await show(run(status), [], baseFiles);
      expect(host.textContent).toContain(says);
      expect(host.textContent).not.toMatch(/removed/);
      act(() => root!.unmount());
    }
    expect(diffs).toEqual([]);
  });

  it("diffs a file only when its box is open, once, and not one too large to diff", async () => {
    const lock = (n: number) => `${Array.from({ length: 500 }, (_, i) => `"dep-${i}": "${n}.0.0",`).join("\n")}\n`;
    const huge = "x".repeat(DIFF_MAX);
    const before = [file("src/app.ts", "one\ntwo\n"), file("package-lock.json", lock(1)), file("same.ts", "s\n"), file("big.txt", `${huge}\n`)];
    const after = [file("src/app.ts", "one\nTWO\n"), file("package-lock.json", lock(2)), file("same.ts", "s\n"), file("big.txt", `${huge}y\n`)];
    await show(run("done"), after, before);
    // Open: src/app.ts and big.txt; closed: the lockfile and the unchanged file.
    expect(box("package-lock.json").querySelector("button")!.getAttribute("aria-expanded")).toBe("false");
    expect(diffs.map(([b]) => b.length)).toEqual(expect.arrayContaining([before[0]!.text!.length, before[3]!.text!.length]));
    expect(diffs).toHaveLength(2);
    expect(box("src/app.ts").textContent).toContain("TWO");
    expect(box("big.txt").textContent).toContain("Too large to diff here.");

    // Opening or closing another box makes no diff again for the open ones.
    await act(async () => (box("same.ts").querySelector("button") as HTMLButtonElement).click());
    expect(diffs).toHaveLength(2);

    // The lockfile's diff comes when it opens.
    await act(async () => (box("package-lock.json").querySelector("button") as HTMLButtonElement).click());
    expect(diffs).toHaveLength(3);
    expect(diffs[2]![0]).toBe(before[1]!.text);
    expect(lineDiff(huge, "y")).toBeUndefined();
  });

  it("gives up quickly on a file under DIFF_MAX that differs on every line, and says it's too large", async () => {
    // Two 300 KB lockfiles of different runs: diffing them in full took 23 s, though they pass the size check.
    const lock = (v: string) => Array.from({ length: 15_000 }, (_, i) => `  dep-${i}@${v}.${i}.0:`).join("\n");
    const before = lock("1");
    const after = lock("2");
    expect(before.length).toBeGreaterThan(290_000);
    expect(before.length + after.length).toBeLessThan(DIFF_MAX);
    await show(run("done"), [file("pnpm-lock.yaml", after)], [file("pnpm-lock.yaml", before)]);
    const t = performance.now();
    await act(async () => (box("pnpm-lock.yaml").querySelector("button") as HTMLButtonElement).click());
    expect(performance.now() - t).toBeLessThan(1000);
    expect(diffs).toHaveLength(1);
    expect(box("pnpm-lock.yaml").textContent).toContain("Too large to diff here.");
    await act(async () => (box("pnpm-lock.yaml").querySelector("p button") as HTMLButtonElement).click());
    expect(box("pnpm-lock.yaml").textContent).toContain("dep-14999@2.14999.0:");
  });

  it("offers a diff past 20,000 rows as it is now too, beside its first rows", async () => {
    // 25,000 lines added under one kept: a diff it makes quickly, of 25,002 rows.
    const added = Array.from({ length: 25_000 }, (_, i) => `new ${i}\n`).join("");
    await show(run("done"), [file("data.txt", `kept\n${added}`)], [file("data.txt", "kept\n")]);
    await act(async () => (box("data.txt").querySelector("button") as HTMLButtonElement).click());
    expect(box("data.txt").textContent).toContain("This diff is long. Show it as it is now");
    expect(box("data.txt").textContent).toContain("Show 2,000 more");
    await act(async () => (box("data.txt").querySelector("p button") as HTMLButtonElement).click());
    expect(box("data.txt").textContent).not.toContain("Show 2,000 more");
    expect(box("data.txt").textContent).toContain("new 24999");
  });
});
