import { Boundary } from "alto-ui/boundary";
import { htmlTooMuch, plainTags, tooMuch } from "alto-ui/markdown-limits";
import DOMPurify from "dompurify";
import { marked, type Token, type TokensList } from "marked";
import { useMemo } from "react";
import { isReviewBlockLang, type ReviewBlockLang } from "../../src/review-blocks";
import { cn } from "./lib/utils";
import { ReviewBlockView } from "./review-blocks";
import { sanitizer } from "./sanitize";

const clean = sanitizer(DOMPurify);

type Part = { kind: "md"; tokens: Token[] } | { kind: "block"; lang: ReviewBlockLang; body: string };

type Props = { text: string; className?: string };

/** Markdown with the summary's ```nomos-api-diff blocks drawn as components; its text as it was written, where it is too much to draw or can't be. */
export function Markdown(props: Props) {
  const { text, className } = props;
  const much = useMemo(() => tooMuch(text), [text]);
  const written = <p className={cn("[overflow-wrap:anywhere] whitespace-pre-wrap", className)}>{text}</p>;
  if (much) return written;
  return (
    <Boundary of={text} instead={written}>
      <Drawn {...props} />
    </Boundary>
  );
}

/** How long the HTML of all a text's parts may be together: an address written once is copied for each link to it. */
const PAGE_MAX = 2 * 1024 * 1024;

/** What marked made, cleaned; throws where that is more than a page draws. */
function cleaned(html: string, past: (length: number) => boolean): string {
  if (htmlTooMuch(html) || past(html.length)) throw new Error("Too much Markdown to draw.");
  return clean(plainTags(html));
}

function Drawn({ text, className }: Props) {
  const parts = useMemo(() => {
    const tokens = marked.lexer(text, { gfm: true });
    const out: Part[] = [];
    for (const t of tokens) {
      if (t.type === "code" && isReviewBlockLang(t.lang ?? "")) out.push({ kind: "block", lang: t.lang as ReviewBlockLang, body: t.text });
      else {
        const last = out.at(-1);
        if (last?.kind === "md") last.tokens.push(t);
        else out.push({ kind: "md", tokens: [t] });
      }
    }
    let left = PAGE_MAX;
    return out.map((p) =>
      p.kind === "md" ? { ...p, html: cleaned(marked.parser(Object.assign(p.tokens, { links: (tokens as TokensList).links }) as TokensList), (n) => (left -= n) < 0) } : p,
    );
  }, [text]);
  return (
    <div className={cn("[&>*+*]:mt-[0.75em]", className)}>
      {parts.map((p, i) =>
        p.kind === "block" ? (
          <ReviewBlockView key={i} lang={p.lang} body={p.body} className="my-4" />
        ) : (
          <div key={i} className="md" dangerouslySetInnerHTML={{ __html: (p as { html: string }).html }} />
        ),
      )}
    </div>
  );
}
