import { useMemo, type ReactNode } from "react";
import { checkReviewBlock, payloadLang, API_DIFF_LANG, type ReviewBlockLang } from "../../../src/review-blocks";
import { ApiDiffBlock } from "./api-diff";
import { DiagramBlock } from "./diagram";
import { cn } from "../lib/utils";

/**
 * A ```nomos-api-diff or ```nomos-diagram block (packages/shared/review-blocks.ts), drawn; one that doesn't check out
 * shows as the code it is, with what's wrong under it, so a typo never hides what nom wrote.
 */
export function ReviewBlockView({ lang, body, className }: { lang: ReviewBlockLang; body: string; className?: string }) {
  const checked = useMemo(() => checkReviewBlock(lang, body), [lang, body]);
  if (!checked.ok)
    return (
      <div className={cn("flex flex-col gap-1", className)} data-review-block-error={lang}>
        <pre className="max-h-72 overflow-auto rounded-lg bg-foreground/[0.06] px-3 py-2 font-mono text-[12.5px] leading-relaxed">
          <code>{body}</code>
        </pre>
        <p className="text-xs text-muted-foreground">
          Couldn't draw this {lang === API_DIFF_LANG ? "API diff" : "diagram"}: {checked.error}
        </p>
      </div>
    );
  const b = checked.value;
  return b.lang === API_DIFF_LANG ? <ApiDiffBlock diff={b.value} className={className} /> : <DiagramBlock diagram={b.value} className={className} />;
}

/** A review item's JSON file (an `api-diff` or `diagram` artifact), drawn; `fallback` when it isn't one of those. */
export function ReviewBlockFile({ text, className, fallback = null }: { text: string; className?: string; fallback?: ReactNode }) {
  const lang = useMemo(() => {
    try {
      return payloadLang(JSON.parse(text));
    } catch {
      return undefined;
    }
  }, [text]);
  return lang ? <ReviewBlockView lang={lang} body={text} className={className} /> : fallback;
}
