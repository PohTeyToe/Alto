// A table in a page: the kit's (EditTable). What it holds is the block's text (doc.ts's tableText), which main.tsx hands
// it and takes back whole at every change.
import { EditTable } from "alto-ui/kit";
import { useEffect, useRef, useState } from "react";
import { MAX, tableText } from "../backend/src/doc";
import { rowsOf } from "./clip";

/**
 * `text`: the table's rows, as the file has them. `onWrite`: the rows as this person just made them. `canEdit`: a
 * viewer's table is only read. `focus`: this person just made it, so the keyboard starts in its first cell.
 * `onProblem`: a line for the person, about why a change wasn't made.
 */
export function DocTable({ text, canEdit, focus, onWrite, onProblem }: { text: string; canEdit: boolean; focus?: boolean; onWrite: (text: string) => void; onProblem: (text: string) => void }) {
  // What is shown is this person's own, the moment they type it; what someone else changed meanwhile replaces it.
  const [rows, setRows] = useState(() => rowsOf(text));
  const mine = useRef(text);
  useEffect(() => {
    if (text === mine.current) return;
    mine.current = text;
    setRows(rowsOf(text));
  }, [text]);
  const change = (made: string[][]) => {
    const written = tableText(made);
    if (written.length > MAX.text) return onProblem(`A table holds at most ${MAX.text.toLocaleString("en-US")} characters.`), false;
    mine.current = written;
    setRows(made);
    onWrite(written);
    return true;
  };
  return <EditTable label="Table" rows={rows} focus={focus} onChange={canEdit ? change : undefined} />;
}
