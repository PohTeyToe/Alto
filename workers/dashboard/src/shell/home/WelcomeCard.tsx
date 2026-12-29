// The Welcome board as Canvas draws it, on its card on Home until Canvas has: on a slow line that takes seconds after the
// icons, and without Canvas's host it never does. From the board's own words (apps/canvas/src/welcome-words.ts), in
// Canvas's font, sizes and colors (its items.tsx and styles.css), so that nothing moves as its frame comes over this.
import { useLayoutEffect, useRef, useState } from "react";
import geist from "../../../../../packages/ui/fonts/geist-latin-wght-normal.woff2?url";
import { ABOUT, NOTES, notes, ROW, SIDE, STEP, TITLE, WIDE } from "../../../../../apps/canvas/src/welcome-words";
import { guestDraftsOn } from "../../lib/guest";

export const FONT = "Alto Welcome";
/** Where the font doesn't come: the kit's own next ones, as Canvas has them (alto-ui kit.css --font). */
const FALLBACK = `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
let font: Promise<unknown> | undefined;
/** Canvas's font, fetched once this shows. The words wait for it: in another they would stand elsewhere. The page of a first visit has it already (scripts/first-home.ts). */
export const loadFont = () =>
  (font ??= (document.querySelector("[data-first-font]") ? document.fonts.load(`16px "${FONT}"`) : new FontFace(FONT, `url("${geist}")`, { weight: "100 900" }).load().then((f) => document.fonts.add(f))).catch(() => {}));

/** The board's room beside, over and under what is on it (Canvas's board.tsx viewOf), and the grid its dots are on. */
const ROOM = { across: 64, over: 76, grid: 24, wide: WIDE, tall: ROW + SIDE };
/**
 * Where the board is in a card of `width` by `height`, as the styles of its paper and of what is on it. All it needs is
 * handed to it: the page for a first visit has this function in it as it is written here (src/first-home.tsx).
 */
export function welcomeView(width: number, height: number, scale: number, room = ROOM) {
  const [w, h] = [width / scale, height / scale];
  const k = Math.min((w - room.across) / room.wide, (h - 2 * room.over) / room.tall, 1);
  const [x, y] = [w / 2 - (room.wide / 2) * k, h / 2 - (room.tall / 2) * k];
  // The dots are twice as far apart while they would stand closer than Canvas has them (its board.tsx).
  let step = room.grid * k;
  while (k > 0 && step < 14) step *= 2;
  return {
    paper: { width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})`, backgroundSize: `${step}px ${step}px`, backgroundPosition: `${x}px ${y}px` },
    board: { transform: `translate(${x}px, ${y}px) scale(${k})` },
  };
}
export { ROOM as WELCOME_ROOM, geist as WELCOME_FONT_FILE };
const PAPER = {
  "yellow-soft": "bg-[light-dark(#fdf0a6,#5a4f14)]",
  "blue-soft": "bg-[light-dark(#cde2fb,#1e3f60)]",
  "green-soft": "bg-[light-dark(#cfeccf,#23492b)]",
  "pink-soft": "bg-[light-dark(#fbd3df,#5c2a3a)]",
};
const words = "absolute whitespace-pre-wrap leading-[1.4]";
const gray = "[--gray:light-dark(#8d8d8d,#9a9a9a)]";

/** `scale`: how much smaller than a page the widget's frame is drawn (FileWidgets.tsx WIDGET_SCALE). */
export function WelcomeCard({ scale }: { scale: number }) {
  const box = useRef<HTMLSpanElement>(null);
  // In the build's picture of Home (first-home.tsx) the page itself puts it where it belongs.
  const [view, setView] = useState(import.meta.env.ALTO_FIRST_HOME ? welcomeView(0, 0, scale) : undefined);
  const [ready, setReady] = useState(!!import.meta.env.ALTO_FIRST_HOME);
  useLayoutEffect(() => {
    void loadFont().then(() => setReady(true));
    const fit = () => setView(welcomeView(box.current!.clientWidth, box.current!.clientHeight, scale));
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(box.current!);
    return () => sizes.disconnect();
  }, [scale]);
  return (
    <span ref={box} aria-hidden data-welcome={scale} className={`${gray} relative block w-full h-full overflow-hidden bg-[light-dark(#fafafa,#181818)] text-[light-dark(#171717,#f3f3f3)] font-normal pointer-events-none`}>
      {view && (
        <span
          className="absolute top-0 left-0 origin-top-left bg-[radial-gradient(circle_at_1px_1px,light-dark(#00000024,#ffffff2e)_1px,transparent_1.5px)] [-webkit-font-smoothing:antialiased]"
          style={{ ...view.paper, fontFamily: `"${FONT}", ${FALLBACK}` }}
        >
          <span className="absolute top-0 left-0 origin-top-left" style={view.board}>
            {notes(guestDraftsOn()).map((note, i) => (
              <span
                key={note.fill}
                className={`${words} ${PAPER[note.fill]} p-4 rounded-[12px] text-[length:16px] [box-shadow:0_0_0_0.5px_light-dark(#00000018,#ffffff24),0_4px_16px_light-dark(#0000000d,#00000047)]`}
                style={{ left: STEP * i, top: ROW, width: SIDE, height: SIDE }}
              >
                {ready && note.text}
              </span>
            ))}
            <svg className="absolute top-0 left-0 overflow-visible" width={1} height={1} fill="none" stroke="var(--gray)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              {NOTES.slice(1).map(({ fill }, i) => {
                const [from, to, y] = [STEP * i + SIDE + 6, STEP * (i + 1) - 6, ROW + SIDE / 2];
                return <path key={fill} d={`M${from} ${y}L${to} ${y}M${to - 11} ${y + 6.05}L${to} ${y}L${to - 11} ${y - 6.05}`} />;
              })}
            </svg>
            {ready && (
              <>
                <span className={`${words} py-1 px-1.5 font-medium`} style={{ left: 0, top: TITLE.y, width: WIDE, fontSize: TITLE.size }}>
                  {TITLE.text}
                </span>
                <span className={`${words} py-1 px-1.5 text-(--gray)`} style={{ left: 0, top: ABOUT.y, width: WIDE, fontSize: ABOUT.size }}>
                  {ABOUT.text}
                </span>
              </>
            )}
          </span>
        </span>
      )}
    </span>
  );
}
