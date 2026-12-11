// The Source tab: the example's codebases as tabs, Host and App, or App alone for an app the gallery embeds itself; under
// them the open codebase's file tree in a narrow column, the open file's code beside it, as Bakeoff shows a run's
// files. Both are Pierre's: the tree is @pierre/trees, the code @pierre/diffs's File (Shiki, light or dark by the
// page's prefers-color-scheme). Loaded on the first visit to a Source tab, so the App tab doesn't pay for them.
import { File } from "@pierre/diffs/react";
import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Codebase, SourceFile } from "./examples.ts";

// Languages Diffs can't tell from the file name.
const LANGS: Record<string, string> = { webmanifest: "json", gitignore: "text" };

// The phone layout (styles.css): code wraps instead of scrolling sideways.
const phone = matchMedia("(max-width: 760px)");
const subscribe = (fn: () => void) => {
  phone.addEventListener("change", fn);
  return () => phone.removeEventListener("change", fn);
};

export default function Source({ slug, codebases, file }: { slug: string; codebases: Codebase[]; file: SourceFile }) {
  const open = codebases.find((c) => c.files.includes(file)) ?? codebases[0];
  const files = open.files;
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
      <div className="codebases" role="tablist" aria-label="Codebase">
        {codebases.map((c) => (
          <a key={c.dir} role="tab" aria-selected={c === open} href={`#/${slug}/${c.files[0].path}`}>
            {c.label} <span className="muted">{c.dir}/</span>
          </a>
        ))}
        <span className="muted note">
          {codebases.length > 1 ? "two packages: the host page, and the app it embeds" : "the app alone: this gallery is its host"}
        </span>
      </div>
      <div className="source-body">
        <aside className="files">
          <Files key={open.dir} slug={slug} codebase={open} current={file} />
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
      </div>
    </section>
  );
}

/**
 * One codebase's files as a tree, rooted at its folder, every folder open. Picking a file opens it in the URL, and the
 * URL picks the file.
 */
function Files({ slug, codebase, current }: { slug: string; codebase: Codebase; current: SourceFile }) {
  const prefix = `${codebase.dir}/`;
  const [paths] = useState(() => codebase.files.map((f) => f.path.slice(prefix.length)));
  const own = current.path.slice(prefix.length);
  const { model } = useFileTree({
    paths,
    initialExpansion: "open",
    initialSelectedPaths: [own],
    onSelectionChange: (selected) => {
      const path = selected.find((p) => paths.includes(p));
      if (path && location.hash !== `#/${slug}/${prefix}${path}`) location.hash = `#/${slug}/${prefix}${path}`;
    },
  });
  // A file opened by the URL (a README link, the phone's picker, Back) is the one selected.
  useEffect(() => {
    for (const path of model.getSelectedPaths()) if (path !== own) model.getItem(path)?.deselect();
    if (!model.getSelectedPaths().includes(own)) model.getItem(own)?.select();
  }, [model, own]);
  return <FileTree model={model} className="tree" aria-label="Files" />;
}
