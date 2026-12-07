// @vitest-environment happy-dom
// appos-ui's diff rows (packages/appos-ui/src/diff.tsx, AUI-766): a diff past DIFF_ROWS draws only that many rows, and
// DIFF_ROWS more each time "Show 2,000 more" is pressed, so a big file, or a CodeStorage commit of several, and each
// press stay quick to draw.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DIFF_ROWS, DiffRows, lineDiff } from "appos-ui/diff";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement;
function draw(before: string, after: string) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<DiffRows lines={lineDiff(before, after)!} />));
}
/** Rows drawn: each line, and each hunk's header. */
const rows = () => host.querySelector(".min-w-max")!.children.length;
const more = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show "));
const text = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}\n`).join("");

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

describe("appos-ui's diff rows", () => {
  it("draws a diff past DIFF_ROWS that far, and DIFF_ROWS more on each press", () => {
    draw("", text(5000)); // a hunk's header and 5,000 lines: 5,001 rows
    expect(rows()).toBe(DIFF_ROWS);
    expect(more()!.textContent).toBe("Show 2,000 more, of 3,001 lines left");
    act(() => more()!.click());
    expect(rows()).toBe(2 * DIFF_ROWS);
    expect(more()!.textContent).toBe("Show 1,001 more, of 1,001 lines left");
    expect(host.textContent).not.toContain("line 4999");
    act(() => more()!.click());
    expect(rows()).toBe(5001);
    expect(more()).toBeUndefined();
    expect(host.textContent).toContain("line 4999");
  });

  it("draws a diff within DIFF_ROWS whole, with nothing more to show", () => {
    draw("", text(DIFF_ROWS - 1));
    expect(rows()).toBe(DIFF_ROWS);
    expect(more()).toBeUndefined();
  });
});
