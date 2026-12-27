// The sidebar: the active documentation section (Guides, API reference or Examples) as a file tree (@pierre/trees).
// Folders collapse; the open page is selected, and picking one opens it in the URL.
import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useState } from "react";
import { API, CONCEPTS, type DocPage } from "./Docs.tsx";
import { examples, type Example } from "./examples.ts";

/** An example's row in the Examples tree. */
export const pathOf = (e: Example) => `${e.area}/${e.title}`;
/** A doc page's row in the Concepts tree. */
export const docPathOf = (d: DocPage) => `${d.group ? `${d.group}/` : ""}${d.title}`;

const sectionRows: Record<"concepts" | "api" | "examples", { path: string; slug: string }[]> = {
  concepts: CONCEPTS.map((d) => ({ path: docPathOf(d), slug: d.slug })),
  api: API.map((d) => ({ path: docPathOf(d), slug: d.slug })),
  examples: examples.map((e) => ({ path: pathOf(e), slug: e.slug })),
};

/** A row's place in its section: a folder by its first page, a page by itself. */
function order(rows: readonly { path: string }[], row: string): number {
  const path = row.replace(/\/$/, "");
  return rows.findIndex((r) => r.path === path || r.path.startsWith(`${path}/`));
}

/** `section`: the selected doc type; `current`: the open page's row within that section. */
export function Sidebar({ section, current }: { section: "concepts" | "api" | "examples"; current: string }) {
  const rows = sectionRows[section];
  const [bySlug] = useState(() => new Map(rows.map((r) => [r.path, r.slug] as const)));
  const { model } = useFileTree({
    paths: rows.map((r) => r.path),
    sort: (a, b) => order(rows, a.path) - order(rows, b.path),
    initialExpansion: "open",
    initialSelectedPaths: [current],
    onSelectionChange: (selected) => {
      const slug = selected.map((p) => bySlug.get(p)).find(Boolean);
      if (slug && location.hash.split("/")[1] !== slug) location.hash = `#/${slug}`;
    },
  });
  // A page opened by the URL (the phone's picker, a link, Back) is the one selected.
  useEffect(() => {
    for (const p of model.getSelectedPaths()) if (p !== current) model.getItem(p)?.deselect();
    if (!model.getSelectedPaths().includes(current)) model.getItem(current)?.select();
  }, [model, current]);
  return <FileTree model={model} className="tree" aria-label="Navigation" />;
}
