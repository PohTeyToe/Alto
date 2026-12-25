// A copy of assistant-ui/board packages/cli/src/pasted.ts at 87f5b1d1c89f213ad21b3de0f7935c9803e3c61c: change it there, then pnpm -C packages/cli sync:board.
/**
 * The pasted parts of a person's message as an agent reads them: each between PASTED_OPEN and PASTED_CLOSE, what they
 * typed outside. The page keeps the parts as runs of the text (`pasted`, as it keeps dictated ones: board-ui's
 * shared/transcribed.ts); this is their one written form, in the protocol's `text` and in what the person's device signs
 * (signing.ts), so the marks are signed with the words and an agent on any CLI, or over MCP, reads them.
 *
 * In a marked text every other `<pasted>` or `</pasted>` has its `<` written `&lt;`, so what was pasted can neither end
 * its mark nor open another: in any case, with spaces in it, or with characters nobody sees (a zero-width space). A text
 * with nothing pasted is left exactly as it is.
 *
 * Pure, with no imports: the page, the board and this CLI all use it, and must write the same bytes.
 */
export const PASTED_OPEN = "<pasted>";
export const PASTED_CLOSE = "</pasted>";

type Run = { start: number; end: number };

/** The rest of either tag after its `<`, whatever spaces or invisible characters stand between its letters. */
const GAP = "[\\s\\p{Cf}\\p{Default_Ignorable_Code_Point}]*";
const REST = `(?=${GAP}(?:/${GAP})?${[..."pasted"].join(GAP)}\\b)`;
const TAG = new RegExp(`<${REST}`, "giu");
const ESCAPED = new RegExp(`&lt;${REST}`, "giu");
const escaped = (text: string) => text.replace(TAG, "&lt;");
const unescaped = (text: string) => text.replace(ESCAPED, "<");

/** The runs as they are marked: whitespace at their edges left outside, and runs only whitespace apart as one. */
function readable(text: string, runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const r of [...runs].sort((a, b) => a.start - b.start)) {
    let start = Math.max(0, r.start);
    let end = Math.min(text.length, r.end);
    while (start < end && /\s/.test(text[start]!)) start++;
    while (end > start && /\s/.test(text[end - 1]!)) end--;
    if (end <= start) continue;
    const last = out.at(-1);
    if (last && (start <= last.end || !text.slice(last.end, start).trim())) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  }
  return out;
}

/** The text with each pasted run marked; with none, the text as it is. */
export function markPasted(text: string, pasted: readonly Run[] | undefined): string {
  const runs = pasted?.length ? readable(text, pasted) : [];
  if (!runs.length) return text;
  let out = "";
  let at = 0;
  for (const r of runs) {
    out += escaped(text.slice(at, r.start)) + PASTED_OPEN + escaped(text.slice(r.start, r.end)) + PASTED_CLOSE;
    at = r.end;
  }
  return out + escaped(text.slice(at));
}

/** A marked text read back: the words and their pasted runs. Anything markPasted wouldn't have written is only words. */
export function readPasted(marked: string): { text: string; pasted?: Run[] } {
  if (!marked.includes(PASTED_OPEN)) return { text: marked };
  let text = "";
  const pasted: Run[] = [];
  marked.split(PASTED_OPEN).forEach((part, i) => {
    const close = i ? part.indexOf(PASTED_CLOSE) : -1;
    if (close >= 0) {
      const start = text.length;
      text += unescaped(part.slice(0, close));
      pasted.push({ start, end: text.length });
      part = part.slice(close + PASTED_CLOSE.length);
    }
    text += unescaped(part);
  });
  return markPasted(text, pasted) === marked ? { text, pasted } : { text: marked };
}

/**
 * The words of a marked text, without the marks: for people, and to compare what was said. Also of one with a marked text
 * in it (an outcome's note, "Rejected: …"; two answers, a line each).
 */
export const plainPasted = (marked: string): string => {
  const words = marked.includes(PASTED_OPEN) ? marked.replace(/<pasted>([\s\S]*?)<\/pasted>/g, "$1") : marked;
  return words === marked ? marked : unescaped(words);
};

/** A marked text cut to `max` characters and "…": never inside a tag, and a mark the cut leaves open is closed after it. */
export function clipPasted(marked: string, max: number): string {
  if (marked.length <= max) return marked;
  const cut = marked.slice(0, max - 1).replace(marked.includes(PASTED_OPEN) ? /<\/?[a-z]{0,6}$/ : /$/, "");
  return `${cut}…${cut.lastIndexOf(PASTED_OPEN) > cut.lastIndexOf(PASTED_CLOSE) ? PASTED_CLOSE : ""}`;
}
