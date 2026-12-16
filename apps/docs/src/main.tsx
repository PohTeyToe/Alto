// Docs' page: the file's document, live for everyone on the file. It is drawn with the Base design system's document
// editor (src/base, Docs' copy of it: ../base.mjs): the top bar, the page of blocks and the outline. The document and
// its one command are the file's Statewire host's (backend/src/host.ts), over cloudTransport. The editor hands back the
// whole list of blocks after every change; the page sends the file what differs (diff), and Statewire lays the edits
// the file hasn't answered yet over the document it has (optimistic), so typing never waits. Nothing is kept here.
import "./styles.css";
import { appos, CloudError, type LiveWorker } from "@assistant-ui/appos";
import { cloudTransport } from "appos-statewire/client";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire, type Statewire } from "statewire";
import { apply, readEdit, type Block, type Edit } from "../backend/src/doc";
import type { Commands, State } from "../backend/src/host";
import { DocEditor } from "./base/DocEditor";
import { DocOutline, type DocOutlineHeading } from "./base/DocOutline";
import { DocTopBar } from "./base/DocTopBar";

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));

/** This page's edits the file hasn't answered yet, made in the document as the file has it. */
function optimistic(draft: State, command: Statewire.Command<Commands>) {
  if (command.method === "edit") apply(draft, command.params[0]);
}

/** What a document with no blocks shows, so there is a line to type in. It is kept with the first edit. */
const START: Block[] = [{ id: "b0", type: "paragraph", text: "" }];

/**
 * The blocks in both lists that changed place: all but the most that kept their order (a longest run, found from the
 * end). Of two that swapped, the lower one moved, so it goes after the other wherever someone else has put that.
 */
function movedIds(before: Block[], after: Block[]): Set<string> {
  const at = new Map(before.map((b, i) => [b.id, i]));
  const stayed = after.flatMap((b) => at.get(b.id) ?? []).reverse();
  // Patience sorting: ends[k] is the stayed index ending the best falling run of k + 1 places; from[i] is i's previous.
  const ends: number[] = [];
  const from: number[] = [];
  stayed.forEach((place, i) => {
    let lo = 0;
    for (let hi = ends.length; lo < hi; ) {
      const mid = (lo + hi) >> 1;
      if (stayed[ends[mid]!]! > place) lo = mid + 1;
      else hi = mid;
    }
    from[i] = lo ? ends[lo - 1]! : -1;
    ends[lo] = i;
  });
  const kept = new Set<number>();
  for (let i = ends.at(-1) ?? -1; i >= 0; i = from[i]!) kept.add(stayed[i]!);
  return new Set(stayed.filter((place) => !kept.has(place)).map((place) => before[place]!.id));
}

/**
 * What turns the blocks `before` into `after`: the ones that are new or differ, where the new and moved ones go, and
 * the ones that went. Only those are placed, so someone else's moves of other blocks stay.
 */
function diff(before: Block[], after: Block[]): Edit {
  const was = new Map(before.map((b) => [b.id, b]));
  const ids = new Set(after.map((b) => b.id));
  const moved = movedIds(before, after);
  return {
    put: after.filter((b) => was.get(b.id) !== b && JSON.stringify(was.get(b.id)) !== JSON.stringify(b)),
    place: after.flatMap((b, i) => (moved.has(b.id) || !was.has(b.id) ? [{ id: b.id, after: after[i - 1]?.id ?? null }] : [])),
    remove: before.filter((b) => !ids.has(b.id)).map((b) => b.id),
  };
}

const LEVELS = { h1: 1, h2: 2, h3: 3 } as const;

/** Wide enough for the outline beside the page. */
const wide = window.matchMedia("(min-width: 960px)");
const useWide = () =>
  useSyncExternalStore(
    (changed) => {
      wide.addEventListener("change", changed);
      return () => wide.removeEventListener("change", changed);
    },
    () => wide.matches,
  );

function Doc({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, commands } = useStatewire<State | undefined, Commands>({ transport, optimistic });
  const canEdit = worker.roles.includes("owner") || worker.roles.includes("editor");
  const [saving, setSaving] = useState(0);
  const [problem, setProblem] = useState<string>();
  /** How many edits the file refused, and the block of the last one, shown again once the editor is drawn anew. */
  const [refused, setRefused] = useState({ times: 0, block: "" });
  const [outline, setOutline] = useState(true);
  const roomy = useWide();
  useLayoutEffect(() => {
    if (refused.block) document.querySelector(`[data-doc-block="${refused.block}"]`)?.scrollIntoView({ block: "nearest" });
  }, [refused]);
  if (!state) return null;

  const blocks = state.order.flatMap((id) => state.blocks[id] ?? []);
  const headings = blocks.flatMap((b): DocOutlineHeading[] => (b.type in LEVELS && b.text?.trim() ? [{ id: b.id, text: b.text, level: LEVELS[b.type as keyof typeof LEVELS] }] : []));

  /**
   * Sends the file an edit. One it would refuse (a block too long) is never made here, and says why. What was typed or
   * pasted stays on the page until a block's text changes, so the editor is drawn again from the file's blocks.
   */
  function send(raw: Edit) {
    let edit: Edit;
    try {
      edit = readEdit(raw, state!);
    } catch (e) {
      setRefused(({ times }) => ({ times: times + 1, block: raw.put?.[0]?.id ?? "" }));
      return setProblem(errorText(e));
    }
    if (!Object.keys(edit).length) return;
    setSaving((n) => n + 1);
    commands
      .edit(edit)
      .then(
        () => setProblem(undefined),
        (e: unknown) => setProblem(errorText(e)),
      )
      .finally(() => setSaving((n) => n - 1));
  }

  return (
    <DocEditor
      key={refused.times}
      value={blocks.length ? blocks : START}
      onChange={(next) => send(diff(blocks, next))}
      title={state.title}
      onTitleChange={(title) => send({ title })}
      readOnly={!canEdit}
      header={
        <DocTopBar
          title={state.title}
          onRename={canEdit ? (title) => send({ title }) : undefined}
          status={problem ?? (!canEdit ? "View only" : saving ? "Saving" : "Saved")}
          outlineOpen={outline}
          onOutlineOpenChange={roomy && headings.length ? setOutline : undefined}
          onShare={() => void appos.share(worker.id).catch((e: unknown) => setProblem(errorText(e)))}
        />
      }
      aside={
        roomy && outline && headings.length ? (
          <div className="docs-outline">
            <DocOutline headings={headings} onSelect={(id) => document.querySelector(`[data-doc-block="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })} />
          </div>
        ) : undefined
      }
    />
  );
}

/** The file appOS opened the app on, or one the person picks. */
async function start(): Promise<{ worker?: LiveWorker; problem?: string }> {
  let id: string | undefined;
  try {
    id = (await appos.liveFile())?.actor ?? (await appos.files.open({ kind: "Docs" }))?.ids[0];
  } catch (e) {
    return { problem: `Open Docs from appOS. (${errorText(e)})` };
  }
  if (!id) return { problem: "Open a document from appOS's Home, or make one with New file." };
  try {
    return { worker: await appos.liveWorkers.open(id) };
  } catch (e) {
    return { problem: errorText(e) };
  }
}

void start().then(({ worker, problem }) =>
  createRoot(document.getElementById("root")!).render(<div className="os-root docs">{worker ? <Doc worker={worker} /> : <p className="docs-problem">{problem}</p>}</div>),
);
