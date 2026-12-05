import DOMPurify from "dompurify";
import { marked, type Token, type TokensList } from "marked";
import { useMemo } from "react";
import { isReviewBlockLang, type ReviewBlockLang } from "../../src/review-blocks";
import { cn } from "./lib/utils";
import { ReviewBlockView } from "./review-blocks";

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A" && node.getAttribute("href")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

const clean = (html: string) => DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "form", "button", "textarea", "select"], ADD_ATTR: ["target"] });

/** HTML that GitHub already rendered (the PR body), sanitized again here. */
export function Html({ html, className }: { html: string; className?: string }) {
  const safe = useMemo(() => clean(html), [html]);
  return <div className={cn("md", className)} dangerouslySetInnerHTML={{ __html: safe }} />;
}

type Part = { kind: "md"; tokens: Token[] } | { kind: "block"; lang: ReviewBlockLang; body: string };

/** Markdown with the summary's ```nomos-api-diff and ```nomos-diagram blocks drawn as components. */
export function Markdown({ text, className }: { text: string; className?: string }) {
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
    return out.map((p) =>
      p.kind === "md" ? { ...p, html: clean(marked.parser(Object.assign(p.tokens, { links: (tokens as TokensList).links }) as TokensList)) } : p,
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
