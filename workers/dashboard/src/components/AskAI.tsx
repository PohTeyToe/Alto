import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./Button";
import { Critter } from "./Critter";
import { Icon } from "./Icon";
import { Menu, MenuItem, MenuLabel } from "./Menu";

/** A line of the conversation: what the person asked, what the assistant said, something it did, or why it stopped. */
export interface AskItem {
  kind: "user" | "assistant" | "did" | "error";
  text: string;
}

/**
 * The design system's AskAI, with a Critter for its face, or the `face` it is given: a critter in the corner that opens
 * an assistant in a floating panel. It draws the conversation it is given; asking and answering are the page's (onSubmit).
 * `docked`, it is that panel alone, filling a pane that opens and closes it (the shell's sidebar, Sidebar.tsx), with
 * the Chat page's greeting and pills (styles.css .chat-*) over the composer it is given.
 */
export function AskAI({ title, face = (size) => <Critter shape="orb" size={size} />, greeting, suggestions = [], items, busy, onSubmit, onStop, onNew, chats, onChat, placeholder, docked }: {
  /** What the assistant is called, for people who can't see the critter: the button's name and the panel's. */
  title: string;
  /** Its face at a size: in the corner, in the panel's head and over its greeting. The orb critter unless given. */
  face?: (size: number) => ReactNode;
  greeting: ReactNode;
  /** Questions offered under the greeting; picking one sends it. */
  suggestions?: string[];
  items: AskItem[];
  /** An answer is on its way: the send button becomes Stop. */
  busy: boolean;
  onSubmit: (text: string) => void;
  onStop: () => void;
  /** Starts a new thread: the conversation is empty again, and an answer on its way is stopped. */
  onNew: () => void;
  /** The conversations kept, the newest first, read when History is pressed; picking one (onChat) shows it here. */
  chats: () => Promise<{ id: string; title: string }[]>;
  onChat: (id: string) => void;
  placeholder: string;
  /** In a pane, not floating: whether the pane is open, what closes it, and its close button's icon. */
  docked?: { open: boolean; onClose: () => void; closeIcon: "sidebar-right" | "cancel-01"; /** Moves it from a modal to the side panel, where it can. */ onDock?: () => void; /** At its foot, in place of the panel's own field. */ composer: ReactNode };
}) {
  const [floating, setOpen] = useState(false);
  const open = docked ? docked.open : floating;
  const [text, setText] = useState("");
  /** History's menu, once its conversations are read. */
  const [history, setHistory] = useState<{ id: string; title: string }[]>();
  const historyButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  const focusField = () => (field.current ?? root.current?.querySelector("textarea"))?.focus();

  const shut = () => {
    if (docked) return docked.onClose();
    if (root.current?.contains(document.activeElement)) root.current.querySelector<HTMLElement>(".ask-ai-trigger")?.focus();
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    focusField();
    // A pane isn't a popup: Escape leaves it open.
    if (docked) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && root.current?.contains(document.activeElement) && shut();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);
  // The newest line stays in view.
  useEffect(() => {
    if (open && body.current) body.current.scrollTop = body.current.scrollHeight;
  });

  const send = (value: string) => {
    if (busy || !value.trim()) return;
    onSubmit(value.trim());
    setText("");
  };

  const panel = (
    <>
        <div className="ask-ai-head">
          <span className="ask-ai-face">{face(24)}</span>
          <IconButton
            ref={historyButton}
            icon="history"
            label="History"
            tip="History"
            size="sm"
            aria-haspopup="menu"
            aria-expanded={!!history}
            onClick={() => (history ? setHistory(undefined) : void chats().then(setHistory, () => setHistory([])))}
          />
          {history && (
            <Menu label="History" anchor={historyButton.current} align="end" width={280} className="ask-ai-history" onClose={() => setHistory(undefined)}>
              <MenuLabel>Chats</MenuLabel>
              {history.length === 0 && <MenuItem disabled>No chats yet</MenuItem>}
              {history.map((c) => (
                <MenuItem
                  key={c.id}
                  onClick={() => {
                    onChat(c.id);
                    focusField();
                  }}
                >
                  {c.title}
                </MenuItem>
              ))}
            </Menu>
          )}
          <IconButton
            icon="add-01"
            label="New thread"
            tip="New thread"
            size="sm"
            onClick={() => {
              onNew();
              focusField();
            }}
          />
          {docked?.onDock && <IconButton icon="sidebar-right" label="Open in side panel" tip="Open in side panel" size="sm" onClick={docked.onDock} />}
          <IconButton icon={docked?.closeIcon ?? "cancel-01"} label={docked ? "Close chat" : "Close"} tip={docked ? "Close chat" : "Close"} size="sm" onClick={shut} />
        </div>
        <div ref={body} className="ask-ai-body" aria-live="polite">
          {items.length > 0 ? (
            items.map((item, i) => (
              <p key={i} className={`ask-ai-${item.kind}`}>
                {item.kind === "did" && <Icon name="tick-02" size={14} />}
                {item.text}
              </p>
            ))
          ) : docked ? (
            <>
              <div className="chat-hello">
                {face(56)}
                <h2>{greeting}</h2>
              </div>
              <div className="chat-suggestions">
                {suggestions.map((s, i) => (
                  <button key={s} type="button" className="chat-suggest" style={{ animationDelay: `${120 + i * 70}ms` }} onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="ask-ai-empty">
              {face(56)}
              <p className="ask-ai-greeting">{greeting}</p>
              <div className="ask-ai-suggestions">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {busy && <p className="ask-ai-working">Working…</p>}
        </div>
        {docked ? docked.composer : (
        <form
          className="ask-ai-foot"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <textarea
            ref={field}
            rows={1}
            aria-label={placeholder}
            placeholder={placeholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send(text);
            }}
          />
          {busy ? (
            <IconButton icon="stop" label="Stop" size="sm" className="ask-ai-send" onClick={onStop} />
          ) : (
            <IconButton icon="arrow-up-02" label="Send" size="sm" className="ask-ai-send" type="submit" disabled={!text.trim()} />
          )}
        </form>
        )}
    </>
  );
  if (docked) {
    return (
      <div ref={root} className="ask-ai-dock" data-empty={items.length === 0 && !busy ? "" : undefined}>
        {panel}
      </div>
    );
  }

  return (
    <div ref={root} className="ask-ai" data-open={open ? "" : undefined}>
      <div className="ask-ai-panel" id={id} role="dialog" aria-label={title} inert={!open}>
        {panel}
      </div>
      <button type="button" className="ask-ai-trigger" aria-label={title} aria-expanded={open} aria-controls={id} onClick={() => (open ? shut() : setOpen(true))}>
        {face(48)}
      </button>
    </div>
  );
}
