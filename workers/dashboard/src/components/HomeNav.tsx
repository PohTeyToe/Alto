// Home's pages (Home, Chat, Files, Apps, Cloud and Bots) on a phone: a bar of glyphs over the dock, where a phone's
// home screen has Search.
import type { ReactNode } from "react";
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
