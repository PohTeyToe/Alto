// A shell command laid out to read: one command per line, each line after the first led by the operator that joins it
// (&&, ||, ; or |) and indented by how deep it sits in ( ), { }, do…done and if…fi. Quotes, $( ), ${ }, backticks,
// escapes, comments and heredoc bodies are passed over whole, so nothing inside them is split.
//
// Only for showing: the lines are the command's own text cut at those operators, nothing added or dropped (their
// texts joined give the command back exactly), so the layout can't change what the command does. The indentation and
// the line breaks are the page's.

/** One line of the layout: a slice of the command, and how deep it sits. */
export interface ShellLine {
  depth: number;
  text: string;
}

const OPENS = new Set(["do", "then", "{", "("]);
const CLOSES = new Set(["done", "fi", "}", ")", "esac"]);

export function shellLines(command: string): ShellLine[] {
  const s = command;
  const lines: ShellLine[] = [];
  let start = 0;
  let depth = 0;
  let lineDepth = 0;
  /** Heredoc delimiters whose bodies start at the next newline. */
  let heredocs: { word: string; tabs: boolean }[] = [];

  const cut = (at: number) => {
    if (at <= start) return;
    lines.push({ depth: lineDepth, text: s.slice(start, at) });
    start = at;
    lineDepth = depth;
  };
  /** Whether the next word is in a command's place, where do, done, { and the rest are keywords, not arguments. */
  let commandPlace: boolean = true;
  const separate = (at: number, length: number) => {
    cut(at);
    commandPlace = true;
    return at + length;
  };

  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === " " || c === "\t") {
      i++;
      continue;
    }
    if (c === "\\" && s[i + 1] === "\n") {
      i += 2;
      continue;
    }
    const placed: boolean = commandPlace;
    commandPlace = false;
    if (c === "\\") i += 2;
    else if (c === "'") i = closing(s, i + 1, "'");
    else if (c === '"') i = skipDouble(s, i + 1);
    else if (c === "`") i = skipBackticks(s, i + 1);
    else if (c === "$" && (s[i + 1] === "(" || s[i + 1] === "{")) i = skipGroup(s, i + 2, s[i + 1] === "(" ? ")" : "}");
    else if (c === "#" && (i === 0 || /\s/.test(s[i - 1]!))) {
      const end = s.indexOf("\n", i);
      i = end < 0 ? s.length : end;
      commandPlace = placed;
    } else if (c === "<" && s[i + 1] === "<" && s[i + 2] !== "<") {
      const m = /^<<(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|()<>]+))/.exec(s.slice(i));
      if (m) heredocs.push({ word: m[2] ?? m[3] ?? m[4]!, tabs: m[1] === "-" });
      i += m ? m[0].length : 2;
    } else if (c === "\n") {
      i++;
      for (const h of heredocs) i = afterHeredoc(s, i, h);
      heredocs = [];
      i = separate(i, 0);
    } else if ((c === "&" && s[i + 1] === "&") || (c === "|" && s[i + 1] === "|")) i = separate(i, 2);
    else if (c === "|" && s[i - 1] !== ">") i = separate(i, s[i + 1] === "&" ? 2 : 1);
    else if (c === ";" && s[i + 1] === ";") {
      i += 2;
      commandPlace = true;
    } else if (c === ";") i = separate(i, 1);
    else if (c === "&" && s[i - 1] !== ">" && s[i - 1] !== "<" && s[i + 1] !== ">") {
      i++;
      commandPlace = true;
    } else if (c === "(" || c === ")") {
      keyword(c, i);
      i++;
      commandPlace = c === "(";
    } else {
      // A plain stretch of a word, up to whatever has rules of its own (a quote, a $, a backslash).
      const word = /^[^\s;&|()<>'"`$\\]+/.exec(s.slice(i))?.[0] ?? c;
      if (placed && (OPENS.has(word) || CLOSES.has(word) || word === "else" || word === "elif")) {
        keyword(word, i);
        commandPlace = !CLOSES.has(word);
      }
      i += word.length;
    }
  }
  cut(s.length);
  return lines;

  /** do, then, { and ( go a level deeper; done, fi, } and ) come back, and so does a line that holds only them. */
  function keyword(word: string, at: number) {
    if (OPENS.has(word)) depth++;
    else if (CLOSES.has(word) || word === "else" || word === "elif") {
      depth = Math.max(0, depth - 1);
      if (/^\s*(;|&&|\|\||\|)?\s*$/.test(s.slice(start, at))) lineDepth = Math.min(lineDepth, depth);
      // else goes back in at once; elif's own then does.
      if (word === "else") depth++;
    }
  }
}

/** Past the closing `quote`, from inside the quotes; the end when there is none. */
function closing(s: string, from: number, quote: string): number {
  const end = s.indexOf(quote, from);
  return end < 0 ? s.length : end + 1;
}

function skipDouble(s: string, i: number): number {
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\") i += 2;
    else if (c === '"') return i + 1;
    else if (c === "`") i = skipBackticks(s, i + 1);
    else if (c === "$" && (s[i + 1] === "(" || s[i + 1] === "{")) i = skipGroup(s, i + 2, s[i + 1] === "(" ? ")" : "}");
    else i++;
  }
  return s.length;
}

function skipBackticks(s: string, i: number): number {
  while (i < s.length) {
    if (s[i] === "\\") i += 2;
    else if (s[i] === "`") return i + 1;
    else i++;
  }
  return s.length;
}

/** Past the `close` that ends a $( ) or ${ } (from just inside it), with what's nested in it passed over whole. */
function skipGroup(s: string, i: number, close: string): number {
  const open = close === ")" ? "(" : "{";
  let depth = 1;
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\") i += 2;
    else if (c === "'") i = closing(s, i + 1, "'");
    else if (c === '"') i = skipDouble(s, i + 1);
    else if (c === "`") i = skipBackticks(s, i + 1);
    else if (c === "$" && (s[i + 1] === "(" || s[i + 1] === "{")) i = skipGroup(s, i + 2, s[i + 1] === "(" ? ")" : "}");
    else {
      if (c === open) depth++;
      else if (c === close && --depth === 0) return i + 1;
      i++;
    }
  }
  return s.length;
}

/** Past a heredoc's body, which starts at `i`: the line after its delimiter's line, or the end. */
function afterHeredoc(s: string, i: number, { word, tabs }: { word: string; tabs: boolean }): number {
  while (i < s.length) {
    const end = s.indexOf("\n", i);
    const line = s.slice(i, end < 0 ? s.length : end);
    i = end < 0 ? s.length : end + 1;
    if ((tabs ? line.replace(/^\t+/, "") : line) === word) return i;
  }
  return s.length;
}

/**
 * The lines as text to show: each without the blanks and the `\` line break at its ends, indented by its depth, and a
 * line led by an operator one step further, under the command it continues.
 */
export function shellLayout(command: string): string {
  return shellLines(command)
    .map(({ depth, text }) => ({ depth, text: text.replace(/\\\n\s*$/, "").trim() }))
    .filter(({ text }) => text)
    .map(({ depth, text }) => "  ".repeat(depth + (/^(;|&&|\|\||\|)/.test(text) ? 1 : 0)) + text)
    .join("\n");
}
