import { useMemo, useState } from "react";
import { hasMarks, MARKS_NOTE, showMarks } from "../text/hidden-marks";
import { DIFF_ROWS, lineDiff, tally } from "../text/line-diff";
import "./diff-view.css";

type Row = { kind: "gap" } | { kind: "same" | "cut" | "new"; n: number; text: string };

/** What changed in a file: what went on red, what came on green, and up to three lines around each change. `from`: the number of the first line of both. `branch` and `project`: where it is. */
export function DiffView({ file, before, after, from = 1, branch, project }: { file: string; before: string; after: string; from?: number; branch?: string; project?: string }) {
  const raw = useMemo(() => lineDiff(before, after), [before, after]);
  const marked = useMemo(
    () => hasMarks(file) || (!!branch && hasMarks(branch)) || (!!project && hasMarks(project)) || (raw?.some((l) => l.kind !== "hunk" && hasMarks(l.text)) ?? false),
    [file, branch, project, raw],
  );
  const rows = useMemo((): Row[] | undefined => {
    if (!raw) return undefined;
    const out: Row[] = [];
    for (const l of raw) {
      if (l.kind === "hunk") {
        if (out.length) out.push({ kind: "gap" });
      } else {
        const kind = l.kind === "del" ? "cut" : l.kind === "add" ? "new" : "same";
        const n = (l.kind === "del" ? l.old! : l.new!) + from - 1;
        out.push({ kind, n, text: showMarks(l.text) });
      }
    }
    return out;
  }, [raw, from]);
  const [chunks, setChunks] = useState(1);
  const [shownRows, setShownRows] = useState(rows);
  if (shownRows !== rows) {
    setShownRows(rows);
    setChunks(1);
  }
  const counts = useMemo(() => raw && tally(raw), [raw]);
  const shownFile = showMarks(file);
  const shown = rows ? Math.min(rows.length, chunks * DIFF_ROWS) : 0;
  const left = rows ? rows.length - shown : 0;
  return (
    <figure className="diff">
      <figcaption>
        {branch && (
          <p>
            {showMarks(branch)} {project && <span>{showMarks(project)}</span>}
          </p>
        )}
        <p>
          <span className="diff-file">{shownFile}</span>
          {counts && <ins aria-label={`${counts.add} added`}>+{counts.add.toLocaleString("en")}</ins>}
          {counts && <del aria-label={`${counts.del} removed`}>−{counts.del.toLocaleString("en")}</del>}
        </p>
      </figcaption>
      {marked && <p className="diff-note">{MARKS_NOTE}</p>}
      {!rows ? (
        <p className="diff-note">This change is too large to diff here.</p>
      ) : !rows.length ? (
        <p className="diff-note">No line changes.</p>
      ) : (
        <div className="diff-lines" tabIndex={0} role="region" aria-label={`Changes in ${shownFile}`}>
          <table>
            <tbody>
              {rows.slice(0, shown).map((row, i) =>
                row.kind === "gap" ? (
                  <tr key={`gap${i}`} className="is-gap" aria-hidden>
                    <td>⋯</td>
                    <td />
                  </tr>
                ) : (
                  <tr key={`${row.kind}${row.n}`} className={`is-${row.kind}`}>
                    <td>{row.n}</td>
                    <td>
                      {row.kind !== "same" && <span className="sr-only">{row.kind === "cut" ? "Removed: " : "Added: "}</span>}
                      <code>{row.text || " "}</code>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
          {left > 0 && (
            <button type="button" className="diff-more" onClick={() => setChunks((n) => n + 1)}>
              {left > DIFF_ROWS ? `Show ${DIFF_ROWS.toLocaleString("en")} more (${left.toLocaleString("en")} left)` : `Show the last ${left.toLocaleString("en")}`}
            </button>
          )}
        </div>
      )}
    </figure>
  );
}
