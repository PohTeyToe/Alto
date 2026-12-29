// The worker behind work(): one piece of work on pixels after another.
import type { Cut, Points } from "../shared/picture";
import { cutOut } from "./cut-out";
import { fillIn } from "./fill-in";

export type Pixels = { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number };
export type Ask = { id: number; pixels: Pixels } & ({ cut: Cut } | { fill: { points: Points; size: number } });
export type Answer = { id: number; data: Uint8ClampedArray<ArrayBuffer>; plain?: boolean; gone?: number } | { id: number; problem: string };

const page = self as unknown as { onmessage: (e: MessageEvent<Ask>) => void; postMessage(answer: Answer, give?: Transferable[]): void };
page.onmessage = ({ data: ask }) => {
  try {
    const done = "cut" in ask ? cutOut(ask.pixels, ask.cut) : { data: fillIn(ask.pixels, ask.fill.points, ask.fill.size) };
    page.postMessage({ id: ask.id, ...done }, [done.data.buffer]);
  } catch (e) {
    page.postMessage({ id: ask.id, problem: e instanceof Error ? e.message : String(e) });
  }
};
