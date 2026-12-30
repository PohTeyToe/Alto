// One of Alto's docs, as the website has it (workers/dashboard/explore/guides.ts), in the kit's look.
import { errorText } from "alto-ui/error-text";
import { Skeleton, SkeletonReveal } from "alto-ui/kit";
import { Code } from "alto-ui/kit/code";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import docs from "virtual:docs";
import chapters from "virtual:doc-articles";
import { chapterOf, type Doc } from "../../../../workers/dashboard/explore/doc-list";
import { altoHref } from "./route";

const SITE = "https://alto-os.com";
const FENCE = /<pre class="doc-code" data-language="([^"]*)"><code>([\s\S]*?)<\/code><\/pre>/;
const plain = (html: string) => html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Its links to other docs go to them here, and what only the site has is linked to there. */
const here = (html: string) =>
  html
    .replace(/<a href="\/docs\/([\w-]+)(?:#([\w-]+))?" data-doc/g, (_, slug: string, heading?: string) => `<a href="${altoHref(slug, heading)}"`)
    .replace(/<a href="\/(?!\/)/g, `<a target="_blank" rel="noopener noreferrer" href="${SITE}/`)
    .replace(/<div data-bundle-example>[\s\S]*?<\/div>/g, `<p><a target="_blank" rel="noopener noreferrer" href="${SITE}/docs/file-format#trace-a-request">Look inside a bundle on Alto’s site</a></p>`);

function Body({ html }: { html: string }) {
  /** Words, then a fence's language, with the file's name where it has one, and its code, and so on. */
  const parts = useMemo(() => here(html).split(FENCE), [html]);
  return parts.map((part, i) => {
    // The repo's own Markdown, made into HTML at the build.
    if (i % 3 === 0) return <div key={i} dangerouslySetInnerHTML={{ __html: part }} />;
    if (i % 3 === 1) return null;
    const [language, file] = parts[i - 1]!.split(" ");
    return <Code key={i} code={plain(part).trimEnd()} language={language} title={file} />;
  });
}

const Onward = ({ doc, label }: { doc: Doc; label: string }) => (
  <a className="alto-row" href={altoHref(doc.slug)}>
    <span>{doc.title}</span>
    <small>{label}</small>
  </a>
);

export function Article({ slug, heading }: { slug: string; heading?: string }) {
  const at = docs.findIndex((d) => d.slug === slug);
  const doc = docs[at];
  const [html, setHtml] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!doc) return;
    let gone = false;
    chapters[chapterOf(doc)]!().then(
      (chapter) => !gone && setHtml(chapter.default[slug]),
      (e: unknown) => !gone && setProblem(errorText(e)),
    );
    return () => void (gone = true);
  }, [doc, slug]);
  useLayoutEffect(() => {
    if (html === undefined) return;
    if (heading) root.current!.querySelector(`#${CSS.escape(heading)}`)?.scrollIntoView();
    else root.current!.closest("main")!.scrollTo(0, 0);
  }, [html, heading]);
  if (!doc) return <p className="registry-none">There is no page here. It may have another name now.</p>;
  const before = docs[at - 1];
  const after = docs[at + 1];
  return (
    <article ref={root} className="column alto-article">
      <header>
        <p>{doc.group}</p>
        <h1>{doc.title}</h1>
        <p>
          {doc.minutes} min read ·{" "}
          <a href={`${SITE}/docs/${slug}`} target="_blank" rel="noopener noreferrer">
            Open on Alto’s site
          </a>
          {doc.download && (
            <>
              {" · "}
              <a href={SITE + doc.download} target="_blank" rel="noopener noreferrer">
                Download project
              </a>
            </>
          )}
        </p>
      </header>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        <SkeletonReveal loading={html === undefined} skeleton={<Skeleton width="100%" height={320} radius={16} />}>
          {html !== undefined && (
            <div className="doc">
              <Body html={html} />
            </div>
          )}
        </SkeletonReveal>
      )}
      <nav aria-label="More docs" className="alto-onward">
        {before && <Onward doc={before} label="Before" />}
        {after && <Onward doc={after} label="Next" />}
      </nav>
    </article>
  );
}
