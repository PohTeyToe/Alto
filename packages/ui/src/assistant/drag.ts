import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { assistantLook, setAssistantLook, type AssistantLook } from "./assistant-look";

/** The least there is between the card and the page's edge, and the least it can be made. */
const GAP = 8;
const LEAST = { width: 300, height: 260 };
/** What it is sized by: its sides and its corners, each named by the sides it moves. */
export const EDGES = ["n", "e", "s", "w", "ne", "se", "sw", "nw"] as const;

/**
 * The card is dragged by its head, and by an edge to another size, inside the page and beside its panel either way. Two presses on the head put
 * it back in the corner, on an edge back to its usual size. The arrow keys move it from its grip.
 */
export function useDrag(card: { current: HTMLElement | null }) {
  /** Where the pointer took it, and the card and the page as they were then, each side as it is in the window. `aside`: what a panel takes of the page at its right. */
  const held = useRef<{ x: number; y: number; box: DOMRect; page: DOMRect; aside: number }>(undefined);
  const to = useRef<Partial<AssistantLook>>(undefined);
  const rooms = () => ({ box: card.current!.getBoundingClientRect(), page: (card.current!.offsetParent ?? document.documentElement).getBoundingClientRect(), aside: parseFloat(getComputedStyle(card.current!).getPropertyValue("--chat-aside")) || 0 });
  const within = (n: number, least: number, most: number) => Math.round(Math.max(least, Math.min(n, most)));
  const start = (e: PointerEvent<HTMLElement>) => {
    if (e.button || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    held.current = { x: e.clientX, y: e.clientY, ...rooms() };
    card.current!.dataset.held = "";
  };
  const end = () => {
    if (!held.current) return;
    held.current = undefined;
    delete card.current?.dataset.held;
    if (to.current) setAssistantLook(to.current);
    to.current = undefined;
  };
  /** On the card itself: nothing in it is drawn again for each step. */
  const show = (now: Partial<AssistantLook>) => {
    to.current = now;
    const self = card.current!;
    if (now.at) self.classList.add("is-moved");
    if (now.height) self.classList.add("is-tall");
    for (const [name, n] of [["right", now.at?.right], ["bottom", now.at?.bottom], ["width", now.width], ["height", now.height]] as const) if (n !== undefined) self.style.setProperty(`--chat-${name}`, `${n}px`);
  };
  const by = (dx: number, dy: number, { box, page, aside } = rooms()) => ({
    at: { right: within(page.right - box.right - dx, aside + GAP, page.width - box.width - GAP), bottom: within(page.bottom - box.bottom - dy, GAP, page.height - box.height - GAP) },
  });
  const ends = { onPointerUp: end, onPointerCancel: end };
  return {
    head: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => void ((e.target as Element).closest("button:not(.chat-grip)") || start(e)),
      onPointerMove: (e: PointerEvent<HTMLElement>) => void (held.current && show(by(e.clientX - held.current.x, e.clientY - held.current.y, held.current))),
      onDoubleClick: (e: { target: EventTarget }) => !(e.target as Element).closest("button:not(.chat-grip)") && setAssistantLook({ at: undefined }),
      ...ends,
    },
    step: (e: KeyboardEvent) => {
      const way = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
      if (!way) return;
      e.preventDefault();
      // There at once, as the next press goes on from where it is drawn.
      const self = card.current!;
      self.dataset.held = "";
      show(by(way[0]!, way[1]!));
      setAssistantLook(to.current!);
      to.current = undefined;
      self.getBoundingClientRect();
      delete self.dataset.held;
    },
    edge: (edge: (typeof EDGES)[number]) => ({
      onPointerDown: start,
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (!held.current) return;
        const { x, y, box, page, aside } = held.current;
        const [dx, dy] = [e.clientX - x, e.clientY - y];
        const now: Partial<AssistantLook> = {};
        if (edge.includes("w")) now.width = within(box.width - dx, LEAST.width, box.right - page.left - GAP);
        if (edge.includes("e")) now.width = within(box.width + dx, LEAST.width, page.right - aside - box.left - GAP);
        if (edge.includes("n")) now.height = within(box.height - dy, LEAST.height, box.bottom - page.top - GAP);
        if (edge.includes("s")) now.height = within(box.height + dy, LEAST.height, page.bottom - box.top - GAP);
        // The side across from the one that is dragged stays where it is.
        const right = page.right - (edge.includes("e") ? box.left + now.width! : box.right);
        const bottom = page.bottom - (edge.includes("s") ? box.top + now.height! : box.bottom);
        if (/[es]/.test(edge) || assistantLook().at) now.at = { right: Math.round(right), bottom: Math.round(bottom) };
        show(now);
      },
      onDoubleClick: () => setAssistantLook({ width: undefined, height: undefined }),
      ...ends,
    }),
  };
}
