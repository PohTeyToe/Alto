// Guides and examples in the standalone site and the Alto shell. Only this reader loads the articles.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ArticleBody } from "../../../apps/examples/gallery/Article.tsx";
import docs from "virtual:docs";
import articles from "virtual:doc-articles";
import { Demos } from "./Demos";
import { DocSearch } from "./DocSearch";
import { docPath, markdownPath, plainPress, SECTIONS, toHeading, type Category, type Doc } from "./doc-list";
import { Button, CodeBlock, Icon } from "./ds";
import type { Strings } from "./strings";

type Go = (path: string) => void;

const sections = (Object.keys(SECTIONS) as Category[]).map((key) => {
  const groups = new Map<string, Doc[]>();
  for (const doc of docs) {
    if (doc.category !== key) continue;
    if (!groups.has(doc.group)) groups.set(doc.group, []);
    groups.get(doc.group)!.push(doc);
  }
  return { key, ...SECTIONS[key], groups: [...groups] };
});

const starts = [
  { slug: "first-board", title: "Try Alto", text: "Make a board and find it again. No account needed.", icon: "sticky-note-01" },
  { slug: "build-an-app", title: "Build an app", text: "Start in the browser or use your own editor.", icon: "computer-terminal-01" },
  { slug: "troubleshooting", title: "Get help", text: "Find a missing file or get back to work if a save fails.", icon: "customer-support" },
];

function Group({ name, items, current }: { name: string; items: Doc[]; current?: Doc }) {
  return (
    <div className="ex-guide-group">
      <h3>{name}</h3>
      <ul>
        {items.map((d) => <li key={d.slug}><a href={docPath(d)} data-doc aria-current={d === current ? "page" : undefined}>{d.title}</a></li>)}
      </ul>
    </div>
  );
}

function Index({ t, go, missing }: { t: Strings; go: Go; missing: boolean }) {
  return (
    <div className="ex-explore ex-library">
      <header className="ex-library-head">
        <div>
          <h1>Alto docs</h1>
          <p>{missing ? "We couldn’t find that page. Search the docs or choose a guide below." : "Learn your way around Alto and make apps of your own."}</p>
        </div>
        <DocSearch go={go} />
      </header>
      <div className="ex-starts">
        {starts.map(({ slug, title, text, icon }) => (
          <a key={slug} href={`/docs/${slug}`} data-doc>
            <span className="ex-doc-icon"><Icon name={icon} size={21} /></span>
            <span>{title}<small>{text}</small></span>
            <Icon name="arrow-right-02" size={17} />
          </a>
        ))}
      </div>
      <nav className="ex-jumps" aria-label="Guide sections">
        {sections.map(({ key, title }) => <a key={key} href={`#${key}`}>{title}</a>)}
        <a href="#ex-demos">{t.demos}</a>
      </nav>
      {sections.map(({ key, title, groups }) => (
        <section className="ex-library-section" key={key} aria-labelledby={key}>
          <h2 id={key}>{title}</h2>
          <div>{groups.map(([name, items]) => <Group key={name} name={name} items={items} />)}</div>
        </section>
      ))}
      <Demos t={t} />
    </div>
  );
}

function Sidebar({ doc, go }: { doc: Doc; go: Go }) {
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const box = nav.current;
    const item = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (box && item) {
      const offset = item.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (offset < 0 || offset + item.offsetHeight > box.clientHeight) box.scrollTop += offset - box.clientHeight / 3;
    }
  }, [doc]);
  return (
    <div className="ex-chapters">
      <a className="ex-docs-back" href="/docs" data-doc><Icon name="arrow-left-02" size={16} /> All docs</a>
      <DocSearch go={go} />
      <nav ref={nav} aria-label="Alto guides">
        {sections.map(({ key, title, groups, icon }) => (
          <details key={key} open={doc.category === key}>
            <summary><Icon name={icon} size={17} />{title}<Icon name="arrow-down-01" size={14} /></summary>
            {groups.map(([name, items]) => <Group key={name} name={name} items={items} current={doc} />)}
          </details>
        ))}
      </nav>
    </div>
  );
}

function Outline({ doc }: { doc: Doc }) {
  const [current, setCurrent] = useState("");
  useEffect(() => {
    const headings = [...doc.headings].reverse().map(({ id }) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    if (!headings.length) return;
    const scroller = headings[0].closest(".main") ?? window;
    const update = () => {
      const line = (scroller instanceof Element ? scroller.getBoundingClientRect().top : 0) + 120;
      setCurrent(headings.find((h) => h.getBoundingClientRect().top <= line)?.id ?? "");
    };
    scroller.addEventListener("scroll", update, { passive: true });
    update();
    return () => scroller.removeEventListener("scroll", update);
  }, [doc]);
  if (!doc.headings.length) return null;
  return (
    <nav className="ex-outline" aria-label="On this page">
      <span>On this page</span>
      {doc.headings.map(({ id, title, level }) => (
        <a key={id} href={`#${id}`} aria-current={current === id ? "location" : undefined} data-level={level}
          onClick={(e) => { if (plainPress(e)) e.currentTarget.closest("details")?.removeAttribute("open"); }}>{title}</a>
      ))}
    </nav>
  );
}

function Markdown({ doc }: { doc: Doc }) {
  const [state, setState] = useState<"ready" | "copying" | "done" | "manual">("ready");
  const path = markdownPath(doc);
  useEffect(() => {
    if (state !== "done") return;
    const timeout = setTimeout(() => setState("ready"), 2000);
    return () => clearTimeout(timeout);
  }, [state]);
  async function copy() {
    setState("copying");
    try {
      const raw = fetch(path).then(async (res) => {
        if (!res.ok) throw new Error();
        const text = await res.text();
        if (!text.startsWith("# ")) throw new Error();
        return new Blob([text], { type: "text/plain" });
      });
      if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
        // Keep the clipboard write inside the click on browsers that require it, including Safari.
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": raw })]);
      } else {
        const text = await (await raw).text();
        await navigator.clipboard.writeText(text);
      }
      setState("done");
    } catch {
      setState("manual");
    }
  }
  return (
    <div className="ex-doc-tools">
      {doc.download && <a href={doc.download} download><Icon name="file-zip" size={16} />Download project</a>}
      <Button size="sm" variant="ghost" icon={state === "done" ? "tick-02" : "copy-01"} disabled={state === "copying"} onClick={copy}>
        {state === "done" ? "Copied" : "Copy Markdown"}
      </Button>
      <a href={path} target="_blank" rel="noopener"><Icon name="file-01" size={16} />View Markdown</a>
      {state === "manual" && <span role="status">Open View Markdown to copy the text.</span>}
    </div>
  );
}

const LANGUAGES: Record<string, string> = { sh: "Terminal", js: "JavaScript", jsx: "JSX", ts: "TypeScript", tsx: "TSX", json: "JSON", html: "HTML", css: "CSS", text: "Text" };

function decorateBlock(el: Element, i: number) {
  if (el.matches("pre.doc-code")) {
    const [lang, file] = (el.getAttribute("data-language") || "").split(/\s+/, 2);
    return <CodeBlock key={i} title={file ?? LANGUAGES[lang] ?? lang} code={el.textContent} plain={lang === "text"} />;
  }
  if (el.matches("h2, h3")) {
    const Heading = el.tagName === "H2" ? "h2" : "h3";
    return (
      <Heading key={i} id={el.id} tabIndex={-1}>
        <span dangerouslySetInnerHTML={{ __html: el.innerHTML }} />
        <a href={`#${el.id}`} aria-label={`Link to ${el.textContent}`}><Icon name="link-01" size={16} /></a>
      </Heading>
    );
  }
}

function Article({ doc, go }: { doc: Doc; go: Go }) {
  const group = docs.filter((p) => p.category === doc.category);
  const i = group.indexOf(doc);
  const before = group[i - 1], after = group[i + 1];
  return (
    <div className="ex-reader">
      <Sidebar doc={doc} go={go} />
      <article className="ex-doc ex-prose" key={doc.slug}>
        <header>
          <div className="ex-doc-meta">{doc.group} <span>·</span> {doc.minutes} min read</div>
          <h1>{doc.title}</h1>
          {doc.headings.length > 0 && (
            <details className="ex-outline-small">
              <summary>On this page<Icon name="arrow-down-01" size={14} /></summary>
              <Outline doc={doc} />
            </details>
          )}
          {doc.download && <a className="ex-download" href={doc.download} download><Icon name="file-zip" size={17} />Download project</a>}
        </header>
        <ArticleBody html={articles[doc.slug]} enhance={decorateBlock} />
        <div className="ex-tools-small"><Markdown doc={doc} /></div>
        <nav className="ex-next" aria-label="Adjacent guides">
          {before && <a href={docPath(before)} data-doc rel="prev"><small><Icon name="arrow-left-02" size={15} />Previous</small>{before.title}</a>}
          {after && <a href={docPath(after)} data-doc rel="next"><small>Next<Icon name="arrow-right-02" size={15} /></small>{after.title}</a>}
        </nav>
      </article>
      <aside className="ex-guide-side" key={`aside-${doc.slug}`}>
        <Outline doc={doc} />
        <Markdown doc={doc} />
      </aside>
    </div>
  );
}

export default function Docs({ doc, t, go, missing }: { doc?: Doc; t: Strings; go: Go; missing: boolean }) {
  useLayoutEffect(() => toHeading(location.hash), [doc]);
  function follow(e: MouseEvent) {
    const href = plainPress(e) && (e.target as Element).closest("a[data-doc]")?.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    go(href);
  }
  return (
    <div className="ex-docs" lang="en" data-deploy-check="docs" onClick={follow}>
      {doc ? <Article doc={doc} go={go} /> : <Index t={t} go={go} missing={missing} />}
    </div>
  );
}
