import type { ReactNode } from "react";

/**
 * What a list of apps shows when it has none yet (the design system's Empty): a dashed box that takes the room left,
 * with a title and a line under it.
 */
export function AppsEmpty({ title, children }: { title: string; children: ReactNode }) {
  return (
    // Apps, none yet: a box over the room left, dashed in the line colour, with a title and a line under it.
    <div className="apps-empty flex-1 min-w-0 flex flex-col items-center justify-center gap-2 py-12 px-6 [border:1px_dashed_var(--border)] rounded-lg text-center text-balance text-body leading-body text-muted-foreground [&_b]:text-heading [&_b]:leading-heading [&_b]:font-book [&_b]:text-foreground [&_p]:max-w-90 [&_p]:m-0 [&&.apps-empty]:[&_p]:text-ui [&&.apps-empty]:[&_p]:leading-ui">
      <b>{title}</b>
      <p>{children}</p>
    </div>
  );
}
