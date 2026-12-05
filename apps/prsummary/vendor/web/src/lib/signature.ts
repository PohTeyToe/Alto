/**
 * Signatures for the API diff block (components/review-blocks/api-diff.tsx): a small tokenizer that colors TypeScript
 * and Python declarations (keywords, types, names, strings, numbers, comments, HTTP routes), and a token-level diff of
 * a changed signature's before and after, so only what changed is marked. Signatures are short, so no grammar: words
 * and punctuation are enough to read them.
 */
import type { ApiLanguage } from "../../../src/review-blocks";

export type TokenKind = "keyword" | "type" | "name" | "fn" | "string" | "number" | "comment" | "punct" | "op" | "method" | "param" | "space" | "text";
export type Token = { kind: TokenKind; text: string };

const TS_KEYWORDS = new Set(
  "export default declare function class interface type enum namespace module const let var async await new extends implements readonly static public private protected abstract keyof typeof infer is in of as unique asserts get set return void".split(" "),
);
const PY_KEYWORDS = new Set("def async await class lambda return yield from import as is in not and or if else with self cls".split(" "));
const TS_TYPES = new Set("string number boolean bigint symbol object unknown any never undefined null true false this Promise Record Partial Readonly Array".split(" "));
const PY_TYPES = new Set("None True False str int float bool bytes list dict tuple set frozenset object type Any Callable Awaitable AsyncIterator Iterator Sequence Mapping Protocol Generic".split(" "));
const HTTP = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)(\s+)(\S.*)$/;

/** A signature as colored tokens. */
export function tokenize(code: string, lang: ApiLanguage | undefined): Token[] {
  const route = HTTP.exec(code.trim());
  if (route) return routeTokens(route[1]!, route[2]!, route[3]!);
  const keywords = lang === "py" ? PY_KEYWORDS : TS_KEYWORDS;
  const types = lang === "py" ? PY_TYPES : TS_TYPES;
  const out: Token[] = [];
  const re = /(\s+)|(\/\/[^\n]*|#[^\n]*)|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?n?)|([A-Za-z_$][\w$]*)|(=>|->|\.\.\.|\*\*|[=!<>]=?|[|&?:*+\-/%~^]+)|([()[\]{}.,;@])|(.)/gy;
  let m: RegExpExecArray | null;
  let prev: Token | undefined;
  while ((m = re.exec(code))) {
    const [text] = m;
    let kind: TokenKind;
    if (m[1]) kind = "space";
    else if (m[2]) kind = lang === "py" && text.startsWith("//") ? "op" : lang !== "py" && text.startsWith("#") ? "text" : "comment";
    else if (m[3]) kind = "string";
    else if (m[4]) kind = "number";
    else if (m[5]) {
      const next = code.slice(re.lastIndex).match(/^\s*(\S)/)?.[1];
      if (keywords.has(text)) kind = "keyword";
      else if (types.has(text) || /^[A-Z]/.test(text)) kind = next === "(" && prev?.text !== ":" && prev?.text !== "->" ? "fn" : "type";
      else if (next === "(" || (prev && /^(def|function)$/.test(prev.text))) kind = "fn";
      else if (next === ":" || next === "=" || next === "?" || (next === "," && lang === "py") || (next === ")" && lang === "py")) kind = "param";
      else kind = "name";
    } else if (m[6]) kind = "op";
    else if (m[7]) kind = "punct";
    else kind = "text";
    const t = { kind, text };
    out.push(t);
    if (kind !== "space") prev = t;
  }
  return merge(out);
}

/** `POST /threads/{id}/cancel`: the method, the path, and its parameters. */
function routeTokens(method: string, gap: string, path: string): Token[] {
  const out: Token[] = [
    { kind: "method", text: method },
    { kind: "space", text: gap },
  ];
  for (const part of path.split(/(\{[^}]*\}|:[A-Za-z_]\w*)/)) if (part) out.push({ kind: /^[{:]/.test(part) ? "param" : "text", text: part });
  return out;
}

/** Adjacent tokens of one kind as one. */
function merge(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (const t of tokens) {
    const last = out[out.length - 1];
    if (last && last.kind === t.kind && (t.kind === "space" || t.kind === "punct" || t.kind === "text")) last.text += t.text;
    else out.push({ ...t });
  }
  return out;
}

export type DiffPart = { text: string; changed: boolean };

/** Words, runs of space and single punctuation: what a signature's diff compares. */
const words = (s: string) => s.match(/\s+|[\w$]+|[^\s\w$]/g) ?? [];

/**
 * A changed signature's two sides, each split into what stayed and what changed (a longest common subsequence over
 * words), so the block marks only the difference. Whitespace never counts as a change on its own.
 */
export function signatureDiff(before: string, after: string): { before: DiffPart[]; after: DiffPart[] } {
  const a = words(before);
  const b = words(after);
  // LCS table; signatures are short (hundreds of words at most), so n×m is fine. Long ones fall back to whole lines.
  if (a.length * b.length > 250_000) return { before: [{ text: before, changed: true }], after: [{ text: after, changed: true }] };
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const left: DiffPart[] = [];
  const right: DiffPart[] = [];
  const push = (side: DiffPart[], text: string, changed: boolean) => {
    const c = changed && !!text.trim();
    const last = side[side.length - 1];
    if (last && last.changed === c) last.text += text;
    else side.push({ text, changed: c });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push(left, a[i]!, false);
      push(right, b[j]!, false);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) push(left, a[i++]!, true);
    else push(right, b[j++]!, true);
  }
  while (i < n) push(left, a[i++]!, true);
  while (j < m) push(right, b[j++]!, true);
  return { before: bridge(left), after: bridge(right) };
}

/** Whitespace between two changed runs is part of the change, so ", run_id: str" tints as one piece. */
function bridge(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k]!;
    const gap = !p.changed && !p.text.trim() && out.at(-1)?.changed && parts[k + 1]?.changed;
    const last = out.at(-1);
    if (last && (gap || last.changed === p.changed)) last.text += p.text;
    else out.push({ ...p });
  }
  return out;
}

/**
 * Tokens with the diff's changed ranges marked: each token is split where a changed range starts or ends, so the
 * colors stay and the change shows as a tint behind them.
 */
export function markTokens(tokens: Token[], parts: DiffPart[]): (Token & { changed: boolean })[] {
  const ranges: [number, number][] = [];
  let at = 0;
  for (const p of parts) {
    if (p.changed) ranges.push([at, at + p.text.length]);
    at += p.text.length;
  }
  const out: (Token & { changed: boolean })[] = [];
  let pos = 0;
  for (const t of tokens) {
    let start = 0;
    const cuts = new Set<number>([0, t.text.length]);
    for (const [s, e] of ranges) {
      if (s > pos && s < pos + t.text.length) cuts.add(s - pos);
      if (e > pos && e < pos + t.text.length) cuts.add(e - pos);
    }
    const sorted = [...cuts].sort((x, y) => x - y);
    for (let k = 1; k < sorted.length; k++) {
      const end = sorted[k]!;
      start = sorted[k - 1]!;
      const abs = pos + start;
      const changed = ranges.some(([s, e]) => abs >= s && abs < e);
      out.push({ kind: t.kind, text: t.text.slice(start, end), changed });
    }
    pos += t.text.length;
  }
  return out;
}
