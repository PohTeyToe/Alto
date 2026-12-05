/**
 * PR description rewrites: the summary page becomes the PR body, the author's text kept underneath. Pure; the worker
 * (rewrite-run.ts) feeds it GitHub data, and the summarizer reads PRs through `originalOf`.
 *
 * Replace-only: the summary, then the parts reviewers need verbatim (images, closing lines, `## Verification`,
 * `## AI use`), then everything else in a collapsed <details>, then other bots' blocks (cubic, TraceHub, Rupic, …) so
 * their bots still find them. Skipped: the `keep-description` label, a body already rewritten (the marker), drafts,
 * reverts, release bots, and any PR where the result would show more text than the original did.
 *
 * Every moved part leaves a placeholder comment in the collapsed original, so `originalOf` gives the body back exactly.
 * The title changes only on AI-written PRs (score ≥ AI_THRESHOLD).
 */
import { API_DIFF_LANG, apiDiffSummary, checkReviewBlock, diagramText, type ApiDiff, type ReviewBlockLang } from "./review-blocks.js";

export const AI_THRESHOLD = 3;
export const OPT_OUT_LABEL = "keep-description";
export const MARKER_RE = /<!-- pr-summary:v1 [^>]*-->/;
export const marker = (headSha: string) => `<!-- pr-summary:v1 sha=${headSha} -->`;

export type PrInput = {
  owner: string;
  repo: string;
  number: number;
  title: string;
  body: string;
  headSha: string;
  draft?: boolean;
  author: { login: string; bot: boolean };
  labels: string[];
  commitMessages: string[];
};

export type Signal = { weight: number; reason: string };
export type Detection = { score: number; ai: boolean; signals: Signal[] };
export type Plan =
  | { action: "skip"; reason: string; detection: Detection }
  | { action: "replace"; reason: string; detection: Detection; body: string; title: string; oldVisible: number; newVisible: number };

// ── Detection ────────────────────────────────────────────────────────────────────────────

const AI_NAMES = /\b(claude|anthropic|codex|openai|copilot|cursor|devin|aider|gemini|windsurf|cline|jules|amp)\b/i;
const AI_BOTS = /^(devin-ai-integration|copilot-swe-agent|copilot|cursor|codex|claude|chatgpt-codex-connector)$/i;
const RELEASE_BOTS = /^(github-actions|renovate|dependabot|dependabot-preview|changeset-bot|changesets)$/i;
const botName = (login: string) => login.replace(/^app\//, "").replace(/\[bot\]$/, "");

/** Scored AI detection. A Co-Authored-By trailer naming an AI tool is the main signal; the rest add up. */
export function detectAi(pr: Pick<PrInput, "body" | "author" | "commitMessages">): Detection {
  const signals: Signal[] = [];
  const coauthors = (text: string) => [...text.matchAll(/^\s*co-authored-by:\s*(.+)$/gim)].map((m) => m[1]!.trim()).filter((who) => AI_NAMES.test(who));
  const inBody = coauthors(pr.body);
  if (inBody.length) signals.push({ weight: 3, reason: `body: Co-Authored-By ${short(inBody[0]!)}` });
  const inCommits = pr.commitMessages.flatMap(coauthors);
  if (inCommits.length) signals.push({ weight: 3, reason: `commits: Co-Authored-By ${short(inCommits[0]!)} (${count(pr.commitMessages, (m) => coauthors(m).length > 0)}/${pr.commitMessages.length})` });
  const sessions = pr.commitMessages.filter((m) => /^(claude-session|generated-by|ai-assisted|assisted-by):/im.test(m) || /claude\.ai\/code\//.test(m));
  if (sessions.length && !inCommits.length) signals.push({ weight: 3, reason: `commits: AI session trailer (${sessions.length}/${pr.commitMessages.length})` });
  if (/🤖\s*Generated with/i.test(pr.body)) signals.push({ weight: 3, reason: `body: "🤖 Generated with" footer` });
  if (/<sub>\s*Sent by ✦ nom\s*<\/sub>/.test(pr.body)) signals.push({ weight: 2, reason: "body: Sent by ✦ nom" });
  if (/^##\s+Summary\s*$/im.test(pr.body) && /^##\s+Test plan\s*$/im.test(pr.body)) signals.push({ weight: 1, reason: "body: ## Summary + ## Test plan" });
  if (AI_BOTS.test(botName(pr.author.login))) signals.push({ weight: 3, reason: `author: bot ${pr.author.login}` });
  const score = signals.reduce((s, x) => s + x.weight, 0);
  return { score, ai: score >= AI_THRESHOLD, signals };
}

const short = (s: string) => s.replace(/\s*<[^>]*>/, "").slice(0, 40);
const count = <T>(xs: T[], f: (x: T) => boolean) => xs.filter(f).length;

/** A revert: its title says so, or its body is GitHub's revert template ("Reverts owner/repo#123"). */
export const isRevert = (pr: Pick<PrInput, "title" | "body">) => /^revert\b/i.test(pr.title.trim()) || /^Reverts\s+[\w.-]+\/[\w.-]+#\d+\b/.test(pr.body.trim());
/** Release and dependency bots: their bodies are changelogs and lockfile notes, read by people and tools as they are. */
export const isReleaseBot = (pr: Pick<PrInput, "title" | "author">) =>
  RELEASE_BOTS.test(botName(pr.author.login)) || /^chore: update versions\b/i.test(pr.title.trim()) || /^version packages\b/i.test(pr.title.trim());

// ── Splitting the body ───────────────────────────────────────────────────────────────────

/**
 * Blocks other bots keep in the body: `<!-- x:start -->…<!-- x:end -->` (TraceHub, Rupic) and
 * `<!-- This is an auto-generated … -->…<!-- end of auto-generated … -->` (cubic, CodeRabbit).
 */
const BOT_BLOCK_RES = [
  /<!--\s*([\w-]+(?::[\w-]+)?):start\s*-->[\s\S]*?<!--\s*\1:end\s*-->/g,
  /<!--\s*This is an auto-generated[^>]*-->[\s\S]*?<!--\s*end of auto-generated[^>]*-->/gi,
];
const botBlocksIn = (text: string) => {
  const found: { start: number; end: number }[] = [];
  for (const re of BOT_BLOCK_RES) for (const m of text.matchAll(re)) found.push({ start: m.index!, end: m.index! + m[0].length });
  found.sort((a, b) => a.start - b.start);
  return found.filter((r, i) => !found.slice(0, i).some((q) => r.start < q.end));
};

const BOT_HOLE = (i: number) => `<!-- pr-summary:bot ${i} -->`;
const LIFT_HOLE = (i: number) => `<!-- pr-summary:lifted ${i} -->`;
const LIFT_OPEN = (i: number) => `<!-- pr-summary:lift ${i} -->`;
const LIFT_CLOSE = (i: number) => `<!-- pr-summary:lift-end ${i} -->`;
const ORIGINAL_OPEN = "<!-- pr-summary:original -->";
const ORIGINAL_CLOSE = "<!-- pr-summary:original-end -->";

type Range = { start: number; end: number };

/** Replaces ranges of `text` with holes; returns the text and the cut-out parts, in order. */
function cut(text: string, ranges: Range[], hole: (i: number) => string): { text: string; parts: string[] } {
  const parts: string[] = [];
  let out = "";
  let at = 0;
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    out += text.slice(at, r.start) + hole(parts.length);
    parts.push(text.slice(r.start, r.end));
    at = r.end;
  }
  return { text: out + text.slice(at), parts };
}

/** Lines with their offsets, and whether each sits inside a fenced code block. */
function lines(text: string): { start: number; end: number; line: string; code: boolean }[] {
  const out: { start: number; end: number; line: string; code: boolean }[] = [];
  let fence: string | undefined;
  let at = 0;
  for (const line of text.split("\n")) {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/)?.[1];
    const code = !!fence || !!f;
    if (f && !fence) fence = f[0]!.repeat(f.length);
    else if (f && fence && f[0] === fence[0] && f.length >= fence.length) fence = undefined;
    out.push({ start: at, end: at + line.length, line, code });
    at += line.length + 1;
  }
  return out;
}

const MEDIA = /!\[[^\]]*\]\([^)]*\)|<(img|video|picture)\b|github\.com\/user-attachments\/assets\/|https?:\/\/\S+\.(png|jpe?g|gif|webp|mp4|mov|webm)\b/i;
const CLOSING = /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\b:?\s+(?:[\w.-]+\/[\w.-]+#\d+|#\d+|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+)/i;
const LIFT_SECTIONS = /^##\s+(verification|ai use)\s*$/i;

/** What moves above the collapsed original: the two sections, paragraphs with media, closing lines. */
function liftRanges(text: string): Range[] {
  const ls = lines(text);
  const taken: Range[] = [];
  const free = (r: Range) => !taken.some((q) => r.start < q.end && q.start < r.end);
  // Sections, up to the next heading of level 1 or 2.
  for (let i = 0; i < ls.length; i++) {
    if (ls[i]!.code || !LIFT_SECTIONS.test(ls[i]!.line.trim())) continue;
    let j = i + 1;
    while (j < ls.length && !(!ls[j]!.code && /^#{1,2}\s/.test(ls[j]!.line))) j++;
    let last = j - 1;
    while (last > i && !ls[last]!.line.trim()) last--;
    taken.push({ start: ls[i]!.start, end: ls[last]!.end });
    i = j - 1;
  }
  // Paragraphs (runs of non-blank lines) with an image or a video.
  for (let i = 0; i < ls.length; ) {
    if (!ls[i]!.line.trim()) { i++; continue; }
    let j = i;
    while (j + 1 < ls.length && ls[j + 1]!.line.trim()) j++;
    const r = { start: ls[i]!.start, end: ls[j]!.end };
    const para = ls.slice(i, j + 1);
    if (para.some((l) => !l.code && MEDIA.test(l.line)) && !para.some((l) => l.code) && free(r)) taken.push(r);
    i = j + 1;
  }
  // Lines that close an issue.
  for (const l of ls) {
    const r = { start: l.start, end: l.end };
    if (!l.code && CLOSING.test(l.line) && free(r)) taken.push(r);
  }
  return taken;
}

/** The body with other bots' blocks and HTML comments left out: what its author wrote, as a reader sees it. */
export function authoredText(body: string): string {
  return cut(body, botBlocksIn(body), () => "").text.replace(/<!--[\s\S]*?-->/g, "").trim();
}
/** Characters shown before anything collapsed: no <details>, no comments, no bot blocks. */
export const visibleLength = (body: string) => authoredText(body.replace(/<details>[\s\S]*?<\/details>/g, "")).length;

// ── The summary as GitHub markdown ───────────────────────────────────────────────────────

/** The summary page for GitHub: its heading split off (the title), review blocks as text. */
export function summaryForGithub(markdown: string): { heading?: string; body: string } {
  let md = markdown.trim();
  let heading: string | undefined;
  const h1 = md.match(/^#\s+(.+)\n+/);
  if (h1) {
    heading = h1[1]!.trim();
    md = md.slice(h1[0].length);
  }
  md = md.replace(/^[ \t]{0,3}(```|~~~)[ \t]*(nomos-api-diff|nomos-diagram)[ \t]*\n([\s\S]*?)\n[ \t]{0,3}\1[ \t]*$/gm, (whole, _f: string, lang: ReviewBlockLang, body: string) => {
    const r = checkReviewBlock(lang, body);
    if (!r.ok) return whole;
    return r.value.lang === API_DIFF_LANG ? apiDiffGithub(r.value.value) : diagramText(r.value.value);
  });
  return { heading, body: md.trim() };
}

/** An API diff as GitHub shows it well: a line per package and a ```diff fence. */
export function apiDiffGithub(d: ApiDiff): string {
  const one = (s: string) => s.replace(/\s+/g, " ").trim();
  const parts = [`**${apiDiffSummary(d)}**`];
  if (d.note) parts.push(d.note);
  for (const p of d.packages) {
    parts.push(`\`${p.name}\`${p.visibility === "internal" ? " (internal)" : ""}${p.note ? `: ${p.note}` : ""}`);
    if (!p.changes.length) continue;
    const ls = p.changes.flatMap((c) => {
      const label = c.kind && !["function", "class", "type", "interface", "const", "method"].includes(c.kind) ? `${c.symbol} (${c.kind}): ` : "";
      if (c.status === "changed") return [`- ${label}${one(c.before ?? c.symbol)}`, `+ ${label}${one(c.after ?? c.symbol)}`];
      return [`${c.status === "added" ? "+" : "-"} ${label}${one((c.status === "removed" ? c.before : c.after) ?? c.symbol)}`];
    });
    parts.push("```diff\n" + ls.join("\n") + "\n```");
  }
  return parts.join("\n\n");
}

const CONVENTIONAL = /^(\w+)(\(([^)]*)\))?(!)?:\s*(.+)$/;

/** A short, plain title from the summary's "Area: outcome" heading: the original's type, scope and "!" kept, no backticks. */
export function proposeTitle(title: string, heading: string | undefined): string {
  if (!heading) return title;
  const outcome = (heading.includes(":") ? heading.slice(heading.indexOf(":") + 1) : heading).replace(/`/g, "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
  if (!outcome) return title;
  const conv = title.match(CONVENTIONAL);
  if (conv) return `${conv[1]}${conv[2] ?? ""}${conv[4] ?? ""}: ${outcome.charAt(0).toLowerCase()}${outcome.slice(1)}`;
  return outcome;
}

// ── Render and restore ───────────────────────────────────────────────────────────────────

/** The new body: summary, lifted parts, the rest collapsed with holes where parts moved out, bot blocks last. */
export function renderBody(summary: string, original: string, headSha: string): string {
  const bots = cut(original, botBlocksIn(original), BOT_HOLE);
  const lifted = cut(bots.text, liftRanges(bots.text), LIFT_HOLE);
  const out = [marker(headSha), summary.trim()];
  lifted.parts.forEach((p, i) => out.push(`${LIFT_OPEN(i)}\n${p}\n${LIFT_CLOSE(i)}`));
  out.push(`<details><summary>Original description</summary>\n\n${ORIGINAL_OPEN}\n${lifted.text}\n${ORIGINAL_CLOSE}\n\n</details>`);
  if (bots.parts.length) out.push(bots.parts.join("\n"));
  return out.join("\n\n") + "\n";
}

/**
 * The body as its author wrote it: for a rewritten body, the collapsed original with every moved part put back
 * (lifted parts and bot blocks as they are now, so later edits to them are kept); any other body as it is.
 */
export function originalOf(body: string): string {
  if (!MARKER_RE.test(body)) return body;
  // We write "\n" around each part; a part's own "\r" (a body edited on the web) stays with it.
  const o = body.match(/<!-- pr-summary:original -->\r?\n([\s\S]*)\n<!-- pr-summary:original-end -->/);
  if (!o) return body;
  const lifted = new Map<string, string>();
  for (const m of body.matchAll(/<!-- pr-summary:lift (\d+) -->\r?\n([\s\S]*?)\n<!-- pr-summary:lift-end \1 -->/g)) lifted.set(m[1]!, m[2]!);
  const close = body.indexOf("</details>", o.index! + o[0].length);
  const tail = close >= 0 ? body.slice(close) : "";
  const bots = botBlocksIn(tail).map((r) => tail.slice(r.start, r.end));
  return o[1]!
    .replace(/<!-- pr-summary:lifted (\d+) -->/g, (_, i: string) => lifted.get(i) ?? "")
    .replace(/<!-- pr-summary:bot (\d+) -->/g, (_, i: string) => bots[Number(i)] ?? "");
}

// ── The plan ─────────────────────────────────────────────────────────────────────────────

/** What to do with one PR, given its summary page (undefined: none yet). */
export function planRewrite(pr: PrInput, summaryMarkdown: string | undefined): Plan {
  const detection = detectAi(pr);
  const skip = (reason: string): Plan => ({ action: "skip", reason, detection });
  if (pr.labels.some((l) => l.toLowerCase() === OPT_OUT_LABEL)) return skip(`label ${OPT_OUT_LABEL}`);
  if (MARKER_RE.test(pr.body)) return skip("already rewritten");
  if (pr.draft) return skip("draft");
  if (isRevert(pr)) return skip("revert");
  if (isReleaseBot(pr)) return skip("release bot");
  if (!summaryMarkdown) return skip("no summary");
  const s = summaryForGithub(summaryMarkdown);
  const body = renderBody(s.body, pr.body, pr.headSha);
  const oldVisible = authoredText(pr.body).length;
  const newVisible = visibleLength(body);
  if (newVisible > oldVisible) return skip(`summary longer than the original (${newVisible} > ${oldVisible} visible chars)`);
  const title = detection.ai ? proposeTitle(pr.title, s.heading) : pr.title;
  return { action: "replace", reason: detection.ai ? `AI score ${detection.score}` : "human, shorter", detection, body, title, oldVisible, newVisible };
}
