// Home's pages (Home, Chat, Files, Apps, Cloud and Bots) on a phone: a bar of glyphs over the dock, where a phone's
// home screen has Search. And how many rows Home's icons take on a desktop.
import { useEffect, useLayoutEffect, useReducer, useState, type ReactNode, type RefObject } from "react";
import { IconButton } from "./Button";
import type { IconName } from "./Icon";

export interface HomePage {
  name: string;
  /** The page shown. */
  current?: boolean;
  /** Its glyph: an icon, or `glyph`, what to draw in its place (with `className` on its button). */
  icon?: IconName;
  glyph?: ReactNode;
  className?: string;
  /** Opens it. Without one it shows faint and a press does nothing. */
  open?: () => void;
  /** Its page isn't there yet: it says so. */
  soon?: boolean;
}

/** Home's pages over the dock: a bar like the header's, a glyph each, with the shown one filled. */
export function HomeTabs({ pages }: { pages: HomePage[] }) {
  return (
    <nav className="float-bar home-tabs" aria-label="Home">
      {pages.map((p) => (
        <IconButton
          key={p.name}
          label={p.soon ? `${p.name}, coming soon` : p.name}
          tip={p.soon ? `${p.name}: coming soon` : p.name}
          icon={p.icon}
          className={p.className}
          aria-current={p.current ? "page" : undefined}
          aria-disabled={(!p.open && !p.current) || undefined}
          onClick={p.open}
        >
          {p.glyph}
        </IconButton>
      ))}
    </nav>
  );
}

/**
 * How many rows Home's icons take on a desktop, where they fill columns from the top right, as a Mac's: as many as
 * fit between the header and the dock. With more icons than those columns hold across the page, as many rows as hold
 * them all, and Home scrolls. The cell's size is the stylesheet's (.home-grid --cell-w, --cell-h).
 */
export function useDeskRows(home: RefObject<HTMLElement | null>, grid: RefObject<HTMLUListElement | null>, count: number, on: boolean): number | undefined {
  const [rows, setRows] = useState<number>();
  const [, resized] = useReducer((n: number) => n + 1, 0);
  // With every render of Home: what is above its icons may have changed.
  useLayoutEffect(() => {
    const ul = grid.current;
    const pane = home.current?.parentElement;
    if (!on || !ul || !home.current || !pane) return setRows(undefined);
    const px = (el: Element, prop: string) => parseFloat(getComputedStyle(el).getPropertyValue(prop)) || 0;
    const cellW = px(ul, "--cell-w");
    const cellH = px(ul, "--cell-h");
    if (!cellW || !cellH) return setRows(undefined);
    const room =
      pane.clientHeight -
      px(pane, "padding-top") -
      px(pane, "padding-bottom") -
      (ul.getBoundingClientRect().top - home.current.getBoundingClientRect().top) -
      (home.current.querySelector<HTMLElement>(".dock-area")?.offsetHeight ?? 0) -
      px(home.current, "padding-bottom");
    const fit = Math.max(1, Math.floor(room / cellH));
    const across = Math.max(1, Math.floor(ul.clientWidth / cellW));
    setRows(Math.max(fit, Math.ceil(count / across)));
  });
  // And when the pane's size changes.
  useEffect(() => {
    const pane = home.current?.parentElement;
    if (!on || !pane) return;
    const watch = new ResizeObserver(resized);
    watch.observe(pane);
    return () => watch.disconnect();
  }, [home, on]);
  return rows;
}
