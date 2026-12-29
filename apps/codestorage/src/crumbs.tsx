import { cn } from "alto-ui";
import { type ReactNode } from "react";
import { showMarks } from "alto-ui/hidden-marks";
import { openPath } from "./navigation";
import { meta } from "./state";
import { LINK } from "./ui";

/** The repository's name, then each folder of `p` as a link; `tail` (an input) after them. */
export function Crumbs({ p, file, tail }: { p: string; file: boolean; tail?: ReactNode }) {
  const segs = p ? p.split("/") : [];
  const slash = <span className="text-muted-foreground/60">/</span>;
  return (
    <nav aria-label="Path" className="flex min-w-0 flex-wrap items-center gap-1 text-body">
      <button type="button" className={cn(LINK, "font-semibold text-brand")} onClick={() => openPath("", false)}>
        {showMarks(meta.name)}
      </button>
      {segs.map((s, i) => {
        const last = i === segs.length - 1 && !tail;
        return (
          <span key={i} className="contents">
            {slash}
            {last ? (
              <strong className={cn("font-semibold", file && "break-all")}>{showMarks(s)}</strong>
            ) : (
              <button type="button" className={cn(LINK, "text-brand")} onClick={() => openPath(segs.slice(0, i + 1).join("/"), false)}>
                {showMarks(s)}
              </button>
            )}
          </span>
        );
      })}
      {tail && (
        <>
          {slash}
          {tail}
        </>
      )}
    </nav>
  );
}
