// IDE's page: a project's files in a sidebar, the open ones as tabs, and the one in front in an editor, live for
// everyone on the project. The state and the commands are the file's Statewire host's (backend/src/host.ts), over
// cloudTransport; an agent's change shows the moment it is made. What is typed is written 600ms after the last key, and
// kept here until the project has it. Which files are open is this page's alone. Drawn with the kit (alto-ui/kit,
// .claude/skills/alto-app/design.md).
import "./styles.css";
import { Add01Icon, Delete02Icon, Edit02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { AppName } from "alto-ui/app-name";
import { Confirm, Dialog, IconButton, Item, Menu, Sidebar, SidebarItem, SidebarSection, TabStrip, Toasts, Waiting, type Toast } from "alto-ui/kit";
import { Panels, usePanels } from "alto-ui/kit/panels";
import { useCanWrite } from "alto-ui/live";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire, type Statewire } from "statewire";
import type { Commands, State } from "../backend/src/host";
import { Editor } from "./editor";

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));

type File = State["files"][number];
type Folder = { name: string; folders: Folder[]; files: File[] };

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The files as folders, A to Z: a folder is the part of a path before a slash. */
function tree(files: File[]): Folder {
  const root: Folder = { name: "", folders: [], files: [] };
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    let at = root;
    for (const name of file.path.split("/").slice(0, -1)) {
      let next = at.folders.find((f) => f.name === name);
      if (!next) at.folders.push((next = { name, folders: [], files: [] }));
      at = next;
    }
    at.files.push(file);
  }
  return root;
}

/** A command as the page shows it before the project answers. */
function optimistic(draft: State, command: Statewire.Command<Commands>) {
  const file = draft.files.find((f) => f.id === command.params[0]);
  if (command.method === "create") {
    if (!file) draft.files.push({ id: command.params[0], path: command.params[1].trim(), text: command.params[2] ?? "" });
  } else if (command.method === "write") {
    if (file) file.text = command.params[1];
  } else if (command.method === "rename") {
    if (file) file.path = command.params[1].trim();
  } else draft.files = draft.files.filter((f) => f !== file);
}

/**
 * What is typed in each file and isn't in the project yet: written 600ms after the last key. Text the project refused
 * stays, so nothing typed is lost, and goes again with the next key or ⌘S.
 */
function useEdits(write: (id: string, text: string) => Promise<unknown>, refused: (e: unknown) => void) {
  const [, redraw] = useState(0);
  const latest = useRef({ write, refused });
  latest.current = { write, refused };
  const [edits] = useState(() => {
    let typed: Record<string, string> = {};
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const set = (next: Record<string, string>) => {
      typed = next;
      redraw((n) => n + 1);
    };
    const without = (id: string) => Object.fromEntries(Object.entries(typed).filter(([other]) => other !== id));
    async function send(id: string): Promise<boolean> {
      clearTimeout(timers.get(id));
      timers.delete(id);
      const text = typed[id];
      if (text === undefined) return true;
      try {
        await latest.current.write(id, text);
      } catch (e) {
        latest.current.refused(e);
        return false;
      }
      // Unless more was typed meanwhile: that goes when its own time comes.
      if (typed[id] === text) set(without(id));
      return true;
    }
    return {
      text: (file: File) => typed[file.id] ?? file.text,
      type(id: string, text: string) {
        set({ ...typed, [id]: text });
        clearTimeout(timers.get(id));
        timers.set(id, setTimeout(() => void send(id), 600));
      },
      /** Writes everything typed now. Whether the project took it all. */
      flush: async () => (await Promise.all(Object.keys(typed).map(send))).every(Boolean),
      waiting: () => Object.keys(typed).length > 0,
      /** A file that is gone takes what was typed in it along. */
      keep(files: File[]) {
        for (const id of Object.keys(typed)) if (!files.some((f) => f.id === id)) (clearTimeout(timers.get(id)), timers.delete(id), set(without(id)));
      },
    };
  });
  return edits;
}

function Project({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, commands, connection } = useStatewire<State | undefined, Commands>({ transport, optimistic });
  const canEdit = useCanWrite(worker);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const say = (e: unknown) => setToasts([{ id: Date.now(), text: errorText(e), problem: true }]);
  const edits = useEdits((id, text) => commands.write(id, text), say);

  const files = state?.files;
  useEffect(() => {
    if (files) edits.keep(files);
  }, [edits, files]);
  // ⌘S is Alto's, which saves a draft to a folder and says Saved. With text here still to write it waits for that, and
  // goes on to Alto only once the project has it. Alto restarting the page waits for it too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key?.toLowerCase() !== "s" || !edits.waiting()) return;
      e.preventDefault();
      const { key, metaKey, ctrlKey } = e;
      void edits.flush().then((ok) => ok && document.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey, ctrlKey, bubbles: true, cancelable: true })));
    };
    const leave = () => void edits.flush();
    document.addEventListener("keydown", onKey);
    addEventListener("pagehide", leave);
    const stop = alto.onRestart(async () => (await edits.flush()) && !edits.waiting());
    return () => {
      document.removeEventListener("keydown", onKey);
      removeEventListener("pagehide", leave);
      stop();
    };
  }, [edits]);

  /** The open files, as the person left them: until they open or close one, the first file alone. */
  const [tabs, setTabs] = useState<string[]>();
  const [front, setFront] = useState<string>();
  const root = useMemo(() => tree(files ?? []), [files]);
  const [naming, setNaming] = useState<{ open: boolean; file?: File; path: string }>({ open: false, path: "" });
  const [removing, setRemoving] = useState<{ open: boolean; file?: File }>({ open: false });
  const sending = useRef(false);

  if (!files) return <Waiting connection={connection} worker={worker} what="project" />;

  let first = root;
  while (!first.files.length && first.folders.length) first = first.folders[0]!;
  const ids = tabs ?? first.files.slice(0, 1).map((f) => f.id);
  const open = ids.flatMap((id) => files.find((f) => f.id === id) ?? []);
  const current = open.find((f) => f.id === front) ?? open[0];

  function show(id: string) {
    if (!ids.includes(id)) setTabs([...ids, id]);
    setFront(id);
  }
  function close(id: string) {
    const at = open.findIndex((f) => f.id === id);
    setTabs(ids.filter((other) => other !== id));
    if (current?.id === id) setFront((open[at + 1] ?? open[at - 1])?.id);
  }
  const newFile = () => setNaming({ open: true, path: "" });

  async function name(e: FormEvent) {
    e.preventDefault();
    const path = naming.path.trim();
    if (!path || sending.current) return;
    sending.current = true;
    try {
      if (naming.file) await commands.rename(naming.file.id, path);
      else {
        const id = crypto.randomUUID();
        show(id);
        await commands.create(id, path);
      }
      setNaming((now) => ({ ...now, open: false }));
    } catch (e) {
      say(e);
    } finally {
      sending.current = false;
    }
  }

  // Two open files of one name show their whole paths.
  const label = (file: File) => (open.some((other) => other !== file && nameOf(other.path) === nameOf(file.path)) ? file.path : nameOf(file.path));
  const add = canEdit && <IconButton icon={Add01Icon} label="New file" onClick={newFile} />;
  return (
    <>
      <Panels
        headers={{
          left: (
            <span>
              <AppName />
            </span>
          ),
          main: (
            <>
              {current ? <TabStrip label="Open files" tabs={open.map((f) => ({ id: f.id, label: label(f) }))} value={current.id} onChange={setFront} onClose={close} add={add} /> : <span className="grow" />}
              {!canEdit && <small className="view-only">View only</small>}
            </>
          ),
        }}
        sizes={{ left: ["15rem", "10rem", "24rem"] }}
        left={
          <Sidebar label="Files" nav={canEdit && <SidebarItem icon={Add01Icon} onClick={newFile}>New file</SidebarItem>}>
            <Rows folder={root} front={current?.id} show={show} menu={canEdit ? (file) => <FileMenu file={file} rename={() => setNaming({ open: true, file, path: file.path })} remove={() => setRemoving({ open: true, file })} /> : undefined} />
          </Sidebar>
        }
      >
        {current ? (
          <Editor key={current.id} path={current.path} text={edits.text(current)} readOnly={!canEdit} onType={(text) => edits.type(current.id, text)} />
        ) : (
          <div className="alone">
            <p>{files.length ? "No file open." : "No files yet."}</p>
            {canEdit && !files.length && (
              <button type="button" className="solid-btn" onClick={newFile}>
                New file
              </button>
            )}
          </div>
        )}
      </Panels>
      <Dialog
        open={naming.open}
        onOpenChange={(open) => setNaming((now) => ({ ...now, open }))}
        title={naming.file ? `Rename ${nameOf(naming.file.path)}` : "New file"}
        about="A slash puts it in a folder: src/main.ts"
        foot={
          <>
            <button type="button" className="outline-btn" onClick={() => setNaming((now) => ({ ...now, open: false }))}>
              Cancel
            </button>
            <button type="submit" form="name-file" className="solid-btn" disabled={!naming.path.trim()}>
              {naming.file ? "Rename" : "Create"}
            </button>
          </>
        }
      >
        <form id="name-file" onSubmit={name}>
          <label className="panel-named">
            <span>Path</span>
            <span className="field">
              <input autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={naming.path} onChange={(e) => setNaming((now) => ({ ...now, path: e.target.value }))} />
            </span>
          </label>
        </form>
      </Dialog>
      <Confirm
        open={removing.open}
        onOpenChange={(open) => setRemoving((now) => ({ ...now, open }))}
        title={`Remove ${removing.file ? nameOf(removing.file.path) : "this file"}?`}
        action="Remove"
        onAction={() => commands.remove(removing.file!.id).catch(say)}
      >
        It's gone for everyone on the project.
      </Confirm>
      <Toasts connection={connection} canEdit={canEdit} toasts={toasts} onClose={(id) => setToasts((all) => all.filter((t) => t.id !== id))} />
    </>
  );
}

/** A folder's rows: its folders, each folding, then its files. */
function Rows({ folder, front, show, menu }: { folder: Folder; front?: string; show: (id: string) => void; menu?: (file: File) => React.ReactNode }) {
  const { closeSheet } = usePanels();
  return (
    <>
      {folder.folders.map((inside) => (
        <SidebarSection key={inside.name} label={inside.name}>
          <div className="folder">
            <Rows folder={inside} front={front} show={show} menu={menu} />
          </div>
        </SidebarSection>
      ))}
      {folder.files.map((file) => (
        // On a phone the sidebar is a sheet: the file takes its place.
        <SidebarItem key={file.id} selected={file.id === front} onClick={() => (show(file.id), closeSheet())} end={menu?.(file)}>
          {nameOf(file.path)}
        </SidebarItem>
      ))}
    </>
  );
}

function FileMenu({ file, rename, remove }: { file: File; rename: () => void; remove: () => void }) {
  return (
    <Menu label={nameOf(file.path)} align="end" trigger={<IconButton icon={MoreHorizontalIcon} label="More" />}>
      <Item icon={Edit02Icon} onSelect={rename}>
        Rename
      </Item>
      <Item icon={Delete02Icon} onSelect={remove}>
        Remove
      </Item>
    </Menu>
  );
}

function Page({ worker, problem }: { worker?: LiveWorker; problem?: string }) {
  if (worker) return <Project worker={worker} />;
  return (
    <div className="alone" role="alert">
      <p>{problem}</p>
    </div>
  );
}

/** The file Alto opened the app on, or one the person picks. */
async function start(): Promise<{ worker?: LiveWorker; problem?: string }> {
  let id: string | undefined;
  try {
    id = (await alto.liveFile())?.actor ?? (await alto.files.open({ kind: "IDE" }))?.ids[0];
  } catch (e) {
    return { problem: `Open IDE from Alto. (${errorText(e)})` };
  }
  if (!id) return { problem: "Open an IDE file from Alto's Home." };
  try {
    return { worker: await alto.liveWorkers.open(id) };
  } catch (e) {
    return { problem: errorText(e) };
  }
}

void start().then((shown) => createRoot(document.getElementById("root")!).render(<Page {...shown} />));
