import { Fragment, type ReactNode } from "react";
import { groupsOf } from "./facets";
import { type Entry } from "./files";
import { useBrowse } from "./browse-context";

/** Things in the groups their order makes, each under its name. What Search found is best match first, so it has none. */
export function Grouped({ entries, children }: { entries: Entry[]; children: (entry: Entry) => ReactNode }) {
  const b = useBrowse();
  if (b.query) return entries.map(children);
  return groupsOf(b.index!, entries, b.order.by).map(({ label, entries }) =>
    label ? (
      <div key={label} className="group" role="group" aria-label={label}>
        <p aria-hidden>{label}</p>
        {entries.map(children)}
      </div>
    ) : (
      <Fragment key="">{entries.map(children)}</Fragment>
    ),
  );
}
