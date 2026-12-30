// Everything about Alto on one page: what it gives an app, each a live demo with its code, its apps by their widgets, and all
// its docs, examples and reference, which open here. A chunk of its own, loaded with the first visit.
import { findByName } from "alto-ui/find";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import docs from "virtual:docs";
import { SECTIONS, type Category, type Doc } from "../../../../workers/dashboard/explore/doc-list";
import { Grid } from "../../../kit/src/components";
import type { Pieces } from "../../../kit/shared/pieces";
import { DRAWN, WIDGETS } from "../widgets";
import { APPS, appHref } from "./apps";
import { Article } from "./article";
import { DEMOS_DRAWN } from "./demos";
import { DEMOS } from "./demos/list";
import { altoHref } from "./route";
import "./alto.css";

const APP_OF = new Map(APPS.map(([widget, name, app]) => [widget, { name, app }]));
const APP_PIECES: Pieces = APPS.flatMap(([widget, name]) => WIDGETS.filter(([file]) => file === widget).map(([file, , about, stage]): Pieces[number] => [file, name, about, stage]));

const openApp = (widget: string) => {
  const { name, app } = APP_OF.get(widget)!;
  return (
    <a className="alto-open" href={appHref(app)} target="_blank" rel="noopener noreferrer">
      Open {name}
    </a>
  );
};

/** A category's docs, in the order they are read, by their group. */
const groupsOf = (all: Doc[]) => [...new Set(all.map((d) => d.group))].map((group) => [group, all.filter((d) => d.group === group)] as const);

function Part({ id, title, about, children }: { id: string; title: string; about: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-name`}>
      <div className="about lead">
        <h2 id={`${id}-name`}>{title}</h2>
        <p>{about}</p>
      </div>
      {children}
    </section>
  );
}

const ABOUT: Record<Category, string> = {
  use: "For everyone: making files, sharing them, and working with agents.",
  build: "From an empty folder to a published app.",
  examples: "Small apps to run and copy. Each has the file that matters and the commands to run it.",
  api: "Every call in the SDK, the shell and the CLI, and the file format.",
};

function Docs({ category, found }: { category: Category; found: Doc[] }) {
  const groups = groupsOf(found.filter((d) => d.category === category));
  if (!groups.length) return null;
  return (
    <Part id={`alto-${category}`} title={SECTIONS[category].title} about={ABOUT[category]}>
      <div className="grid is-roomy">
        {groups.map(([group, pages]) => (
          <section key={group} className="cell" aria-label={group}>
            <h3>{group}</h3>
            <ul className="alto-rows">
              {pages.map((doc) => (
                <li key={doc.slug}>
                  <a className="alto-row" href={altoHref(doc.slug)}>
                    <span>{doc.title}</span>
                    <small>{doc.summary}</small>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Part>
  );
}

const PARTS: [id: string, name: string][] = [["alto-demos", "Demos"], ["alto-apps", "Apps"], ...(Object.keys(SECTIONS) as Category[]).map((c): [string, string] => [`alto-${c}`, SECTIONS[c].title])];

function All({ query }: { query: string }) {
  const asked = query.trim();
  const demos = findByName(DEMOS, asked, ([, name, about]) => `${name} ${about}`);
  const apps = findByName(APP_PIECES, asked, ([, name]) => name);
  // A doc is found by its headings too, after those found by their names.
  const pages = findByName(docs, asked, (d) => [d.title, d.group, d.summary, ...d.headings.map((h) => h.title)].join(" "));
  if (!demos.length && !apps.length && !pages.length) return <p className="registry-none">Nothing about “{asked}”.</p>;
  return (
    <>
      {!asked && (
        <div className="about lead alto-lead">
          <p>Alto is a desktop in your browser, for web apps that are files. Here is all of it: what it gives an app, live, the apps made with it, and every page of its docs.</p>
          <nav aria-label="On this page">
            {PARTS.map(([id, name]) => (
              <button key={id} type="button" className="outline-btn" onClick={() => document.getElementById(id)?.scrollIntoView()}>
                {name}
              </button>
            ))}
          </nav>
        </div>
      )}
      {demos.length > 0 && (
        <Part id="alto-demos" title="Demos" about="What Alto gives an app. Each one really runs here, on this registry.">
          <Grid pieces={demos} own={DEMOS_DRAWN} />
        </Part>
      )}
      {apps.length > 0 && (
        <Part id="alto-apps" title="Apps" about="Some of Alto’s apps, each by its widget. What they show is made up, but for Shiplog and PR Summaries, which read GitHub.">
          <Grid pieces={apps} own={DRAWN} foot={openApp} />
        </Part>
      )}
      {(Object.keys(SECTIONS) as Category[]).map((category) => (
        <Docs key={category} category={category} found={pages} />
      ))}
    </>
  );
}

export default function AltoPage({ query, slug, heading }: { query: string; slug?: string; heading?: string }) {
  const main = useRef<HTMLElement>(null);
  /** How far down the list was, for the way back from a doc. */
  const down = useRef(0);
  useLayoutEffect(() => {
    if (!slug) main.current!.scrollTo(0, down.current);
  }, [slug]);
  const asked = useRef(query);
  useLayoutEffect(() => {
    if (asked.current === query) return;
    asked.current = query;
    main.current!.scrollTo(0, 0);
  }, [query]);
  return (
    <main ref={main} className="page is-kit" onScroll={(e) => !slug && (down.current = e.currentTarget.scrollTop)}>
      {slug ? (
        <Article key={slug} slug={slug} heading={heading} />
      ) : (
        <>
          <h1 className="sr-only">Alto</h1>
          <All query={query} />
        </>
      )}
    </main>
  );
}
