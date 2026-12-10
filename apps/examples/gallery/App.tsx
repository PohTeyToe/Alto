import { Component, Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { examples, filesOf, type Example, type HostModule, type SourceFile } from "./examples.ts";
import { highlight } from "./highlight.ts";

// The route is the hash: #/<slug>, or #/<slug>/<file path> to open one file ("#/hello/app/main.tsx").
function useRoute(): { slug: string; file?: string } {
  const hash = useSyncExternalStore(
    (fn) => {
      addEventListener("hashchange", fn);
      return () => removeEventListener("hashchange", fn);
    },
    () => location.hash,
  );
  const [slug = "", ...file] = decodeURIComponent(hash.replace(/^#\/?/, "")).split("/");
  return { slug, file: file.length ? file.join("/") : undefined };
}

// The page: the examples in the sidebar; the open one's README, then two tabs, App (the running app, the default) and
// Source (its file tree beside the open file's code, as Bakeoff shows a run's files). A file in the URL opens Source.
export function App() {
  const route = useRoute();
  const example = examples.find((e) => e.slug === route.slug) ?? examples[0];
  const files = useFiles(example);
  const current = files.find((f) => f.path === route.file) ?? files[0];
  const tab: Tab = route.file ? "source" : "app";
  useEffect(() => {
    document.title = `${example.title} · appOS examples`;
  }, [example]);
  return (
    <div className="layout">
      <header className="top">
        <a className="brand" href="#/">
          appOS examples
        </a>
        <select
          className="picker"
          aria-label="Example"
          value={example.slug}
          onChange={(e) => (location.hash = `#/${e.target.value}`)}
        >
          {examples.map((e) => (
            <option key={e.slug} value={e.slug}>
              {e.title}
            </option>
          ))}
        </select>
      </header>
      <nav className="side" aria-label="Examples">
        {examples.map((e) => (
          <a key={e.slug} href={`#/${e.slug}`} aria-current={e === example ? "page" : undefined}>
            {e.title}
          </a>
        ))}
      </nav>
      <main className="content" key={example.slug}>
        <h1>{example.title}</h1>
        <Prose text={example.body} slug={example.slug} />
        <div className="tabs" role="tablist" aria-label="View">
          <a role="tab" id="tab-app" aria-selected={tab === "app"} aria-controls="panel-app" href={`#/${example.slug}`}>
            App
          </a>
          <a
            role="tab"
            id="tab-source"
            aria-selected={tab === "source"}
            aria-controls="panel-source"
            href={`#/${example.slug}/${current.path}`}
          >
            Source
          </a>
        </div>
        {/* The app stays mounted under the Source tab, so it keeps its state while you read its code. */}
        <section className="pane app-pane" id="panel-app" role="tabpanel" aria-labelledby="tab-app" hidden={tab !== "app"}>
          <div className="pane-head">
            <span>App</span>
            <span className="muted">embedded with @assistant-ui/appos</span>
          </div>
          <div className="app-body">
            <HostBoundary>
              <Host example={example} />
            </HostBoundary>
          </div>
        </section>
        {tab === "source" && <Source slug={example.slug} files={files} file={current} />}
      </main>
    </div>
  );
}

type Tab = "app" | "source";

/** The example's own files at once, then with the shared files they name once those are found (filesOf). */
function useFiles(example: Example): SourceFile[] {
  const [found, setFound] = useState<{ example: Example; files: SourceFile[] }>();
  useEffect(() => {
    let live = true;
    filesOf(example).then((files) => live && setFound({ example, files }));
    return () => {
      live = false;
    };
  }, [example]);
  return found?.example === example ? found.files : example.files;
}

function Host({ example }: { example: Example }) {
  const [mod, setMod] = useState<HostModule>();
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    example.host().then((m) => live && setMod(m));
    return () => {
      live = false;
    };
  }, [example]);
  useEffect(() => {
    if (mod?.mount && el.current) return mod.mount(el.current);
  }, [mod]);
  if (!mod) return <p className="muted pad">Loading…</p>;
  if (mod.default) return <mod.default />;
  return <div ref={el} className="mount" />;
}

class HostBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? <p className="error pad">{this.state.error.message}</p> : this.props.children;
  }
}

/** A file outside the example's folder ("../app.css") and its path under examples/ ("app.css"). */
const SHARED = "../";
const isShared = (f: SourceFile) => f.path.startsWith(SHARED);

/** Where a file shows: its path in the example, or under examples/ for a shared one. */
const shownPath = (f: SourceFile) => (isShared(f) ? `examples/${f.path.slice(SHARED.length)}` : f.path);

/** The Source tab: the example's file tree in a narrow column, the open file's code beside it. */
function Source({ slug, files, file }: { slug: string; files: SourceFile[]; file: SourceFile }) {
  const [html, setHtml] = useState<string>();
  useEffect(() => {
    let live = true;
    setHtml(undefined);
    file
      .load()
      .then((text) => highlight(text, file.path))
      .then((h) => live && setHtml(h))
      .catch((e: unknown) => live && setHtml(`<pre class="error">${String(e)}</pre>`));
    return () => {
      live = false;
    };
  }, [file]);
  return (
    <section className="pane source-pane" id="panel-source" role="tabpanel" aria-labelledby="tab-source">
      <aside className="files">
        <Files slug={slug} files={files} current={file} />
      </aside>
      <div className="file">
        <div className="pane-head file-head">
          <FileIcon />
          <span className="path">{shownPath(file)}</span>
          {/* On a phone the tree column is hidden; this picks the file instead. */}
          <select
            className="file-picker"
            aria-label="File"
            value={file.path}
            onChange={(e) => (location.hash = `#/${slug}/${e.target.value}`)}
          >
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {shownPath(f)}
              </option>
            ))}
          </select>
        </div>
        {/* Shiki's output, from the example's own files. */}
        <div className="code" dangerouslySetInnerHTML={{ __html: html ?? "<p class='muted pad'>Loading…</p>" }} />
      </div>
    </section>
  );
}

type Folder = { name: string; folders: Map<string, Folder>; files: { name: string; file: SourceFile }[] };

/** Files as folders, by `pathOf` each. */
function treeOf(files: SourceFile[], pathOf: (f: SourceFile) => string): Folder {
  const root: Folder = { name: "", folders: new Map(), files: [] };
  for (const file of files) {
    const parts = pathOf(file).split("/");
    let at = root;
    for (const part of parts.slice(0, -1)) {
      let next = at.folders.get(part);
      if (!next) at.folders.set(part, (next = { name: part, folders: new Map(), files: [] }));
      at = next;
    }
    at.files.push({ name: parts[parts.length - 1], file });
  }
  return root;
}

/**
 * The example's files as a tree, in Bakeoff's order: a folder's folders first, by name, then its files. Each opens in
 * the code pane. The files it uses from elsewhere in examples/ follow, as a tree of their own.
 */
function Files({ slug, files, current }: { slug: string; files: SourceFile[]; current: SourceFile }) {
  const indent = (depth: number) => ({ paddingLeft: `${depth * 14 + 8}px` });
  const show = (folder: Folder, depth: number): ReactNode => (
    <>
      {[...folder.folders.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((sub) => (
          <li key={`d:${sub.name}`}>
            <span className="folder" style={indent(depth)}>
              <FolderIcon />
              {sub.name}
            </span>
            <ul>{show(sub, depth + 1)}</ul>
          </li>
        ))}
      {[...folder.files]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ name, file }) => (
          <li key={file.path}>
            <a
              href={`#/${slug}/${file.path}`}
              aria-current={file === current ? "true" : undefined}
              title={file.path}
              style={indent(depth)}
            >
              <FileIcon />
              <span>{name}</span>
            </a>
          </li>
        ))}
    </>
  );
  const shared = files.filter(isShared);
  return (
    <div className="tree" role="group" aria-label="Files">
      <ul>{show(treeOf(files.filter((f) => !isShared(f)), (f) => f.path), 1)}</ul>
      {shared.length > 0 && (
        <>
          <p className="tree-label">From examples/</p>
          <ul>{show(treeOf(shared, (f) => f.path.slice(SHARED.length)), 1)}</ul>
        </>
      )}
    </div>
  );
}

// Lucide's Folder and FileCode icons (ISC license), as Bakeoff's tree uses.
function FolderIcon() {
  return (
    <svg aria-hidden className="icon" viewBox="0 0 24 24">
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg aria-hidden className="icon" viewBox="0 0 24 24">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="m10 13-2 2 2 2" />
      <path d="m14 17 2-2-2-2" />
    </svg>
  );
}

/** README prose: paragraphs and "- " lists, with `code` and [links](url). A relative link opens that file. */
function Prose({ text, slug }: { text: string; slug: string }) {
  const blocks = text.split(/\n\s*\n/).filter((b) => b.trim());
  return (
    <div className="prose">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => l.startsWith("- ")))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.slice(2), slug)}</li>
              ))}
            </ul>
          );
        return <p key={i}>{inline(lines.join(" "), slug)}</p>;
      })}
    </div>
  );
}

function inline(text: string, slug: string): ReactNode[] {
  return text.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      const href = /^([a-z]+:|#)/.test(link[2]) ? link[2] : `#/${slug}/${link[2]}`;
      return (
        <a key={i} href={href}>
          {link[1]}
        </a>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}
