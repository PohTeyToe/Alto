// The sidebar: the examples as a file tree (@pierre/trees, as Source's), one folder per feature area and each example a
// file in it, in the areas' and examples' own order, then the File format page at the top level. Folders collapse; the
// open page is selected, and picking one opens it in the URL.
import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useState } from "react";
import { examples, type Example } from "./examples.ts";
import { FILE_FORMAT } from "./FileFormat.tsx";

/** An example's row in the tree. */
export const pathOf = (e: Example) => `${e.area}/${e.title}`;

/** A row's place: an area by its first example, an example by itself, the File format page after them. */
function order(row: string): number {
  const path = row.replace(/\/$/, "");
  if (path === FILE_FORMAT.title) return examples.length;
  return examples.findIndex((e) => pathOf(e) === path || pathOf(e).startsWith(`${path}/`));
}

/** `current`: the open page's row, an example's pathOf or the File format page's title. */
export function Sidebar({ current }: { current: string }) {
  const [bySlug] = useState(
    () => new Map([...examples.map((e) => [pathOf(e), e.slug] as const), [FILE_FORMAT.title, FILE_FORMAT.slug] as const]),
  );
  const { model } = useFileTree({
    paths: [...examples.map(pathOf), FILE_FORMAT.title],
    sort: (a, b) => order(a.path) - order(b.path),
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
  return <FileTree model={model} className="tree" aria-label="Examples" />;
}
