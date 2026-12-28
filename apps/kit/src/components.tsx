// The kit's pieces, each running from its file in examples/, with that file's own code in a tab beside it.
import { ArrowUpRight01Icon, Note01Icon } from "@hugeicons/core-free-icons";
import { cx, IconButton, Pop, Segments } from "alto-ui/kit";
import { Code } from "alto-ui/kit/code";
import { CopyButton } from "alto-ui/kit/copy-button";
import { memo, startTransition, useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { Pieces, Stage } from "./pieces";

const RUN = import.meta.glob<ComponentType>("./examples/*.tsx", { eager: true, import: "default" });
const CODE = import.meta.glob<string>("./examples/*.tsx", { eager: true, import: "default", query: "?raw" });

/** Opens a piece as a file of its own. None where nothing may be opened: in a file somebody only views. */
export type Open = ((piece: string) => void) | undefined;

const VIEWS: { value: "preview" | "code"; label: string }[] = [
  { value: "preview", label: "Preview" },
  { value: "code", label: "Code" },
];
type View = (typeof VIEWS)[number]["value"];
const codeOf = (file: string) => CODE[`./examples/${file}.tsx`]!.trimEnd();

/** What the open tab shows. The piece stays under its code, out of reach, so it is as it was left. */
function Body({ file, stage, view, behind }: { file: string; stage?: Stage; view: View; behind?: ReactNode }) {
  const Example = RUN[`./examples/${file}.tsx`]!;
  return (
    <div className="views">
      <div className={cx("stage", stage && `is-${stage}`)} inert={view === "code"}>
        <Example />
        {behind}
      </div>
      {view === "code" && (
        <>
          <div className="source">
            <Code bare code={codeOf(file)} language="tsx" />
          </div>
          <div className="pill source-copy">
            <CopyButton text={codeOf(file)} label="Copy code" />
          </div>
        </>
      )}
    </div>
  );
}

/** A piece by itself, in a file of its own (file.tsx). */
export function Shown({ file, name, stage }: { file: string; name: string; stage?: Stage }) {
  const [view, setView] = useState<View>("preview");
  return (
    <div className="shown">
      <div className="shown-head">
        <Segments label={name} value={view} options={VIEWS} onChange={setView} />
      </div>
      <Body file={file} stage={stage} view={view} />
    </div>
  );
}

/** Drawn again only when what it is given changes, not as more come after it. */
const Cell = memo(function Cell({ piece: [file, name, about, stage], open, foot, behind }: { piece: Pieces[number]; open: Open; foot?: (piece: string) => ReactNode; behind?: ReactNode }) {
  const [view, setView] = useState<View>("preview");
  return (
    <section id={file} className={cx("cell", (stage || file === "code") && "is-wide", view === "code" && "is-code")} aria-labelledby={`${file}-name`}>
      <div className="cell-head">
        <h2 id={`${file}-name`}>{name}</h2>
        <div className="cell-end">
          <Pop label={`Notes on ${name}`} align="end" trigger={<IconButton icon={Note01Icon} label="Notes" />}>
            <p className="note">{about}</p>
          </Pop>
          {open && <IconButton icon={ArrowUpRight01Icon} label="Open as a file" onClick={() => open(file)} />}
          <Segments label={name} value={view} options={VIEWS} onChange={setView} />
        </div>
      </div>
      <Body file={file} stage={stage} view={view} behind={behind} />
      {foot?.(file)}
    </section>
  );
});

/** As many as fill a large screen, and how many come at a time after them. */
const FIRST = 24;
const STEP = 12;

/**
 * A page's pieces as a grid, each in a cell under its name and its tabs. One with a stage of its own size takes a whole
 * row, as code does, which is wide. `foot`: what goes under a piece (Registry's command to install it). `behind`: what stands behind each.
 * The first ones show at once and the rest follow a few at a time, so the page answers while they come: as it opens,
 * and when there are more again after a search.
 */
export function Grid({ pieces, open, foot, behind }: { pieces: Pieces; open?: Open; foot?: (piece: string) => ReactNode; behind?: ReactNode }) {
  const [count, setCount] = useState(FIRST);
  const most = Math.max(FIRST, pieces.length);
  if (count > most) setCount(most);
  const more = count < pieces.length;
  useEffect(() => {
    if (more) startTransition(() => setCount(count + STEP));
  }, [more, count]);
  return (
    <div className="grid is-pieces">
      {pieces.slice(0, count).map((piece) => (
        <Cell key={piece[0]} piece={piece} open={open} foot={foot} behind={behind} />
      ))}
    </div>
  );
}
