import { Check, ChevronRight, Copy, FileDiff, Package } from "lucide-react";
import { useState } from "react";
import { apiDiffCounts, registryOf, type ApiChange, type ApiChangeStatus, type ApiDiff, type ApiLanguage, type ApiPackage } from "../../../src/review-blocks";
import { markTokens, signatureDiff, tokenize, type Token, type TokenKind } from "../lib/signature";
import { cn } from "../lib/utils";

/**
 * An API-signature diff (packages/shared/review-blocks.ts): per package, each symbol added, removed or changed, its
 * signature colored, a changed one as before and after with only the difference marked. Long packages fold; a row's
 * signature copies from its hover button. nom writes it as a ```nomos-api-diff block; review posts show the same JSON.
 */
export function ApiDiffBlock({ diff, className }: { diff: ApiDiff; className?: string }) {
  const counts = apiDiffCounts(diff);
  return (
    <figure data-review-block="api-diff" className={cn("@container overflow-hidden rounded-xl border border-foreground/[0.08] bg-background text-[13px]/5 text-foreground", className)}>
      <header className="flex min-w-0 items-center gap-2 border-b border-foreground/[0.07] bg-foreground/[0.02] px-3.5 py-2">
        <FileDiff className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 truncate font-medium">{diff.title ?? "API diff"}</span>
        {diff.source && <span className="hidden min-w-0 truncate font-mono text-[11.5px] text-muted-foreground @md:inline">{diff.source}</span>}
        <Counts counts={counts} className="ml-auto" />
      </header>
      {diff.note && <p className="border-b border-foreground/[0.06] px-3.5 py-2 text-pretty text-muted-foreground">{diff.note}</p>}
      <div className="divide-y divide-foreground/[0.06]">
        {diff.packages.map((p, i) => (
          <PackageSection key={`${p.name}-${i}`} pkg={p} />
        ))}
      </div>
    </figure>
  );
}

const STATUS: Record<ApiChangeStatus, { label: string; mark: string; badge: string; count: string }> = {
  added: {
    label: "Added",
    mark: "+",
    badge: "bg-emerald-500/[0.11] text-emerald-700 dark:bg-emerald-400/[0.13] dark:text-emerald-300",
    count: "text-emerald-700 dark:text-emerald-400",
  },
  removed: {
    label: "Removed",
    mark: "−",
    badge: "bg-rose-500/[0.10] text-rose-700 dark:bg-rose-400/[0.13] dark:text-rose-300",
    count: "text-rose-700 dark:text-rose-400",
  },
  changed: {
    label: "Changed",
    mark: "~",
    badge: "bg-amber-500/[0.13] text-amber-800 dark:bg-amber-400/[0.13] dark:text-amber-300",
    count: "text-amber-700 dark:text-amber-400",
  },
};

function Counts({ counts, className }: { counts: Record<ApiChangeStatus, number>; className?: string }) {
  const shown = (Object.keys(STATUS) as ApiChangeStatus[]).filter((s) => counts[s]);
  if (!shown.length) return null;
  return (
    <span className={cn("flex shrink-0 items-center gap-2 font-mono text-[11.5px] font-medium tabular-nums", className)} aria-label={shown.map((s) => `${counts[s]} ${s}`).join(", ")}>
      {shown.map((s) => (
        <span key={s} className={STATUS[s].count} aria-hidden>
          {STATUS[s].mark}
          {counts[s]}
        </span>
      ))}
    </span>
  );
}

function PackageSection({ pkg }: { pkg: ApiPackage }) {
  const [open, setOpen] = useState(true);
  const counts = apiDiffCounts([pkg]);
  const registry = registryOf(pkg);
  // Groups in the order they first appear; rows without one first.
  const groups: { name?: string; changes: ApiChange[] }[] = [];
  for (const c of pkg.changes) {
    const g = groups.find((x) => x.name === c.group);
    if (g) g.changes.push(c);
    else groups.push({ name: c.group, changes: [c] });
  }
  groups.sort((a, b) => Number(!!a.name) - Number(!!b.name));
  const empty = !pkg.changes.length;
  return (
    <section data-api-package={pkg.name}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={empty}
        aria-expanded={empty ? undefined : open}
        className="flex w-full min-w-0 items-center gap-2 px-3.5 py-2 text-left outline-none enabled:hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04]"
      >
        {empty ? (
          <Package className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        ) : (
          <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform duration-150", open && "rotate-90")} aria-hidden />
        )}
        <span className="min-w-0 truncate font-mono text-[12.5px] font-medium">{pkg.name}</span>
        {registry && <Pill>{registry}</Pill>}
        {pkg.visibility === "internal" && <Pill>internal</Pill>}
        <Counts counts={counts} className="ml-auto" />
        {empty && !pkg.note && <span className="ml-auto shrink-0 text-xs text-muted-foreground">No export changes</span>}
      </button>
      {pkg.note && <p className={cn("-mt-1 px-3.5 pb-2 pl-[2.375rem] text-[12.5px]/5 text-pretty text-muted-foreground", open && !empty && "pb-1")}>{pkg.note}</p>}
      {open && !empty && (
        <div className="pb-1.5">
          {groups.map((g, i) => (
            <Group key={g.name ?? `_${i}`} name={g.name} changes={g.changes} lang={pkg.language} />
          ))}
        </div>
      )}
    </section>
  );
}

/** How many rows a group shows before it folds the rest behind "Show n more". */
const FOLD_AT = 8;
const FOLDED_SHOWS = 6;

function Group({ name, changes, lang }: { name?: string; changes: ApiChange[]; lang?: ApiLanguage }) {
  const [all, setAll] = useState(false);
  const folds = changes.length > FOLD_AT;
  const rows = folds && !all ? changes.slice(0, FOLDED_SHOWS) : changes;
  return (
    <div data-api-group={name}>
      {name && <p className="px-3.5 pt-2.5 pb-1 text-[11.5px] font-medium text-muted-foreground">{name}</p>}
      {rows.map((c, j) => (
        <ChangeRow key={`${c.symbol}-${j}`} change={c} lang={lang} />
      ))}
      {folds && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          className="mt-0.5 ml-[4.875rem] rounded-md @max-md:ml-2 px-1.5 py-0.5 text-xs font-medium text-muted-foreground outline-none hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {all ? "Show less" : `Show ${changes.length - FOLDED_SHOWS} more`}
        </button>
      )}
    </div>
  );
}

function Pill({ children }: { children: string }) {
  return <span className="shrink-0 rounded-[5px] border border-foreground/[0.09] px-1.5 text-[10.5px]/4 font-medium text-muted-foreground">{children}</span>;
}

/** `DurableAGUI.routes`: the owner muted, the member as the name. */
function Symbol({ symbol }: { symbol: string }) {
  const dot = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(symbol) ? symbol.lastIndexOf(".") : -1;
  return (
    <span className="min-w-0 font-mono text-[12.5px] font-medium [overflow-wrap:anywhere]">
      {dot > 0 && <span className="text-muted-foreground">{symbol.slice(0, dot + 1)}</span>}
      {dot > 0 ? symbol.slice(dot + 1) : symbol}
    </span>
  );
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

function ChangeRow({ change: c, lang }: { change: ApiChange; lang?: ApiLanguage }) {
  const s = STATUS[c.status];
  const sig = c.status === "removed" ? c.before : c.after;
  const route = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s/.test(c.symbol);
  // A signature that just repeats the symbol (a route, a bare name) shows once, colored, as the name.
  const sigIsName = !sig || squash(sig) === squash(c.symbol);
  const copyText = c.status === "changed" ? c.after! : (sig ?? c.symbol);
  // A behavior change is written as sentences: plain prose, not colored as code.
  const prose = c.kind === "behavior";
  return (
    // Wide: the badge is a column and everything else hangs beside it. Narrow (a phone): the badge leads the name's
    // line and the signature takes the block's whole width under it.
    <div className="group/row relative min-w-0 px-3.5 py-1.5 hover:bg-foreground/[0.018]" data-api-change={c.status}>
      <div className="flex min-w-0 items-baseline gap-2.5 pr-6">
        <span className={cn("w-[3.75rem] shrink-0 self-start rounded-[5px] text-center text-[10.5px]/[18px] font-medium @max-md:w-auto @max-md:px-1.5", s.badge)}>{s.label}</span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {sigIsName && (route || sig) ? <Code code={sig ?? c.symbol} lang={lang} className="font-medium [overflow-wrap:anywhere]" /> : <Symbol symbol={c.symbol} />}
          {c.kind && <span className="shrink-0 text-[11px] text-muted-foreground/80">{c.kind}</span>}
        </div>
      </div>
      <div className="pl-[4.375rem] @max-md:pl-0">
        {c.status === "changed" ? (
          <ChangedSignature before={c.before!} after={c.after!} lang={lang} prose={prose} />
        ) : (
          !sigIsName && (
            <pre className={cn("mt-1 rounded-md bg-foreground/[0.035] px-2.5 py-1.5 break-words whitespace-pre-wrap", prose ? "font-sans text-[13px]/[1.55]" : "font-mono text-[12px]/[1.6]", c.status === "removed" && "text-muted-foreground line-through decoration-foreground/25")}>
              {/* A removed signature is struck through in one muted color: per-token colors under a line read as noise. */}
              <SignatureLines tokens={c.status === "removed" || prose ? [{ kind: "text", text: sig! }] : tokenize(sig!, lang)} />
            </pre>
          )
        )}
        {c.note && <p className="mt-1 text-[12.5px]/5 text-pretty text-muted-foreground">{c.note}</p>}
      </div>
      <CopyButton text={copyText} />
    </div>
  );
}

/** The code colors fenced code blocks use too (index.css --code-*, lib/highlight.ts), so the two read as one. */
const COLORS: Partial<Record<TokenKind, string>> = {
  keyword: "text-code-keyword",
  type: "text-code-type",
  fn: "text-code-fn",
  string: "text-code-string",
  number: "text-code-number",
  comment: "text-code-comment italic",
  punct: "text-code-punct",
  op: "text-code-op",
  param: "text-code-param",
  method: "font-semibold text-code-fn",
};

function Code({ code, lang, className }: { code: string; lang?: ApiLanguage; className?: string }) {
  return <span className={cn("font-mono text-[12.5px]", className)}>{renderTokens(tokenize(code, lang))}</span>;
}

const tokenSpans = (tokens: Token[]) =>
  tokens.map((t, i) => (
    <span key={i} className={COLORS[t.kind]}>
      {t.text}
    </span>
  ));

/** Tokens, with each run of changed ones in one tinted span (not a pill per token). */
function renderTokens(tokens: (Token & { changed?: boolean })[], tint?: string) {
  if (!tint) return tokenSpans(tokens);
  const runs: { changed: boolean; tokens: Token[] }[] = [];
  for (const t of tokens) {
    const changed = !!t.changed;
    const last = runs.at(-1);
    if (last && last.changed === changed) last.tokens.push(t);
    else runs.push({ changed, tokens: [t] });
  }
  return runs.map((r, i) =>
    r.changed ? (
      <span key={i} className={cn("rounded-[3px] py-px [box-decoration-break:clone]", tint)}>
        {tokenSpans(r.tokens)}
      </span>
    ) : (
      <span key={i}>{tokenSpans(r.tokens)}</span>
    ),
  );
}

/**
 * A signature line by line, each wrapping with a hanging indent (its own indent plus four characters), so a long
 * Python or TypeScript line that wraps reads as the continuation it is, never back at the left edge.
 */
function SignatureLines({ tokens, tint }: { tokens: (Token & { changed?: boolean })[]; tint?: string }) {
  const lines: (Token & { changed?: boolean })[][] = [[]];
  for (const t of tokens) {
    const parts = t.text.split("\n");
    parts.forEach((part, k) => {
      if (k > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ ...t, text: part });
    });
  }
  return lines.map((line, i) => {
    const indent = /^ */.exec(line.map((t) => t.text).join(""))![0].length;
    return (
      <span key={i} className="block" style={{ paddingLeft: `${indent + 4}ch`, textIndent: `-${indent + 4}ch` }}>
        {line.length ? renderTokens(line, tint) : "\u200b"}
      </span>
    );
  });
}

/** A changed signature: before and after under each other, each with only what changed tinted. */
function ChangedSignature({ before, after, lang, prose }: { before: string; after: string; lang?: ApiLanguage; prose?: boolean }) {
  const d = signatureDiff(before, after);
  const lines = [
    { mark: "−", parts: d.before, code: before, tint: "bg-rose-500/[0.16] dark:bg-rose-400/[0.2]", line: "bg-rose-500/[0.045] dark:bg-rose-400/[0.06]", gutter: "text-rose-600/80 dark:text-rose-300/80" },
    { mark: "+", parts: d.after, code: after, tint: "bg-emerald-500/[0.18] dark:bg-emerald-400/[0.2]", line: "bg-emerald-500/[0.05] dark:bg-emerald-400/[0.06]", gutter: "text-emerald-700/80 dark:text-emerald-300/80" },
  ];
  return (
    <div className={cn("mt-1 overflow-hidden rounded-md", prose ? "font-sans text-[13px]/[1.55]" : "font-mono text-[12px]/[1.6]")} data-api-signature-diff>
      {lines.map((l) => (
        <div key={l.mark} className={cn("flex min-w-0", l.line)}>
          <span className={cn("w-6 shrink-0 py-1 text-center select-none", l.gutter)} aria-label={l.mark === "+" ? "after" : "before"}>
            {l.mark}
          </span>
          <pre className={cn("min-w-0 flex-1 py-1 pr-2.5 break-words whitespace-pre-wrap", prose && "font-sans")}>
            {prose ? l.code : <SignatureLines tokens={markTokens(tokenize(l.code, lang), l.parts)} tint={l.tint} />}
          </pre>
        </div>
      ))}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label="Copy signature"
      title="Copy signature"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        })
      }
      className="absolute top-1.5 right-2 flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:hidden"
    >
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  );
}
