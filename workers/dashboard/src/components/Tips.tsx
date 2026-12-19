// Home's tips, while they are on (Help's Tips, from the account's menu: components/Help.tsx; lib/home-view.ts): a tour of how to get around
// Alto. Each tip is a card, and the cards are a pile laid as the kit's CardStack lays three
// (packages/ui/src/kit/motion.css .card-stack): the top one straight, one leaning out behind it at each side, the rest
// under them. The pile sits beside what its top tip is about, which has a ring around it, and the card has a small
// picture that acts the tip out once: a pointer opens an app, drags an icon into the dock, and so on. A press puts the
// next card on top, and the pile and the ring go on to its place; after the last tip the press is Done, which turns the
// tips off. Its look is styles.css .home-tips.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { setHomeView } from "../lib/home-view";
import { AltoFace } from "./AltoFace";
import { Icon } from "./Icon";

const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform);

const all = (selector: string) => [...document.querySelectorAll(selector)];
/** Home's icons, as the grid or the library has them; with none (a list, a new Home), the dock's. */
const icons = () => {
  const cells = all(".home-grid > li");
  return cells.length ? cells : all(".dock > li");
};

/** An app's icon in a picture: a tile in one of the hues a monogram has (AppIcon.tsx). */
const Tile = ({ hue, className, children }: { hue: number; className?: string; children?: ReactNode }) => (
  <i className={className ? `tip-tile ${className}` : "tip-tile"} style={{ "--hue": hue } as CSSProperties}>
    {children}
  </i>
);

/**
 * `art`: its picture. `at`: what on screen it is about. `round`: that is a round button. `above`: the pile goes over
 * it, where there is room: what is under it stays in sight. `shows`: what Home puts up for it while it is the top tip
 * (Tips' onShows): "drop", its drop prompt, which by itself is there only on a Home with no icons.
 */
type Tip = { title: string; text: string; art: ReactNode; at: () => Element[]; round?: boolean; above?: boolean; shows?: "drop" };
export type TipShows = Tip["shows"];

/** What Home does, as Dashboard.tsx has it: a finger's words and a finger in the pictures on a phone, a mouse's elsewhere. Picking several needs a mouse. */
function tips(touch: boolean): Tip[] {
  const pointer = <span className="tip-pointer">{touch ? <i /> : <Icon name="cursor-02" />}</span>;
  return [
    {
      title: "Open an app",
      text: `${touch ? "Tap" : "Click"} an icon to open it. Every open app gets a tab in the bar at the top.`,
      // The pointer presses an icon, and its tab comes.
      art: (
        <span className="tip-art tip-open">
          <Tile hue={255} />
          <span className="tip-tab">
            <Tile hue={255} />
            <i />
          </span>
          {pointer}
        </span>
      ),
      at: () => icons().slice(0, 1),
    },
    {
      title: "Make Home yours",
      text: `${touch ? "Hold an icon, then drag it" : "Drag an icon"} to a new place, or into the Dock to keep it close.`,
      // An icon comes down into the dock, in hand.
      art: (
        <span className="tip-art tip-arrange">
          <span className="tip-dock">
            <Tile hue={25} />
            <Tile hue={165} />
            <Tile hue={255} className="tip-moved">
              {pointer}
            </Tile>
          </span>
        </span>
      ),
      at: () => all(".dock"),
    },
    {
      title: touch ? "Touch and hold for more" : "Right-click for more",
      text: "On an app for its info or a fork. On the background to add an app.",
      // An app's menu opens from under the pointer.
      art: (
        <span className="tip-art tip-more">
          <Tile hue={320} />
          {pointer}
          <span className="tip-menu">
            <span>
              <Icon name="add-01" size={12} />
              New file
            </span>
            <span>
              <Icon name="information-circle" size={12} />
              App info
            </span>
            <span>
              <Icon name="git-fork" size={12} />
              Fork…
            </span>
          </span>
        </span>
      ),
      at: () => icons().slice(-1),
    },
    ...(touch
      ? []
      : [
          {
            title: "Select several",
            text: "Drag across the background, or Shift-click icons, to pick several.",
            // The band grows over two icons, which are picked.
            art: (
              <span className="tip-art tip-select">
                <Tile hue={255} />
                <Tile hue={25} />
                <Tile hue={165} />
                <span className="tip-band">{pointer}</span>
              </span>
            ),
            at: icons,
          },
        ]),
    {
      title: "Keep files on Home",
      text: `In Browse, a file's menu has Add to Home. ${touch ? "Touch and hold" : "Right-click"} it here for a widget.`,
      // A file's icon is pressed, and its widget opens out beside it.
      art: (
        <span className="tip-art tip-pin">
          <Tile hue={205} />
          <span className="tip-widget">
            <i />
            <i />
            <i />
          </span>
        </span>
      ),
      // A file or a folder that is on Home (lib/apps.ts PIN); with none, the dock, where Browse is.
      at: () => {
        const pins = all('.home-grid > li[data-id^="pin:"]');
        return pins.length ? pins.slice(0, 1) : all(".dock");
      },
    },
    {
      title: "Drop an app file",
      text: "Drag an app file onto Alto from your computer to add the app.",
      // A file comes in, in hand, and the window says what a drop does (DropToInstall.tsx).
      art: (
        <span className="tip-art tip-drop">
          <span className="tip-drop-zone">Drop to install</span>
          <span className="tip-file">
            <Icon name="file-01" size={14} />
            {pointer}
          </span>
        </span>
      ),
      // Home says so, in its middle, over Create and Library: with no icons, and for this tip (`shows`).
      at: () => all(".home-empty > p"),
      above: true,
      shows: "drop",
    },
    {
      title: "Find anything",
      text: touch ? "The magnifier finds apps, files and settings by name." : `Press ${MAC ? "⌘K" : "Ctrl+K"} to find apps, files and settings by name.`,
      // A name is typed into the search field.
      art: (
        <span className="tip-art tip-find">
          <span className="tip-field">
            <Icon name="search-01" size={14} />
            <span>draw</span>
            {!touch && <kbd>{MAC ? "⌘K" : "Ctrl K"}</kbd>}
          </span>
        </span>
      ),
      at: () => all('.header [aria-label="Search"]'),
      round: true,
    },
    {
      title: "Ask Alto",
      text: "Alto's face, in the Dock, opens a chat with the assistant.",
      // Alto asks what the Chat page asks (pages/DevChat.tsx).
      art: (
        <span className="tip-art tip-alto">
          <AltoFace size={32} />
          <span className="tip-bubble">What do you want to make?</span>
        </span>
      ),
      at: () => all(".home .dock .dock-chat"),
      round: true,
    },
    {
      title: "Help is in your menu",
      text: "Your menu has Help: these tips, Alto's docs and a video.",
      // Help's actions come out from the account, one after another (components/Help.tsx).
      art: (
        <span className="tip-art tip-help">
          <span className="tip-face" />
          <span className="tip-drop">
            <Icon name="bulb" size={12} />
          </span>
          <span className="tip-drop">
            <Icon name="book-open-01" size={12} />
          </span>
          <span className="tip-drop">
            <Icon name="play-circle" size={12} />
          </span>
        </span>
      ),
      at: () => all(".header .account-bar"),
      round: true,
    },
  ];
}

/** Where a card lies by how far down the pile it is: the top one straight, the next two leaning out, left then right. */
const LEAN = [0, -1, 1];
/** How far the ring is from what it is around, the pile from the ring, and the pile from the pane's edges. */
const RING = 4;
const GAP = 14;
const EDGE = 20;
/** How long the pile and the ring take from one tip's place to the next (styles.css .is-going). */
const GO_MS = 400;

/** How many tips are left, the top one too: what the badge on the header's lit bulb counts down (components/Help.tsx). */
let left = 0;
const leftListeners = new Set<() => void>();
export const useTipsLeft = () =>
  useSyncExternalStore(
    (tell) => (leftListeners.add(tell), () => void leftListeners.delete(tell)),
    () => left,
  );

/**
 * `onShows`: told what the top tip has Home put up (a tip's `shows`), and nothing once it is no more the top one or the tips are off.
 */
export function Tips({ on, onShows }: { on: boolean; onShows?: (what: TipShows) => void }) {
  const [list] = useState(() => tips(matchMedia("(pointer: coarse)").matches));
  const [top, setTop] = useState(0);
  const pile = useRef<HTMLButtonElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const n = list.length;
  const tip = list[top]!;
  // Before paint, and before the pile is placed again: what Home puts up is there to point at from the first frame.
  const shows = on ? tip.shows : undefined;
  useLayoutEffect(() => onShows?.(shows), [shows]);
  useLayoutEffect(() => {
    left = n - top;
    for (const tell of leftListeners) tell();
  }, [n, top]);

  /** Puts the ring around what the top tip is about, and the pile beside it: under it, or over it where there is no room under (or the tip is `above`). With nothing to point at, the pile is in Home's bottom left corner. */
  const place = () => {
    const card = pile.current!;
    const spot = ring.current!;
    const home = (document.querySelector(".home") ?? document.body).getBoundingClientRect();
    const [w, h] = [card.offsetWidth, card.offsetHeight];
    const rects = tip
      .at()
      .filter((el) => getComputedStyle(el).visibility !== "hidden")
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0);
    if (!rects.length) {
      spot.dataset.none = "";
      card.style.left = `${home.left + EDGE}px`;
      card.style.top = `${home.bottom - h - EDGE}px`;
      return;
    }
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.right));
    const up = Math.min(...rects.map((r) => r.top));
    const down = Math.max(...rects.map((r) => r.bottom));
    delete spot.dataset.none;
    Object.assign(spot.style, { left: `${left - RING}px`, top: `${up - RING}px`, width: `${right - left + 2 * RING}px`, height: `${down - up + 2 * RING}px` });
    const radius = parseFloat(getComputedStyle(tip.at()[0]!).borderTopLeftRadius) || 12;
    spot.style.borderRadius = tip.round ? "999px" : `${radius + RING}px`;
    const over = up - RING - GAP - h;
    const under = down + RING + GAP;
    const header = document.querySelector(".header")?.getBoundingClientRect().bottom ?? 0;
    const goesUnder = tip.above && over >= header ? false : under + h <= innerHeight - EDGE;
    card.style.top = `${Math.round(goesUnder ? under : Math.max(header, over))}px`;
    card.style.left = `${Math.round(Math.max(home.left + EDGE, Math.min((left + right) / 2 - w / 2, home.right - EDGE - w)))}px`;
  };
  // With every render of Home: its icons may have moved.
  useLayoutEffect(place);
  const placed = useRef(place);
  placed.current = place;
  // And on a resize or a scroll, at once.
  useEffect(() => {
    const onMove = () => placed.current();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, { capture: true, passive: true });
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, { capture: true });
    };
  }, []);
  // From one tip to the next they glide; the first tip is where it is as they show.
  const [going, setGoing] = useState(false);
  useEffect(() => {
    if (!going) return;
    const done = setTimeout(() => setGoing(false), GO_MS);
    return () => clearTimeout(done);
  }, [going, top]);
  // Done turned them off: the next time, the tour starts over. Once the pile is gone.
  useEffect(() => {
    if (on || top === 0) return;
    const gone = setTimeout(() => setTop(0), 100);
    return () => clearTimeout(gone);
  }, [on, top]);

  return createPortal(
    <>
      <span ref={ring} className={going ? "home-tips-ring is-going" : "home-tips-ring"} data-on={on || undefined} aria-hidden />
      <button
        ref={pile}
        type="button"
        className={going ? "home-tips is-going" : "home-tips"}
        data-on={on || undefined}
        inert={!on}
        onClick={() => {
          if (top === n - 1) return setHomeView({ tips: false });
          setGoing(true);
          setTop(top + 1);
        }}
      >
        {list.map((t, i) => {
          const depth = (i - top + n) % n;
          const lean = LEAN[depth] ?? 0;
          return (
            <span
              key={t.title}
              className="home-tip"
              data-under={depth >= LEAN.length || undefined}
              aria-hidden={depth > 0 || undefined}
              style={{ "--k": lean, "--a": Math.abs(lean), zIndex: n - depth } as CSSProperties}
            >
              {t.art}
              <strong>{t.title}</strong>
              <span>{t.text}</span>
              <span className="home-tip-foot">
                {i + 1} of {n}
                {i === n - 1 ? (
                  <span>Done</span>
                ) : (
                  <span>
                    Next
                    <Icon name="arrow-right-01" size={14} />
                  </span>
                )}
              </span>
            </span>
          );
        })}
      </button>
    </>,
    document.body,
  );
}
