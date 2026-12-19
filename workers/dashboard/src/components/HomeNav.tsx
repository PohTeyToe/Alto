// Home's own bar, in the pane's bottom left corner: the library and Home's tips, in a bar like the header's.
import type { ReactNode } from "react";
import { IconButton } from "./Button";
import type { IconName } from "./Icon";

export interface HomePage {
  name: string;
  /** Its glyph: an icon, or `glyph`, what to draw in its place. */
  icon?: IconName;
  glyph?: ReactNode;
  /** Whether it is on, and what a press does: turns it on, or off. */
  on: boolean;
  turn: () => void;
}

/** The bar: a button each, the kit's blue while it is on, as the header's are (styles.css .float-bar). */
export function HomeTabs({ pages }: { pages: HomePage[] }) {
  return (
    <div className="float-bar home-tabs" role="group" aria-label="Home">
      {pages.map((p) => (
        <IconButton key={p.name} label={p.name} tip={p.name} icon={p.icon} aria-pressed={p.on} onClick={p.turn}>
          {p.glyph}
        </IconButton>
      ))}
    </div>
  );
}
