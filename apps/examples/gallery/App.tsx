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

export function App() {
  const route = useRoute();
  const example = examples.find((e) => e.slug === route.slug) ?? examples[0];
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
        <div className="panes">
          <section className="pane app-pane" aria-label="Running app">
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
          <Source example={example} file={route.file} />
        </div>
      </main>
    </div>
  );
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

function Source({ example, file }: { example: Example; file?: string }) {
  const [files, setFiles] = useState<SourceFile[]>(example.files);
  const [html, setHtml] = useState<string>();
  const current = files.find((f) => f.path === file) ?? files[0];
  useEffect(() => {
    let live = true;
    filesOf(example).then((f) => live && setFiles(f));
    return () => {
      live = false;
    };
  }, [example]);
  useEffect(() => {
    let live = true;
    setHtml(undefined);
    current
      .load()
      .then((text) => highlight(text, current.path))
      .then((h) => live && setHtml(h))
      .catch((e: unknown) => live && setHtml(`<pre class="error">${String(e)}</pre>`));
    return () => {
      live = false;
    };
  }, [current]);
  return (
    <section className="pane source-pane" aria-label="Source">
      <div className="tabs" role="tablist" aria-label="Files">
        {files.map((f) => (
          <a
            key={f.path}
            role="tab"
            aria-selected={f === current}
            href={`#/${example.slug}/${f.path}`}
            className={f.path.startsWith("../") ? "shared" : undefined}
          >
            {f.path}
          </a>
        ))}
      </div>
      {/* Shiki's output, from the example's own files. */}
      <div className="code" role="tabpanel" dangerouslySetInnerHTML={{ __html: html ?? "<p class='muted pad'>Loading…</p>" }} />
    </section>
  );
}

/** README prose: paragraphs and "- " lists, with `code` and [links](url). A relative link opens that file's tab. */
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
