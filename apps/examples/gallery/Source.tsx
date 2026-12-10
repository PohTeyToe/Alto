// The Source tab: the example's file tree in a narrow column, the open file's code beside it, as Bakeoff shows a run's
// files. Both are Pierre's: the tree is @pierre/trees, the code @pierre/diffs's File (Shiki, light or dark by the
// page's prefers-color-scheme). Loaded on the first visit to a Source tab, so the App tab doesn't pay for them.
import { File } from "@pierre/diffs/react";
import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { SourceFile } from "./examples.ts";

// Languages Diffs can't tell from the file name.
const LANGS: Record<string, string> = { webmanifest: "json", gitignore: "text" };

// The phone layout (styles.css): code wraps instead of scrolling sideways.
const phone = matchMedia("(max-width: 760px)");
const subscribe = (fn: () => void) => {
  phone.addEventListener("change", fn);
  return () => phone.removeEventListener("change", fn);
};

export default function Source({ slug, files, file }: { slug: string; files: SourceFile[]; file: SourceFile }) {
  const [text, setText] = useState<{ file: SourceFile; contents: string } | { file: SourceFile; error: string }>();
  useEffect(() => {
    let live = true;
    file.load().then(
      (contents) => live && setText({ file, contents }),
      (e: unknown) => live && setText({ file, error: String(e) }),
    );
    return () => {
      live = false;
    };
  }, [file]);
  const wrap = useSyncExternalStore(subscribe, () => phone.matches);
  const shown = text?.file === file ? text : undefined;
  const ext = file.path.slice(file.path.lastIndexOf(".") + 1);
  return (
    <section className="pane source-pane" id="panel-source" role="tabpanel" aria-labelledby="tab-source">
      <aside className="files">
        <Files slug={slug} files={files} current={file} />
      </aside>
      <div className="file">
        <div className="pane-head file-head">
          <span className="path">{file.path}</span>
          {/* On a phone the tree column is hidden; this picks the file instead. */}
          <select
            className="file-picker"
            aria-label="File"
            value={file.path}
            onChange={(e) => (location.hash = `#/${slug}/${e.target.value}`)}
          >
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>
        </div>
        <div className="code">
          {!shown ? (
            <p className="muted pad">Loading…</p>
          ) : "error" in shown ? (
            <p className="error pad">{shown.error}</p>
          ) : (
            <File
              file={{ name: file.path, contents: shown.contents, lang: LANGS[ext] }}
              options={{ disableFileHeader: true, themeType: "system", overflow: wrap ? "wrap" : "scroll" }}
            />
          )}
        </div>
      </div>
    </section>
  );
}

/** The example's files as a tree, every folder open. Picking a file opens it in the URL, and the URL picks the file. */
function Files({ slug, files, current }: { slug: string; files: SourceFile[]; current: SourceFile }) {
  const [paths] = useState(() => files.map((f) => f.path));
  const { model } = useFileTree({
    paths,
    initialExpansion: "open",
    initialSelectedPaths: [current.path],
    onSelectionChange: (selected) => {
      const path = selected.find((p) => paths.includes(p));
      if (path && location.hash !== `#/${slug}/${path}`) location.hash = `#/${slug}/${path}`;
    },
  });
  // A file opened by the URL (a README link, the phone's picker, Back) is the one selected.
  useEffect(() => {
    for (const path of model.getSelectedPaths()) if (path !== current.path) model.getItem(path)?.deselect();
    if (!model.getSelectedPaths().includes(current.path)) model.getItem(current.path)?.select();
  }, [model, current]);
  return <FileTree model={model} className="tree" aria-label="Files" />;
}
