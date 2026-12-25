// Pages' page: the file's title and blocks, live for everyone on the file. The blocks are one editable element that
// editor.ts runs; this file puts it on the page with what floats over it: the bar, the menu a "/" opens, the marks over
// selected words, a link's own pill, and the grip beside the block under the pointer. The page and its one command are
// the file's Statewire host's (backend/src/host.ts), over cloudTransport: the editor hands back what the person changed
// as an Edit, and Statewire lays the edits the file hasn't answered yet over the page it has (optimistic), so typing
// never waits. Nothing is kept here.
import "./styles.css";
import {
  ArrowUp02Icon,
  CheckListIcon,
  Copy01Icon,
  Delete02Icon,
  DragDropVerticalIcon,
  File01Icon,
  Heading01Icon,
  Heading02Icon,
  Heading03Icon,
  LeftToRightListBulletIcon,
  LeftToRightListNumberIcon,
  Link02Icon,
  QuoteDownIcon,
  Redo02Icon,
  SolidLine01Icon,
  SourceCodeIcon,
  TextBoldIcon,
  TextFontIcon,
  TextIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
  Undo02Icon,
  Unlink02Icon,
} from "@hugeicons/core-free-icons";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { AppName } from "alto-ui/app-name";
import { Icon, IconButton, Item, Line, Menu, Pop, Sub, Tip, Toasts, Waiting, type AnyIcon, type Toast } from "alto-ui/kit";
import { useCanWrite } from "alto-ui/live";
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire, type Statewire } from "statewire";
import { apply, MAX, readEdit, type Edit, type Kind } from "../backend/src/doc";
import type { Commands, State } from "../backend/src/host";
import { Editor } from "./editor";
import { BIT, linkOf, type Mark } from "./inline";

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));

/** This page's edits the file hasn't answered yet, made in the page as the file has it. */
function optimistic(draft: State, command: Statewire.Command<Commands>) {
  if (command.method === "edit") apply(draft, command.params[0]);
}

/** What a block can be, as the menus name it. `find`: more words the "/" menu knows it by. */
const KINDS: { kind: Kind; label: string; icon: AnyIcon; find?: string }[] = [
  { kind: "text", label: "Text", icon: TextIcon, find: "paragraph plain" },
  { kind: "h1", label: "Heading 1", icon: Heading01Icon, find: "h1 title" },
  { kind: "h2", label: "Heading 2", icon: Heading02Icon, find: "h2" },
  { kind: "h3", label: "Heading 3", icon: Heading03Icon, find: "h3" },
  { kind: "bullet", label: "Bulleted list", icon: LeftToRightListBulletIcon, find: "ul" },
  { kind: "number", label: "Numbered list", icon: LeftToRightListNumberIcon, find: "ol ordered" },
  { kind: "todo", label: "To-do list", icon: CheckListIcon, find: "todo task checkbox" },
  { kind: "quote", label: "Quote", icon: QuoteDownIcon, find: "blockquote" },
  { kind: "code", label: "Code", icon: SourceCodeIcon, find: "pre snippet" },
  { kind: "divider", label: "Divider", icon: SolidLine01Icon, find: "line rule hr" },
];
/** A block that holds words can become any of these. */
const TURNS = KINDS.filter((k) => k.kind !== "divider");

const MARKS: { mark: Mark; label: string; icon: AnyIcon; shortcut: string }[] = [
  { mark: "bold", label: "Bold", icon: TextBoldIcon, shortcut: "mod+b" },
  { mark: "italic", label: "Italic", icon: TextItalicIcon, shortcut: "mod+i" },
  { mark: "underline", label: "Underline", icon: TextUnderlineIcon, shortcut: "mod+u" },
  { mark: "strike", label: "Strikethrough", icon: TextStrikethroughIcon, shortcut: "mod+shift+x" },
  { mark: "code", label: "Code", icon: SourceCodeIcon, shortcut: "mod+e" },
];

const coarse = matchMedia("(pointer: coarse)");
/** Too narrow for anything beside the column (styles.css). */
const narrow = matchMedia("(max-width: 720px)");
const newId = () => `b${Math.random().toString(36).slice(2, 12)}`;

/** The field a link is typed in: Enter, or its button, sets it. */
function LinkForm({ href, onSet }: { href?: string; onSet: (href: string) => void }) {
  const [text, setText] = useState(href ?? "");
  const link = linkOf(text);
  const set = (e: FormEvent) => {
    e.preventDefault();
    if (link) onSet(link);
  };
  return (
    <form className="field link-field" aria-label="Link" onSubmit={set}>
      <input aria-label="Address" placeholder="Paste or type a link" autoFocus autoComplete="off" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      <IconButton type="submit" icon={ArrowUp02Icon} label={href ? "Change link" : "Add link"} className="send" disabled={!link || link === href} />
    </form>
  );
}

function Sheet({ state, canEdit, send, editor: held }: { state: State; canEdit: boolean; send: (edit: Edit) => void; editor: { current: Editor | undefined } }) {
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** The title as it is being typed. The file's shows once the field is left. */
  const [draft, setDraft] = useState<string>();
  /** Which row of the "/" menu the keys are on. */
  const [row, setRow] = useState(0);
  /** A popup of the marks' pill is open: the pill stays while the focus is in it. */
  const [busy, setBusy] = useState(false);
  /** The button is down in the page: the marks wait until the selection is made. */
  const [dragging, setDragging] = useState(false);
  /** The block under the pointer, and where its grip goes. */
  const [grip, setGrip] = useState<{ id: string; top: number; left: number }>();
  const [gripOpen, setGripOpen] = useState(false);
  /** A block being dragged by its grip: where it would land. */
  const [drop, setDrop] = useState<{ id: string; after: string | null; top: number; left: number; width: number }>();
  const lastBox = useRef<DOMRect>(undefined);

  const blocks = state.order.flatMap((id) => state.blocks[id] ?? []);
  const editor = held.current;
  const slash = canEdit ? editor?.slash : undefined;
  const found = slash ? KINDS.filter((k) => `${k.label} ${k.kind} ${k.find}`.toLowerCase().includes(slash.query.trim().toLowerCase())) : [];
  const at = Math.min(row, found.length - 1);

  // What the editor asks of the page reads the page as it is now.
  const now = { send, found, at, slash };
  const latest = useRef(now);
  latest.current = now;

  useLayoutEffect(() => {
    const made = new Editor(root.current!, {
      id: newId,
      onChange: (edit) => latest.current.send(edit),
      onSelect: redraw,
      onKey(e) {
        const { found, at, slash } = latest.current;
        if (!slash || !found.length || e.metaKey || e.ctrlKey || e.altKey) return false;
        if (e.key === "ArrowDown") setRow((at + 1) % found.length);
        else if (e.key === "ArrowUp") setRow((at + found.length - 1) % found.length);
        else if (e.key === "Enter" || e.key === "Tab") made.pick(found[at]!.kind);
        else if (e.key === "Escape") made.dismiss();
        else return false;
        return true;
      },
      onTop() {
        const field = title.current!;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      },
      onOpen: (href) => void alto.openExternal(href).catch(() => {}),
      onLink: () => document.querySelector<HTMLElement>("[data-link]")?.click(),
    });
    held.current = made;
    redraw();
    return () => made.destroy();
  }, [held]);
  // After every draw: the editor takes the file's blocks, and keeps its own where they are the same.
  useLayoutEffect(() => {
    held.current?.editable(canEdit);
    held.current?.set(blocks);
  });
  // A "/" with nothing to offer is only a "/".
  useEffect(() => {
    if (slash && !found.length) editor?.dismiss();
  });
  useEffect(() => setRow(0), [slash?.query]);
  useEffect(() => {
    const up = () => setDragging(false);
    addEventListener("pointerup", up);
    addEventListener("resize", redraw);
    return () => (removeEventListener("pointerup", up), removeEventListener("resize", redraw));
  }, []);
  useEffect(() => {
    if (state.title) void alto.setTitle(state.title).catch(() => {});
  }, [state.title]);

  // The title is as high as its words.
  const shown = draft ?? state.title;
  useLayoutEffect(() => {
    const field = title.current!;
    field.style.height = "0";
    field.style.height = `${field.scrollHeight}px`;
  });

  const chosen = editor?.chosen();
  const live = editor?.rect();
  if (live) lastBox.current = live;
  const box = live ?? (busy ? lastBox.current : undefined);
  const marking = canEdit && !!chosen && !chosen.collapsed && !!box && !slash && !dragging && chosen.kind !== "code" && chosen.kind !== "divider";
  const linked = canEdit && !!chosen?.collapsed && !!chosen.href && !!live && !slash;
  const kind = KINDS.find((k) => k.kind === chosen?.kind);

  /** Over what is selected, or under it where a finger's own menu is over it; within the window either way. */
  const over = (b: DOMRect, height: number, below = coarse.matches || b.top < 96): CSSProperties => ({
    "--x": `${b.left + b.width / 2}px`,
    top: below ? Math.min(b.bottom + 8, innerHeight - height - 8) : b.top - height - 8,
  } as CSSProperties);
  /** A pill tells the styles how wide it is, so they keep it inside the window. */
  const sized = (el: HTMLElement | null) => void el?.style.setProperty("--w", `${el.offsetWidth}px`);
  const under = (b: DOMRect, height: number): CSSProperties => ({ left: Math.max(8, Math.min(b.left, innerWidth - 248)), ...(innerHeight - b.bottom > height + 16 ? { top: b.bottom + 6 } : { bottom: innerHeight - b.top + 6 }) });

  /** The block level with the pointer gets the grip, beside its first line. */
  function hover(e: ReactPointerEvent) {
    if (!canEdit || coarse.matches || narrow.matches || gripOpen || drop || e.buttons) return;
    const page = root.current!.getBoundingClientRect();
    const el = document.elementFromPoint(page.left + 4, e.clientY)?.closest<HTMLElement>(".blk");
    if (!el?.dataset.id) return setGrip(undefined);
    const style = getComputedStyle(el);
    const top = el.getBoundingClientRect().top + parseFloat(style.paddingTop) + (parseFloat(style.lineHeight) - 28) / 2;
    if (grip?.id !== el.dataset.id || grip.top !== top) setGrip({ id: el.dataset.id, top, left: page.left - 30 });
  }

  /** The grip dragged: the block follows as a line where it would land, and lands there when it is let go. */
  function drag(e: ReactPointerEvent<HTMLElement>, id: string) {
    if (e.button) return;
    const from = e.clientY;
    const handle = e.currentTarget;
    let to: typeof drop;
    const move = (m: PointerEvent) => {
      if (!to && Math.abs(m.clientY - from) < 5) return;
      const page = root.current!.getBoundingClientRect();
      const all = held.current!.blocks;
      // It lands before the first block whose middle is under the pointer.
      const next = all.findIndex((b) => {
        const r = held.current!.el(b.id)!.getBoundingClientRect();
        return m.clientY < r.top + r.height / 2;
      });
      const before = next < 0 ? undefined : held.current!.el(all[next]!.id)!.getBoundingClientRect();
      to = { id, after: (next < 0 ? all.at(-1) : all[next - 1])?.id ?? null, top: before ? before.top - 1 : page.bottom + 1, left: page.left, width: page.width };
      setDrop(to);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      if (!to) return;
      // The press that ends a drag isn't one on the grip's menu.
      handle.addEventListener("click", (c) => (c.preventDefault(), c.stopPropagation()), { capture: true, once: true });
      held.current!.move(to.id, to.after);
      setDrop(undefined);
      setGrip(undefined);
    };
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end, { once: true });
    handle.addEventListener("pointercancel", end, { once: true });
  }

  const gripped = grip && blocks.find((b) => b.id === grip.id);
  return (
    <>
      <header className="bar">
        <div className="bar-side">
          <h1 className="pill is-words">
            <Icon name={File01Icon} />
            <span>
              <AppName />
            </span>
          </h1>
        </div>
        <div className="bar-side">
          {canEdit ? (
            <div className="pill">
              <IconButton icon={Undo02Icon} label="Undo" shortcut="mod+z" disabled={!editor?.canUndo} onClick={() => editor?.undo()} />
              <IconButton icon={Redo02Icon} label="Redo" shortcut="mod+shift+z" disabled={!editor?.canRedo} onClick={() => editor?.undo(true)} />
            </div>
          ) : (
            <p className="pill is-words">
              <span>View only</span>
            </p>
          )}
        </div>
      </header>
      <main
        className="page"
        onPointerMove={hover}
        onPointerLeave={(e) => !gripOpen && !drop && !(e.relatedTarget instanceof Element && e.relatedTarget.closest(".grip")) && setGrip(undefined)}
        onScroll={() => (redraw(), !gripOpen && setGrip(undefined))}
        onPointerDown={(e) => (e.target as HTMLElement).closest(".doc") && setDragging(true)}
        onMouseDown={(e) => {
          // A press under the last block is a press at its end.
          if (e.target !== e.currentTarget && e.target !== root.current!.parentElement) return;
          if (e.clientY < root.current!.getBoundingClientRect().bottom) return;
          e.preventDefault();
          editor?.focus(true);
        }}
      >
        <article className="sheet">
          <textarea
            ref={title}
            className="title"
            aria-label="Title"
            placeholder="Untitled"
            rows={1}
            maxLength={MAX.title}
            readOnly={!canEdit}
            value={shown}
            onChange={(e) => {
              const text = e.target.value.replace(/\s*\n\s*/g, " ");
              setDraft(text);
              send({ title: text });
            }}
            onBlur={() => setDraft(undefined)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const end = e.currentTarget.selectionStart === shown.length && e.currentTarget.selectionEnd === shown.length;
              if (e.key === "Enter" || (e.key === "ArrowDown" && end)) e.preventDefault();
              if (e.key === "Enter" && canEdit) editor?.open();
              else if (e.key === "Enter" || (e.key === "ArrowDown" && end)) editor?.focus();
            }}
          />
          <div ref={root} className="doc" role="textbox" aria-multiline aria-label="Page" aria-readonly={!canEdit} spellCheck data-refocus />
        </article>
      </main>

      {slash && found.length > 0 && live && (
        <div className="menu floats" role="listbox" aria-label="Blocks" style={under(live, Math.min(found.length * 29 + 12, 320))} onMouseDown={(e) => e.preventDefault()}>
          {found.map((k, i) => (
            <div key={k.kind} className="mi" role="option" aria-selected={i === at} data-highlighted={i === at || undefined} onPointerMove={() => i !== at && setRow(i)} onClick={() => editor!.pick(k.kind)}>
              <Icon name={k.icon} size={16} />
              <span className="mi-text">{k.label}</span>
            </div>
          ))}
        </div>
      )}

      {marking && (
        <div ref={sized} className="pill floats marks" role="toolbar" aria-label="Selected text" style={over(box, 32)}>
          <Menu
            label="Turn into"
            tip="Turn into"
            width={188}
            onOpenChange={setBusy}
            trigger={
              <button type="button" className="tb">
                <Icon name={kind?.icon ?? TextFontIcon} />
                <span>{kind?.label ?? "Mixed"}</span>
                <Icon name="chevron-down" />
              </button>
            }
          >
            {TURNS.map((k) => (
              <Item key={k.kind} icon={k.icon} checked={k.kind === chosen.kind} onSelect={() => editor!.turn(k.kind)}>
                {k.label}
              </Item>
            ))}
          </Menu>
          <span className="pill-line" />
          {MARKS.map((m) => (
            <IconButton key={m.mark} icon={m.icon} label={m.label} shortcut={m.shortcut} on={!!(chosen.marks & BIT[m.mark])} onClick={() => editor!.mark(m.mark)} />
          ))}
          <Pop label="Link" side="bottom" onOpenChange={setBusy} trigger={<IconButton icon={Link02Icon} label="Link" shortcut="mod+k" on={!!chosen.href} data-link />}>
            {(close) => <LinkForm href={chosen.href} onSet={(href) => (close(), editor!.link(href))} />}
          </Pop>
          {chosen.href && <IconButton icon={Unlink02Icon} label="Remove link" onClick={() => editor!.link(undefined)} />}
        </div>
      )}

      {linked && !marking && (
        <div ref={sized} className="pill floats linked" style={over(live, 32, true)}>
          <Tip label="Open link">
            <button type="button" className="tb" onMouseDown={(e) => e.preventDefault()} onClick={() => void alto.openExternal(chosen.href!).catch(() => {})}>
              <Icon name={Link02Icon} />
              <span>{chosen.href!.replace(/^https?:\/\/(www\.)?|^mailto:/, "")}</span>
            </button>
          </Tip>
          <IconButton icon={Unlink02Icon} label="Remove link" onClick={() => editor!.link(undefined)} />
        </div>
      )}

      {/* It stays while its block is dragged: the drag is the pointer's hold on it. */}
      {grip && gripped && (
        <div className="grip" style={{ top: grip.top, left: grip.left }} onPointerLeave={(e) => !gripOpen && !(e.relatedTarget instanceof Element && e.relatedTarget.closest(".page")) && setGrip(undefined)}>
          <Menu label="Block" width={200} onOpenChange={setGripOpen} trigger={<IconButton icon={DragDropVerticalIcon} label="Drag to move, press for more" side="left" onPointerDown={(e) => drag(e, grip.id)} />}>
            {gripped.kind !== "divider" && (
              <>
                <Sub icon={TextFontIcon} label="Turn into" width={188}>
                  {TURNS.map((k) => (
                    <Item key={k.kind} icon={k.icon} checked={k.kind === gripped.kind} onSelect={() => editor!.turn(k.kind, [grip.id])}>
                      {k.label}
                    </Item>
                  ))}
                </Sub>
                <Line />
              </>
            )}
            <Item icon={Copy01Icon} onSelect={() => editor!.duplicate(grip.id)}>
              Duplicate
            </Item>
            <Item icon={Delete02Icon} danger onSelect={() => (editor!.remove(grip.id), setGrip(undefined))}>
              Delete
            </Item>
          </Menu>
        </div>
      )}
      {drop && <div className="drop" style={{ top: drop.top, left: drop.left, width: drop.width }} />}
    </>
  );
}

function Page({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, commands, connection } = useStatewire<State | undefined, Commands>({ transport, optimistic });
  const canEdit = useCanWrite(worker);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const editor = useRef<Editor>(undefined);
  const page = useRef(state);
  page.current = state;
  // Every edit goes to the file as it is made: the page restarts once none is on its way.
  const unsent = useRef(0);
  useEffect(() => alto.onRestart(() => !unsent.current), []);

  const said = (text: string) => setToasts([{ id: Date.now(), text, problem: true }]);

  /**
   * Sends the file an edit. One it would refuse (a block too long) is never sent: it says why, and the editor shows the
   * file's blocks again.
   */
  function send(raw: Edit) {
    const now = page.current;
    if (!now) return;
    let edit: Edit;
    try {
      edit = readEdit(raw, now);
    } catch (e) {
      editor.current?.set(now.order.flatMap((id) => now.blocks[id] ?? []), true);
      return said(errorText(e));
    }
    if (!Object.keys(edit).length) return;
    unsent.current++;
    commands
      .edit(edit)
      .catch((e: unknown) => said(errorText(e)))
      .finally(() => unsent.current--);
  }

  return (
    <>
      {state ? <Sheet state={state} canEdit={canEdit} send={send} editor={editor} /> : <Waiting connection={connection} worker={worker} what="page" />}
      <Toasts connection={connection} canEdit={canEdit} toasts={toasts} onClose={(id) => setToasts((all) => all.filter((t) => t.id !== id))} />
    </>
  );
}

function Shown({ worker, problem }: { worker?: LiveWorker; problem?: string }) {
  if (worker) return <Page worker={worker} />;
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
    id = (await alto.liveFile())?.actor ?? (await alto.files.open({ kind: "Pages" }))?.ids[0];
  } catch (e) {
    return { problem: `Open Pages from Alto. (${errorText(e)})` };
  }
  if (!id) return { problem: "Open a page from Alto's Home." };
  try {
    return { worker: await alto.liveWorkers.open(id) };
  } catch (e) {
    return { problem: errorText(e) };
  }
}

void start().then((shown) => createRoot(document.getElementById("root")!).render(<Shown {...shown} />));
