// Docs' home: what the app shows opened without a file (the manifest's appos.startPage). Every document the person
// has, as a grid of tiles: the document as a small page, its title and first blocks read live from its file, over its
// name. A press opens it in its own tab; Create makes a new one. Search narrows the grid by name. Under the pointer a
// tile has a box to select it and a menu: Share, Rename, Move to folder, Download and Delete, which appOS does to the
// file (appos.files). Selected tiles are moved or deleted together, from the bar that shows then. Delete asks first.
import { appos, CloudError, type AppFile, type LiveWorker } from "@assistant-ui/appos";
import { cloudTransport } from "@assistant-ui/appos/statewire";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useRef, useState } from "react";
import { useStatewire } from "statewire";
import type { Block } from "../backend/src/doc";
import type { Commands, State } from "../backend/src/host";
import { Button } from "./base/Button";
import { DropdownItem, DropdownMenu, DropdownSub } from "./base/DropdownMenu";
import { Icon } from "./base/Icon";
import { IconButton } from "./base/IconButton";
import { MenuSeparator } from "./base/Menu";

/** How many tiles read their file for a preview: each is a connection. The rest show the file's name alone. */
const PREVIEWS = 24;
/** The blocks a tile has room for. */
const SHOWN = 8;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * What Delete does to a document, as appOS decides it: the appOS cloud keeps a Trash, anywhere else it's for good, and
 * one shared with the person only leaves their documents. Docs guesses from the host and says it as `expect`; when
 * appOS would do otherwise, it does nothing and says what (CloudError "changed"), and Docs asks again in those words.
 */
type Kind = "trash" | "delete" | "remove";
const guess = (f: AppFile): Kind => (f.host === "appOS cloud" ? "trash" : "delete");

interface Ask {
  title: string;
  text: string;
  action: string;
}

/**
 * Delete's question for one document or several, in what it does to them: one sentence for each kind present (trash,
 * delete, remove), with its count when they're mixed, and "This can't be undone" when any is deleted for good.
 */
function question(files: AppFile[], kinds: Kind[]): Ask {
  const one = files.length === 1 ? files[0]! : undefined;
  if (one) {
    const [kind] = kinds;
    if (kind === "remove") return { title: `Remove ${one.name}?`, text: "It leaves your documents and stays with its owner.", action: "Remove" };
    if (kind === "trash") return { title: `Move ${one.name} to Trash?`, text: "It's deleted for good after 30 days. Until then it's in Trash in the appOS cloud, and nobody can open it.", action: "Move to Trash" };
    const text = one.host === "This device" ? "Its data on this device is deleted." : `It's deleted from ${one.host} for everyone who has access.`;
    return { title: `Delete ${one.name}?`, text: `${text} This can't be undone.`, action: "Delete" };
  }
  const count = (k: Kind) => kinds.filter((x) => x === k).length;
  // "They" when every one does the same; else how many do each.
  const who = (n: number) => (n === files.length ? "They" : String(n));
  const verb = (n: number, single: string, plural: string) => (n === 1 ? single : plural);
  const [trash, gone, left] = [count("trash"), count("delete"), count("remove")];
  const text = [
    trash && `${who(trash)} ${verb(trash, "goes", "go")} to Trash in the appOS cloud, where nobody can open ${verb(trash, "it", "them")}, and ${verb(trash, "is", "are")} deleted for good after 30 days.`,
    gone && `${who(gone)} ${verb(gone, "is", "are")} deleted for good now, for everyone who has access.`,
    left && `${who(left)} ${verb(left, "leaves", "leave")} your documents and ${verb(left, "stays", "stay")} with ${verb(left, "its", "their")} owner.`,
    gone && "This can't be undone.",
  ]
    .filter(Boolean)
    .join(" ");
  const what = `${files.length} documents`;
  if (trash === files.length) return { title: `Move ${what} to Trash?`, text, action: "Move to Trash" };
  if (left === files.length) return { title: `Remove ${what}?`, text, action: "Remove" };
  return { title: `Delete ${what}?`, text, action: "Delete" };
}

/** The question, in a modal dialog with Cancel focused: `answer` hears true once they press the action. */
function Confirm({ title, text, action, answer }: Ask & { answer: (yes: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="docs-confirm" aria-label={title} onClose={(e) => answer(e.currentTarget.returnValue === "yes")}>
      <form method="dialog">
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="docs-confirm-actions">
          <Button type="submit" value="no" autoFocus>
            Cancel
          </Button>
          <Button type="submit" value="yes" variant="primary">
            {action}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** A block, small: a heading, a to-do with its box, a list item with its mark, a rule, or a line of text. */
function Line({ block }: { block: Block }) {
  if (block.type === "divider") return <span className="docs-mini-rule" />;
  if (block.type === "table") return <span className="docs-mini-table" />;
  if (!block.text?.trim()) return null;
  return (
    <span className="docs-mini-line" data-type={block.type}>
      {block.type === "check" && <span className="docs-mini-box" data-checked={block.checked ? "" : undefined} />}
      <span>{block.text}</span>
    </span>
  );
}

/** A document as Markdown, for Download. */
function markdown(doc: State): string {
  const line = (b: Block): string => {
    const text = b.text ?? "";
    switch (b.type) {
      case "h1":
        return `# ${text}`;
      case "h2":
        return `## ${text}`;
      case "h3":
        return `### ${text}`;
      case "check":
        return `- [${b.checked ? "x" : " "}] ${text}`;
      case "bullet":
        return `- ${text}`;
      case "numbered":
        return `1. ${text}`;
      case "quote":
      case "callout":
        return `> ${text}`;
      case "code":
        return `\`\`\`\n${text}\n\`\`\``;
      case "divider":
        return "---";
      case "table": {
        const rows = b.rows ?? [];
        const row = (cells: string[]) => `| ${cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
        return rows.length ? [row(rows[0]!), row(rows[0]!.map(() => "---")), ...rows.slice(1).map(row)].join("\n") : "";
      }
      default:
        return text;
    }
  };
  const body = doc.order.flatMap((id) => (doc.blocks[id] ? [line(doc.blocks[id])] : [])).join("\n\n");
  return `${doc.title.trim() ? `# ${doc.title.trim()}\n\n` : ""}${body}\n`;
}

function save(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  link.download = `${name}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** A document's page, live from its file: the title, then its first blocks. `onDoc` hears the document, for Download. */
function Preview({ worker, name, onDoc }: { worker: LiveWorker; name: string; onDoc: (doc: State) => void }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state } = useStatewire<State | undefined, Commands>({ transport });
  useEffect(() => {
    if (state) onDoc(state);
  }, [state]);
  const blocks = state ? state.order.flatMap((id) => state.blocks[id] ?? []).slice(0, SHOWN) : [];
  const title = state?.title.trim();
  return (
    <>
      <span className="docs-mini-title" data-untitled={state && !title ? "" : undefined}>
        {state ? title || "Untitled" : name}
      </span>
      {blocks.map((b) => (
        <Line key={b.id} block={b} />
      ))}
    </>
  );
}

/**
 * A document's tile. `folders`: the folders its Move to folder offers. `changed`: the files are listed again.
 * `onDelete`: Delete, which asks first.
 */
function Tile({ file, live, selected, onSelect, folders, changed, fail, onDelete }: {
  file: AppFile;
  live: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  folders: string[];
  changed: () => void;
  fail: (e: unknown) => void;
  onDelete: () => void;
}) {
  const [worker, setWorker] = useState<LiveWorker>();
  const doc = useRef<State>(undefined);
  const [menu, setMenu] = useState(false);
  /** The name being typed, while Rename is on. */
  const [name, setName] = useState<string>();
  useEffect(() => {
    if (!live || !file.actor) return;
    let stale = false;
    void appos.liveWorkers.open(file.actor).then((w) => !stale && setWorker(w), () => {});
    return () => {
      stale = true;
    };
  }, [live, file.actor]);

  const act = (job: Promise<unknown>) => void job.then(changed, fail);
  const rename = () => {
    const to = name?.trim();
    setName(undefined);
    if (to && to !== file.name) act(appos.files.rename(file.address, to, { from: file.name }));
  };
  return (
    <li className="docs-tile" data-selected={selected ? "" : undefined} data-menu={menu ? "" : undefined}>
      <button type="button" className="docs-tile-open" aria-label={`Open ${file.name}`} onClick={() => void appos.files.open(file.address).catch(fail)}>
        <span className="docs-tile-ground">
          <span className="docs-page">
            {worker ? <Preview worker={worker} name={file.name} onDoc={(d) => (doc.current = d)} /> : <span className="docs-mini-title">{file.name}</span>}
          </span>
        </span>
      </button>
      <label className="docs-tile-pick" title={selected ? "Deselect" : "Select"}>
        <input type="checkbox" aria-label={`Select ${file.name}`} checked={selected} onChange={(e) => onSelect(e.target.checked)} />
        <Icon name="tick-02" size={12} />
      </label>
      <DropdownMenu
        label={file.name}
        align="end"
        open={menu}
        onOpenChange={setMenu}
        trigger={<IconButton className="docs-tile-more" size="md" icon="more-horizontal" label={`More for ${file.name}`} title="More" />}
      >
        <DropdownItem icon="share-08" onSelect={() => act(appos.files.share(file.address))}>
          Share
        </DropdownItem>
        <DropdownItem icon="pencil-edit-02" onSelect={() => setName(file.name)}>
          Rename
        </DropdownItem>
        <DropdownSub icon="files-01" label="Move to folder">
          {folders.map((folder) => (
            <DropdownItem key={folder} disabled={folder === file.folder} onSelect={() => act(appos.files.move(file.address, folder, { from: file.name }))}>
              {folder || "Top of your files"}
            </DropdownItem>
          ))}
        </DropdownSub>
        <DropdownItem icon="download-01" disabled={!worker} onSelect={() => doc.current && save(file.name, markdown(doc.current))}>
          Download
        </DropdownItem>
        <MenuSeparator />
        <DropdownItem icon="delete-02" danger onSelect={onDelete}>
          Delete
        </DropdownItem>
      </DropdownMenu>
      {name === undefined ? (
        <span className="docs-tile-name">{file.name}</span>
      ) : (
        <input
          className="docs-tile-rename"
          aria-label="Name"
          autoFocus
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(undefined);
          }}
        />
      )}
      <span className="docs-tile-meta">{[file.host, file.folder, file.shared && "Shared"].filter(Boolean).join(" · ")}</span>
    </li>
  );
}

export function Home() {
  const [files, setFiles] = useState<AppFile[]>();
  const [problem, setProblem] = useState<string>();
  const [query, setQuery] = useState("");
  /** The selected documents, by address. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [relist, setRelist] = useState(0);
  /** Delete's question while it is asked. */
  const [asking, setAsking] = useState<Ask & { answer: (yes: boolean) => void }>();
  useEffect(() => {
    let stale = false;
    const load = () =>
      void Promise.all([appos.files.list(), appos.files.recent({ limit: 50 })]).then(
        ([all, recent]) => {
          if (stale) return;
          // The ones opened here first, newest first, then the rest by name.
          const opened = new Map(recent.map((f, i) => [f.address, i]));
          setFiles([...all].sort((a, b) => (opened.get(a.address) ?? Infinity) - (opened.get(b.address) ?? Infinity)));
          // One that is gone (deleted, or renamed: its address changed) is no longer selected.
          setPicked((now) => new Set(all.flatMap((f) => (now.has(f.address) ? [f.address] : []))));
        },
        (e: unknown) => !stale && setProblem(errorText(e)),
      );
    load();
    // A document made or renamed in another tab shows when the person comes back to this one.
    const back = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      stale = true;
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [relist]);

  const fail = (e: unknown) => setProblem(errorText(e));
  const changed = () => {
    setProblem(undefined);
    setRelist((n) => n + 1);
  };
  const create = () => void appos.newLiveFile().catch(fail);
  /** The folders a document can move to: the top, and every folder one of the documents is in. */
  const folders = ["", ...new Set((files ?? []).flatMap((f) => (f.folder ? [f.folder] : [])))].sort();
  const chosen = (files ?? []).filter((f) => picked.has(f.address));
  /** The selected documents, one after another, then listed again; the first that fails says why. */
  const each = (job: (f: AppFile) => Promise<unknown>) =>
    void chosen
      .reduce((done, f) => done.then(() => job(f)), Promise.resolve<unknown>(undefined))
      .catch(fail)
      .then(() => setRelist((n) => n + 1));
  /**
   * Deletes documents once the person says yes to what it does (`kinds`, each one's), one after another, then lists
   * them again. When appOS would now do something else to one, it and the rest wait for the question in those words.
   */
  const remove = async (list: AppFile[], kinds = list.map(guess)): Promise<void> => {
    const yes = await new Promise<boolean>((answer) => setAsking({ ...question(list, kinds), answer }));
    setAsking(undefined);
    if (!yes) return;
    for (const [i, f] of list.entries()) {
      try {
        await appos.files.delete(f.address, { expect: kinds[i], from: f.name });
      } catch (e) {
        setRelist((n) => n + 1);
        if (e instanceof CloudError && e.code === "changed" && typeof e.details.kind === "string") return remove(list.slice(i), [e.details.kind as Kind, ...kinds.slice(i + 1)]);
        return fail(e);
      }
    }
    changed();
  };
  const wanted = query.trim().toLowerCase();
  const shown = files?.filter((f) => f.name.toLowerCase().includes(wanted));

  return (
    <main className="docs-home">
      <header className="docs-home-head">
        <h1>Docs</h1>
        <label className="docs-search">
          <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
          <input type="search" placeholder="Search" aria-label="Search documents" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <Button variant="primary" icon="add-01" onClick={create}>
          Create
        </Button>
      </header>
      {problem && (
        <p className="docs-home-error" role="alert">
          {problem}
        </p>
      )}
      {!shown ? (
        !problem && <p className="docs-home-note">Loading your documents…</p>
      ) : files!.length === 0 ? (
        <p className="docs-home-note">No documents yet. Create the first one.</p>
      ) : shown.length === 0 ? (
        <p className="docs-home-note">No documents match.</p>
      ) : (
        <ul className="docs-grid" data-picking={picked.size ? "" : undefined}>
          {shown.map((f, i) => (
            <Tile
              key={f.address}
              file={f}
              live={i < PREVIEWS}
              selected={picked.has(f.address)}
              onSelect={(on) => setPicked((now) => new Set(on ? [...now, f.address] : [...now].filter((a) => a !== f.address)))}
              folders={folders}
              changed={changed}
              fail={fail}
              onDelete={() => void remove([f])}
            />
          ))}
        </ul>
      )}
      {chosen.length > 0 && (
        <div className="docs-bar" role="toolbar" aria-label="Selected documents">
          <span className="docs-bar-count">{chosen.length} selected</span>
          <DropdownMenu label="Move to folder" side="top" align="center" trigger={<Button variant="ghost" size="sm" icon="files-01">Move</Button>}>
            {folders.map((folder) => (
              <DropdownItem key={folder} onSelect={() => each((f) => (f.folder === folder ? Promise.resolve() : appos.files.move(f.address, folder, { from: f.name })))}>
                {folder || "Top of your files"}
              </DropdownItem>
            ))}
          </DropdownMenu>
          <Button variant="ghost" size="sm" icon="delete-02" onClick={() => void remove(chosen)}>
            Delete
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())}>
            Clear
          </Button>
        </div>
      )}
      {asking && <Confirm key={asking.title} {...asking} />}
    </main>
  );
}
