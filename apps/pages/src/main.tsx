// Pages' page: the file's title and blocks, live for everyone on the file. The blocks are one editable element that
// editor.ts runs; this file puts it on the page with what floats over it: the bar, whose first pill is the page's own
// (its icon and title, with the page's menu), the menu a "/" opens, the marks over
// selected words, a link's own pill, and the grip beside the block under the pointer. Over the title are the page's
// cover and icon, and the buttons that add them. A drag from the ground beside the column draws a band, which picks the
// blocks it touches whole (alto-ui/marquee). The page and its one command are
// the file's Statewire host's (backend/src/host.ts), over cloudTransport: the editor hands back what the person changed
// as an Edit, and Statewire lays the edits the file hasn't answered yet over the page it has (optimistic), so typing
// never waits. Nothing is kept here.
import "./styles.css";
import {
  ArrowUp02Icon,
  CheckListIcon,
  ClipboardIcon,
  Copy01Icon,
  Delete02Icon,
  DragDropVerticalIcon,
  File01Icon,
  Heading01Icon,
  Heading02Icon,
  Heading03Icon,
  Image01Icon,
  LeftToRightListBulletIcon,
  LeftToRightListNumberIcon,
  Link02Icon,
  PencilEdit02Icon,
  PinIcon,
  QuoteDownIcon,
  Redo02Icon,
  Settings01Icon,
  Share08Icon,
  SmileIcon,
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
import { useAppName } from "alto-ui/app-name";
import { copyText } from "alto-ui/clipboard";
import { ChoiceField, Dialog, Fold, Icon, IconButton, Item, LikeButton, Line, Menu, Pop, Skeleton, SkeletonReveal, Sub, Switch, Tip, Toasts, useBack, Waiting, type AnyIcon, type Toast } from "alto-ui/kit";
import { BACKGROUNDS, Bg } from "alto-ui/kit/bg";
import { ThemeToggle, useDark } from "alto-ui/kit/theme";
import { useCanWrite } from "alto-ui/live";
import { useMarquee } from "alto-ui/marquee";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire, type Statewire } from "statewire";
import { apply, MAX, readEdit, type Edit, type Kind } from "../backend/src/doc";
import type { Commands, State } from "../backend/src/host";
import { toText } from "./clip";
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

/**
 * How this person likes a page shown, on this device. It is a view setting, so the page's own storage keeps it: a
 * browser that empties that brings back the usual look, and nothing of the page is lost.
 */
type Prefs = { size: "small" | "default" | "large"; wide: boolean; spell: boolean };
const SIZES = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
] as const;
const PREFS = "pages.prefs";
function usePrefs(): [Prefs, (change: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    let kept: Partial<Prefs> = {};
    try {
      kept = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<Prefs>;
    } catch {
      // Nothing kept, or nothing that can be read: the usual look.
    }
    return { size: SIZES.find((s) => s.value === kept.size)?.value ?? "default", wide: kept.wide === true, spell: kept.spell !== false };
  });
  const change = (to: Partial<Prefs>) => {
    const next = { ...prefs, ...to };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS, JSON.stringify(next));
    } catch {
      // It holds until the page closes.
    }
  };
  return [prefs, change];
}

const coarse = matchMedia("(pointer: coarse)");
/** Too narrow for anything beside the column (styles.css). */
const narrow = matchMedia("(max-width: 720px)");
const newId = () => `b${Math.random().toString(36).slice(2, 12)}`;

/** The emoji a page's icon is picked from: faces, marks, work, places, nature, food, play, animals. */
const EMOJI = "😀 😊 😎 🥳 🤔 👋 🤝 🙌 ❤️ 🔥 ⭐ ✨ 🎉 💡 📌 🎯 📝 📚 📖 📅 ✅ 📈 💼 💰 💻 🛠️ 🔬 🧪 🔒 🔑 💬 📣 🚀 🧭 🗺️ ✈️ 🏠 🏝️ ⛰️ 🌍 🌱 🌸 🌳 🌈 ☀️ 🌙 ❄️ 🌊 ☕ 🍕 🍎 🥑 🍰 🍷 🎵 🎨 🎬 📷 🎮 ⚽ 🏃 🧘 🐶 🐱 🦊 🐻 🐝 🦋 🐢 🐳 🦉 🌵".split(" ");

/** The emoji to pick a page's icon from, and with one picked already, the way to take it off. */
function Icons({ value, onPick }: { value: string; onPick: (icon: string) => void }) {
  return (
    <>
      <div className="icons" role="group" aria-label="Icons">
        {EMOJI.map((emoji) => (
          <button key={emoji} type="button" aria-pressed={emoji === value} onClick={() => onPick(emoji)}>
            {emoji}
          </button>
        ))}
      </div>
      {value && (
        <div className="pick-foot">
          <button type="button" className="tb is-danger" onClick={() => onPick("")}>
            <Icon name={Delete02Icon} />
            <span>Remove icon</span>
          </button>
        </div>
      )}
    </>
  );
}

/** The wallpapers to pick a page's cover from, each a small picture of itself, and under them whether the cover flows. */
function Covers({ value, dark, motion, onPick, onMotion }: { value: string; dark: boolean; motion: boolean; onPick: (cover: string) => void; onMotion: (motion: boolean) => void }) {
  return (
    <>
    <div className="covers" role="group" aria-label="Covers">
      {Object.keys(BACKGROUNDS).map((name) => (
        <Tip key={name} label={name[0]!.toUpperCase() + name.slice(1)}>
          <button type="button" aria-label={name} aria-pressed={name === value} onClick={() => onPick(name)}>
            <Bg name={name} dark={dark} swatch />
          </button>
        </Tip>
      ))}
    </div>
    <label className="panel-switch covers-motion">
      Motion
      <Switch label="Motion" on={motion} onChange={onMotion} />
    </label>
    </>
  );
}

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

/**
 * What floats over the page while `show`: it comes in (styles.css, .floats) and, a little quicker, goes the way it
 * came, showing as it goes what it showed last. `children` is asked only while it shows.
 */
function Float({ show, children }: { show: boolean; children: () => ReactNode }) {
  const last = useRef<ReactNode>(null);
  const [here, setHere] = useState(show);
  if (show) last.current = children();
  if (show && !here) setHere(true);
  useEffect(() => {
    if (show) return;
    const gone = setTimeout(() => setHere(false), 80);
    return () => clearTimeout(gone);
  }, [show]);
  return here ? (
    <div className="float" data-leaving={!show || undefined} inert={!show}>
      {last.current}
    </div>
  ) : null;
}

/** `say`: a line for the person, about what was just done or, as a `problem`, what went wrong. */
function Sheet({ state, canEdit, send, say, editor: held }: { state: State; canEdit: boolean; send: (edit: Edit) => void; say: (text: string, problem?: boolean) => void; editor: { current: Editor | undefined } }) {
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
  const name = useAppName();
  const dark = useDark();
  /** Where the focus goes as the page's menu closes, when a row of it sent it somewhere: the title, a picker's button. */
  const next = useRef<HTMLElement>(null);
  const back = useBack();
  /** The title takes the focus with all of it selected: Rename. */
  const renaming = useRef(false);

  /** A row of the page's menu that goes on at something on the page: the page scrolls to its top, where they all are. */
  function go(to: HTMLElement | null, then?: () => void) {
    next.current = to;
    root.current!.closest(".page")!.scrollTo({ top: 0 });
    // Once the menu is gone and the focus is there.
    if (then) setTimeout(then, 150);
  }
  const picker = (what: "icon" | "cover") => document.querySelector<HTMLElement>(`.fold[data-open] [data-pick="${what}"]`);
  // The icon and the cover as they last were, to show while they fold away.
  const kept = useRef({ icon: state.icon, cover: state.cover });
  if (state.icon) kept.current.icon = state.icon;
  if (state.cover) kept.current.cover = state.cover;
  const { icon, cover } = kept.current;
  /** The dialog the app's icon opens. */
  const [about, setAbout] = useState(false);
  const [prefs, setPrefs] = usePrefs();
  const [settings, setSettings] = useState(false);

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
  // A grip that went with its menu open (its block was dragged, or deleted) takes the menu with it, unheard: no menu
  // is open then, or the next block's grip would never come.
  useEffect(() => {
    if (!grip) setGripOpen(false);
  }, [grip]);
  useEffect(() => {
    const up = () => setDragging(false);
    addEventListener("pointerup", up);
    addEventListener("resize", redraw);
    return () => (removeEventListener("pointerup", up), removeEventListener("resize", redraw));
  }, []);
  useEffect(() => {
    if (state.title) void alto.setTitle(state.title).catch(() => {});
  }, [state.title]);

  // The title is as high as its words: the styles size it (field-sizing), and where a browser can't, it is measured
  // here, only when its words or the window's width change. Measuring it means making it short for a moment, which
  // moves everything under it: done on every draw, a page being scrolled shook.
  const shown = draft ?? state.title;
  const [width, setWidth] = useState(innerWidth);
  useEffect(() => {
    const resized = () => setWidth(innerWidth);
    addEventListener("resize", resized);
    return () => removeEventListener("resize", resized);
  }, []);
  useLayoutEffect(() => {
    if (CSS.supports("field-sizing", "content")) return;
    const field = title.current!;
    field.style.height = "0";
    field.style.height = `${field.scrollHeight}px`;
  }, [shown, width]);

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
  /** A drag that starts on the ground draws a band: the blocks it touches are picked whole. */
  const band = useMarquee(
    editor?.picks ?? [],
    (ids) => held.current?.choose(ids),
    () => root.current!.querySelectorAll<HTMLElement>(".blk"),
  );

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
      <main
        className="page"
        data-size={prefs.size === "default" ? undefined : prefs.size}
        data-wide={prefs.wide || undefined}
        onPointerMove={hover}
        onPointerLeave={(e) => !gripOpen && !drop && !(e.relatedTarget instanceof Element && e.relatedTarget.closest(".grip")) && setGrip(undefined)}
        onScroll={() => {
          // What floats is placed from the selection, which moved with the page; with nothing floating, nothing is drawn again.
          if (marking || linked || slash) redraw();
          if (!gripOpen) setGrip(undefined);
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest(".doc")) setDragging(true);
          else if (canEdit && (e.target === e.currentTarget || e.target === root.current!.parentElement)) band.onPointerDown(e);
        }}
        onMouseDown={(e) => {
          // A press beside the column is a press in the text nearest to it, and one under the last block a press at its end.
          if (e.target !== e.currentTarget && e.target !== root.current!.parentElement) return;
          const column = root.current!.getBoundingClientRect();
          if (e.clientY < column.top) return;
          e.preventDefault();
          if (e.clientY > column.bottom) editor?.focus(true);
          else editor?.press(e.clientX, e.clientY, e.detail);
        }}
      >
        <article className="sheet">
          {/* Each folds open as it comes and shut as it goes (the kit's Fold), so the title under them never jumps. */}
          <div className="head">
            <Fold open={!!state.cover}>
              {cover && (
                <div className="cover">
                  {/* Still, unless the person turned its motion on. */}
                  <Bg name={cover} dark={dark} motion={state.coverMotion} />
                  {canEdit && (
                    <div className="pill">
                      <Pop label="Cover" align="end" trigger={<button type="button" className="tb" data-pick="cover">Change cover</button>}>
                        {(close) => <Covers value={state.cover} dark={dark} motion={state.coverMotion} onPick={(to) => (close(), send({ cover: to }))} onMotion={(coverMotion) => send({ coverMotion })} />}
                      </Pop>
                      <IconButton icon={Delete02Icon} label="Remove cover" className="is-danger" onClick={() => send({ cover: "" })} />
                    </div>
                  )}
                </div>
              )}
            </Fold>
            <Fold open={!!state.icon}>
              {icon &&
                (canEdit ? (
                  <Pop
                    label="Icon"
                    align="start"
                    tip="Change icon"
                    trigger={
                      <button type="button" className="page-icon" aria-label={`Icon: ${icon}`} data-pick="icon">
                        <span key={icon}>{icon}</span>
                      </button>
                    }
                  >
                    {(close) => <Icons value={state.icon} onPick={(to) => (close(), send({ icon: to }))} />}
                  </Pop>
                ) : (
                  <div className="page-icon" role="img" aria-label={`Icon: ${icon}`}>
                    <span key={icon}>{icon}</span>
                  </div>
                ))}
            </Fold>
            <Fold open={canEdit && (!state.icon || !state.cover)}>
              <div className="adds">
                {!state.icon && (
                  <Pop
                    label="Icon"
                    align="start"
                    trigger={
                      <button type="button" className="tb" data-pick="icon">
                        <Icon name={SmileIcon} />
                        <span>Add icon</span>
                      </button>
                    }
                  >
                    {(close) => <Icons value="" onPick={(to) => (close(), send({ icon: to }))} />}
                  </Pop>
                )}
                {!state.cover && (
                  <Pop
                    label="Cover"
                    align="start"
                    trigger={
                      <button type="button" className="tb" data-pick="cover">
                        <Icon name={Image01Icon} />
                        <span>Add cover</span>
                      </button>
                    }
                  >
                    {(close) => <Covers value="" dark={dark} motion={state.coverMotion} onPick={(to) => (close(), send({ cover: to }))} onMotion={(coverMotion) => send({ coverMotion })} />}
                  </Pop>
                )}
              </div>
            </Fold>
          </div>
          <textarea
            ref={title}
            className="title"
            aria-label="Title"
            placeholder="Untitled"
            spellCheck={prefs.spell}
            rows={1}
            maxLength={MAX.title}
            readOnly={!canEdit}
            value={shown}
            onChange={(e) => {
              const text = e.target.value.replace(/\s*\n\s*/g, " ");
              setDraft(text);
              send({ title: text });
            }}
            onFocus={(e) => {
              if (renaming.current) e.currentTarget.select();
              renaming.current = false;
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
          <div ref={root} className="doc" role="textbox" aria-multiline aria-label="Page" aria-readonly={!canEdit} spellCheck={prefs.spell} data-refocus />
        </article>
      </main>
      {/* After the page, which fades under it: so its buttons are over the page, and take the presses. */}
      <header className="bar">
        <div className="bar-side">
          <Tip label={name}>
            <button type="button" className="pill app-btn" aria-label={name} aria-haspopup="dialog" onClick={() => setAbout(true)}>
              <img src="/icon.svg" alt="" />
            </button>
          </Tip>
          <Menu
            label="Page"
            width={220}
            refocus={() => next.current ?? back.refocus()}
            onOpenChange={(open) => {
              back.onOpenChange(open);
              if (open) next.current = null;
            }}
            trigger={
              <button type="button" className="pill is-words page-name">
                <span key={state.icon} aria-hidden>
                  {state.icon || <Icon name={File01Icon} />}
                </span>
                <span>{state.title || "Untitled"}</span>
                <Icon name="chevron-down" />
              </button>
            }
          >
            {canEdit && (
              <>
                <Item icon={PencilEdit02Icon} onSelect={() => ((renaming.current = true), go(title.current))}>
                  Rename
                </Item>
                <Item icon={SmileIcon} onSelect={() => go(picker("icon"), () => picker("icon")?.click())}>
                  {state.icon ? "Change icon" : "Add icon"}
                </Item>
                <Item icon={Image01Icon} onSelect={() => go(picker("cover"), () => picker("cover")?.click())}>
                  {state.cover ? "Change cover" : "Add cover"}
                </Item>
                <Line />
              </>
            )}
            <Item
              icon={ClipboardIcon}
              onSelect={() =>
                void copyText((state.title ? `# ${state.title}\n\n` : "") + toText(blocks)).then(
                  () => say("Copied as Markdown.", false),
                  (e: unknown) => say(errorText(e), true),
                )
              }
            >
              Copy as Markdown
            </Item>
            {/* Alto's sheet: there is none to open where the page runs on its own, as in the stub. */}
            {window.parent !== window && (
              <Item icon={Share08Icon} onSelect={() => void alto.share().catch((e: unknown) => say(errorText(e), true))}>
                Share…
              </Item>
            )}
          </Menu>
        </div>
        <div className="bar-side">
          {canEdit ? (
            <>
              {/* The kit's LikeButton with a pin, as Alto's own pin is: it fills with a pop as it is pinned. */}
              <div className="pill">
                <Tip label={state.pinned ? "Unpin" : "Pin"}>
                  <LikeButton icon={PinIcon} liked={state.pinned} label={state.pinned ? "Unpin page" : "Pin page"} onChange={(pinned) => send({ pinned })} />
                </Tip>
                <IconButton icon={Settings01Icon} label="Settings" onClick={() => setSettings(true)} />
              </div>
            <div className="pill">
              <IconButton icon={Undo02Icon} label="Undo" shortcut="mod+z" disabled={!editor?.canUndo} onClick={() => editor?.undo()} />
              <IconButton icon={Redo02Icon} label="Redo" shortcut="mod+shift+z" disabled={!editor?.canRedo} onClick={() => editor?.undo(true)} />
            </div>
            </>
          ) : (
            <>
              <div className="pill">
                <IconButton icon={Settings01Icon} label="Settings" onClick={() => setSettings(true)} />
              </div>
              <p className="pill is-words">
                <span>View only</span>
              </p>
            </>
          )}
        </div>
      </header>

      <Float show={!!slash && found.length > 0 && !!live}>
        {() => (
        <div className="menu floats" role="listbox" aria-label="Blocks" style={under(live!, Math.min(found.length * 29 + 12, 320))} onMouseDown={(e) => e.preventDefault()}>
          {found.map((k, i) => (
            <div key={k.kind} className="mi" role="option" aria-selected={i === at} data-highlighted={i === at || undefined} onPointerMove={() => i !== at && setRow(i)} onClick={() => editor!.pick(k.kind)}>
              <Icon name={k.icon} size={16} />
              <span className="mi-text">{k.label}</span>
            </div>
          ))}
        </div>
        )}
      </Float>

      <Float show={marking}>
        {() => (
        <div ref={sized} className="pill floats marks" role="toolbar" aria-label="Selected text" style={over(box!, 32)}>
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
              <Item key={k.kind} icon={k.icon} checked={k.kind === chosen!.kind} onSelect={() => editor!.turn(k.kind)}>
                {k.label}
              </Item>
            ))}
          </Menu>
          <span className="pill-line" />
          {MARKS.map((m) => (
            <IconButton key={m.mark} icon={m.icon} label={m.label} shortcut={m.shortcut} on={!!(chosen!.marks & BIT[m.mark])} onClick={() => editor!.mark(m.mark)} />
          ))}
          <Pop label="Link" side="bottom" onOpenChange={setBusy} trigger={<IconButton icon={Link02Icon} label="Link" shortcut="mod+k" on={!!chosen!.href} data-link />}>
            {(close) => <LinkForm href={chosen!.href} onSet={(href) => (close(), editor!.link(href))} />}
          </Pop>
          {chosen!.href && <IconButton icon={Unlink02Icon} label="Remove link" onClick={() => editor!.link(undefined)} />}
        </div>
        )}
      </Float>

      <Float show={linked && !marking}>
        {() => (
        <div ref={sized} className="pill floats linked" style={over(live!, 32, true)}>
          <Tip label="Open link">
            <button type="button" className="tb" onMouseDown={(e) => e.preventDefault()} onClick={() => void alto.openExternal(chosen!.href!).catch(() => {})}>
              <Icon name={Link02Icon} />
              <span>{chosen!.href!.replace(/^https?:\/\/(www\.)?|^mailto:/, "")}</span>
            </button>
          </Tip>
          <IconButton icon={Unlink02Icon} label="Remove link" onClick={() => editor!.link(undefined)} />
        </div>
        )}
      </Float>

      {/* It stays while its block is dragged: the drag is the pointer's hold on it. */}
      <Float show={!!grip && !!gripped}>
        {() => (
        <div className="grip" data-away={gripOpen || undefined} style={{ top: grip!.top, left: grip!.left }} onPointerLeave={(e) => !gripOpen && !(e.relatedTarget instanceof Element && e.relatedTarget.closest(".page")) && setGrip(undefined)}>
          <Menu
            label="Block"
            width={200}
            onOpenChange={(open) => {
              setGripOpen(open);
              // The block its menu is about is picked, as the band picks one: it shows which, and the keys are about it.
              if (open) held.current?.choose([grip!.id]);
            }}
            trigger={<IconButton icon={DragDropVerticalIcon} label="Drag to move, press for more" side="left" onPointerDown={(e) => drag(e, grip!.id)} />}>
            {gripped!.kind !== "divider" && (
              <>
                <Sub icon={TextFontIcon} label="Turn into" width={188}>
                  {TURNS.map((k) => (
                    <Item key={k.kind} icon={k.icon} checked={k.kind === gripped!.kind} onSelect={() => editor!.turn(k.kind, [grip!.id])}>
                      {k.label}
                    </Item>
                  ))}
                </Sub>
                <Line />
              </>
            )}
            <Item icon={Copy01Icon} onSelect={() => editor!.duplicate(grip!.id)}>
              Duplicate
            </Item>
            <Item icon={Delete02Icon} danger onSelect={() => (editor!.remove(grip!.id), setGrip(undefined))}>
              Delete
            </Item>
          </Menu>
        </div>
        )}
      </Float>
      <Dialog open={about} onOpenChange={setAbout} title={name}>
        {/* What goes here isn't decided yet: the room for it, so the dialog has its shape. */}
        <div className="about-room" />
      </Dialog>
      <Dialog open={settings} onOpenChange={setSettings} title="Settings" about="How pages look for you, on this device." width={380}>
        <div className="settings">
          <div className="setting">
            <span>Text size</span>
            <ChoiceField label="Text size" value={prefs.size} options={[...SIZES]} onChange={(size) => setPrefs({ size })} />
          </div>
          <label className="setting">
            Full width
            <Switch label="Full width" on={prefs.wide} onChange={(wide) => setPrefs({ wide })} />
          </label>
          <label className="setting">
            Check spelling
            <Switch label="Check spelling" on={prefs.spell} onChange={(spell) => setPrefs({ spell })} />
          </label>
          <div className="setting">
            <span>Theme</span>
            <ThemeToggle />
          </div>
        </div>
      </Dialog>
      {band.rect && <div className="marquee" style={band.rect} aria-hidden />}
      {drop && <div className="drop" style={{ top: drop.top, left: drop.left, width: drop.width }} />}
    </>
  );
}

/** `onSettled`: the page has the file's state, or its word on why it can't come. */
function Page({ worker, onSettled }: { worker: LiveWorker; onSettled: () => void }) {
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

  const settled = !!state || connection.degraded;
  useEffect(() => void (settled && onSettled()), [settled, onSettled]);

  const said = (text: string, problem = true) => setToasts([{ id: Date.now(), text, problem }]);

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
      {/* Until its state comes there is the skeleton (App); Waiting says why it can't come. */}
      {state ? <Sheet state={state} canEdit={canEdit} send={send} say={said} editor={editor} /> : connection.degraded && <Waiting connection={connection} worker={worker} what="page" />}
      <Toasts connection={connection} canEdit={canEdit} toasts={toasts} onClose={(id) => setToasts((all) => all.filter((t) => t.id !== id))} />
    </>
  );
}

/** The page's shape while it is on its way: its title and a few lines, where they will be. */
const Wait = () => (
  <div className="page wait">
    <div className="sheet">
      <Skeleton width="42%" height={32} radius={8} />
      <Skeleton width="100%" />
      <Skeleton width="92%" />
      <Skeleton width="97%" />
      <Skeleton width="58%" />
    </div>
  </div>
);

/** The page behind its skeleton, which fades into it once the file is found and its state is here. */
function App() {
  const [shown, setShown] = useState<Awaited<ReturnType<typeof start>>>();
  const [settled, setSettled] = useState(false);
  useEffect(() => void start().then(setShown), []);
  const settle = useCallback(() => setSettled(true), []);
  return (
    <div className="load">
      <SkeletonReveal loading={!shown?.problem && !settled} skeleton={<Wait />}>
        {shown?.worker ? (
          <Page worker={shown.worker} onSettled={settle} />
        ) : (
          shown?.problem && (
            <div className="alone" role="alert">
              <p>{shown.problem}</p>
            </div>
          )
        )}
      </SkeletonReveal>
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

createRoot(document.getElementById("root")!).render(<App />);
