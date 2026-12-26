// A file's code to type in, in Library's colors (alto-ui/code-colors). A text field has one color, so its own letters are
// clear and the colored ones are drawn under it, in the same places.
import { languageOf, readerOf, readTo, runsOf, type Colors } from "alto-ui/code-colors";
import { useEffect, useMemo, useRef, useState } from "react";

/** A text with its colors, as far as they are known. */
type Colored = Colors & { text: string };

/** The colors of `was` on `text`, which it was changed to: those after the change move with their letters, and what was typed takes the color it is in. */
function moved(was: Colored, text: string): Colored {
  if (was.text === text) return was;
  const most = Math.min(was.text.length, text.length);
  let start = 0;
  while (start < most && was.text[start] === text[start]) start++;
  let same = 0;
  while (same < most - start && was.text.at(-1 - same) === text.at(-1 - same)) same++;
  const end = was.text.length - same;
  const now: Colored = { text, starts: [], colors: [] };
  was.starts.forEach((at, i) => {
    const to = at <= start ? at : Math.max(at, end) + text.length - was.text.length;
    // Of the colors that were in what is gone, the last goes on after it.
    if (now.starts.at(-1) === to) now.colors.pop();
    else now.starts.push(to);
    now.colors.push(was.colors[i]!);
  });
  return now;
}

/** `hint`: what an empty one shows. `focus`: it opens with the keyboard in it, after what is there. */
export function CodeField({ path, text, dark, canEdit, hint, focus, onType }: { path: string; text: string; dark: boolean; canEdit: boolean; hint?: string; focus?: boolean; onType: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focus) return;
    field.current!.focus({ preventScroll: true });
    field.current!.setSelectionRange(text.length, text.length);
  }, []);
  /** What shows: colors that were read, moved along with each change until it is read again. */
  const shown = useRef<Colored>({ text: "", starts: [], colors: [] });
  const [reads, setReads] = useState(0);
  useEffect(() => {
    const language = languageOf(path, text);
    let stop: (() => void) | undefined;
    let gone = false;
    // Without its grammar it stays plain.
    if (language)
      readerOf(text, language, dark).then(
        (reader) => {
          if (!gone) stop = readTo(reader, text.length, () => {
            if (reader.at < text.length) return;
            shown.current = { text, starts: reader.starts, colors: reader.colors };
            setReads((n) => n + 1);
          });
        },
        () => {},
      );
    return () => {
      gone = true;
      stop?.();
    };
  }, [path, text, dark]);
  const runs = useMemo(() => runsOf(text, 0, (shown.current = moved(shown.current, text))), [reads, text]);
  return (
    <div className="sandbox-file">
      <div className="sandbox-lines" aria-hidden>
        {text.split("\n").map((_, i) => i + 1).join("\n")}
      </div>
      <div className="sandbox-typed">
        <pre aria-hidden>
          {runs.map((run) => (
            <span key={run.at} style={{ color: run.color }}>
              {run.text}
            </span>
          ))}
          {/* A last line with nothing on it has its height too. */}
          {"\n"}
        </pre>
        <textarea
          ref={field}
          className="sandbox-text"
          placeholder={hint}
          aria-label={path}
          value={text}
          readOnly={!canEdit}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => {
            // Tab is two spaces in code, not the way out of it.
            if (e.key !== "Tab" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || !canEdit) return;
            e.preventDefault();
            const field = e.currentTarget;
            field.setRangeText("  ", field.selectionStart, field.selectionEnd, "end");
            onType(field.value);
          }}
        />
      </div>
    </div>
  );
}
