// The sidebar: the examples as a file tree (@pierre/trees, as Source's), one folder per feature area and each example a
// file in it, in the areas' and examples' own order. Folders collapse; the open example is selected, and picking one
// opens it in the URL.
import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useState } from "react";
import { examples, type Example } from "./examples.ts";

const pathOf = (e: Example) => `${e.area}/${e.title}`;

/** A row's place in the examples' own order: an area by its first example, an example by itself. */
function order(row: string): number {
  const path = row.replace(/\/$/, "");
  return examples.findIndex((e) => pathOf(e) === path || pathOf(e).startsWith(`${path}/`));
}

export function Sidebar({ current }: { current: Example }) {
  const [bySlug] = useState(() => new Map(examples.map((e) => [pathOf(e), e.slug])));
  const { model } = useFileTree({
    paths: examples.map(pathOf),
    sort: (a, b) => order(a.path) - order(b.path),
    initialExpansion: "open",
    initialSelectedPaths: [pathOf(current)],
    onSelectionChange: (selected) => {
      const slug = selected.map((p) => bySlug.get(p)).find(Boolean);
      if (slug && location.hash.split("/")[1] !== slug) location.hash = `#/${slug}`;
    },
  });
  // An example opened by the URL (the phone's picker, a link, Back) is the one selected.
  useEffect(() => {
    const path = pathOf(current);
    for (const p of model.getSelectedPaths()) if (p !== path) model.getItem(p)?.deselect();
    if (!model.getSelectedPaths().includes(path)) model.getItem(path)?.select();
  }, [model, current]);
  return <FileTree model={model} className="tree" aria-label="Examples" />;
}
