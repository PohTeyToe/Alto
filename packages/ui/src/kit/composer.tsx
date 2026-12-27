// Where a message to an assistant is written, with all that goes with it: files, tools, dictation, and a tray for what it
// is asked with. After Agentbase's. For one line at the foot of a page there is AskBar.
import { Add01Icon, ArrowUp02Icon, AudioWave01Icon, File01Icon, Mic01Icon, StopIcon } from "@hugeicons/core-free-icons";
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type DragEvent, type FormEvent, type ReactNode, type Ref } from "react";
import { commitFirst, composing } from "../keys";
import { cx } from "./cx";
import { Icon, type AnyIcon } from "./icons";
import { IconButton } from "./index";
import { keep } from "./keep";
import "./composer.css";

/** `image`: the address of a picture, to show it small. `waiting`: it is on its way, and nothing is sent until it is there. `problem`: why it couldn't be added. */
export type ComposerFile = { id: string; name: string; icon?: AnyIcon; image?: string; waiting?: boolean; problem?: string };
export type ComposerTool = { id: string; label: string; icon: AnyIcon; color?: string };

/**
 * The app keeps the `text`, so that dictation can write in it too. Enter sends, Shift Enter starts a line. `hints`: what an
 * empty one says, one after another. `onFiles`: files can be added, dropped and pasted. `tools`: the ones picked for this
 * message. `onDictate`: a microphone, and `listening` while it hears: how loud, 0 to 1, and for how long. `onVoice`: a
 * spoken conversation, in the place of Send while there is nothing to send. `onStop`: there while an answer comes, and
 * stops it. `tray`: what it is asked with, each a `TrayButton`, and `trayEnd` at its far end, such as a `UsageRing`; `docked`: over the field, for one at the foot of a talk.
 */
export function Composer({ label = "Message", text, hints = NO_HINTS, files = [], tools = [], listening, tray, trayEnd, docked, className, onText, onSend, onStop, onFiles, onRemoveFile, onRemoveTool, onDictate, onVoice }: {
  label?: string;
  text: string;
  hints?: string[];
  files?: ComposerFile[];
  tools?: ComposerTool[];
  listening?: { level: number; seconds: number };
  tray?: ReactNode;
  trayEnd?: ReactNode;
  docked?: boolean;
  className?: string;
  onText: (text: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onFiles?: (files: File[]) => void;
  onRemoveFile?: (id: string) => void;
  onRemoveTool?: (id: string) => void;
  onDictate?: () => void;
  onVoice?: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** How many of its parts a file is over: it leaves one as it comes to the next. */
  const over = useRef(0);
  const [dropping, setDropping] = useState(false);
  const empty = !text.trim() && !files.some((f) => !f.problem);
  const ready = !empty && !files.some((f) => f.waiting);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
  }, [text]);
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (ready && !onStop) onSend();
  };
  const holds = (e: DragEvent) => !!onFiles && e.dataTransfer.types.includes("Files");
  const strip = tray && (
    <div className="composer-tray">
      {tray}
      {trayEnd && <span className="tray-end">{trayEnd}</span>}
    </div>
  );
  return (
    <form className={cx("composer-box", docked && "is-docked", className)} onSubmit={send}>
      {docked && strip}
      <div
        className="composer-card"
        data-dropping={dropping || undefined}
        onMouseDown={(e) => !(e.target as Element).closest("button, textarea, input, [role=menu], [role=dialog]") && (e.preventDefault(), field.current!.focus())}
        onDragEnter={(e) => holds(e) && (over.current++, setDropping(true))}
        onDragLeave={(e) => holds(e) && --over.current <= 0 && ((over.current = 0), setDropping(false))}
        onDragOver={(e) => holds(e) && e.preventDefault()}
        onDrop={(e) => {
          if (!holds(e)) return;
          e.preventDefault();
          over.current = 0;
          setDropping(false);
          onFiles!([...e.dataTransfer.files]);
        }}
      >
        {files.length > 0 && <ComposerFiles files={files} onRemove={onRemoveFile} />}
        <div className="composer-words" data-listening={!!listening || undefined}>
          <textarea
            ref={field}
            rows={1}
            aria-label={label}
            enterKeyHint="send"
            value={text}
            onChange={(e) => onText(e.target.value)}
            onPaste={(e) => {
              if (!onFiles || !e.clipboardData.files.length) return;
              e.preventDefault();
              onFiles([...e.clipboardData.files]);
            }}
            onKeyDown={(e) => {
              if (composing(e) || e.key !== "Enter" || e.shiftKey) return;
              if (!commitFirst(e)) (e.preventDefault(), send());
            }}
          />
          {!text && <Hint hints={listening ? LISTENING : hints.length ? hints : [label]} />}
          {listening && <Heard text={text} />}
        </div>
        <div className="composer-foot">
          {onFiles && (
            <>
              <IconButton icon={Add01Icon} label="Add files" onClick={() => picker.current!.click()} />
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  onFiles([...e.target.files!]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <ComposerTools tools={tools} onRemove={onRemoveTool} />
          {listening && <Waves {...listening} />}
          {onDictate && <IconButton swap icon={listening ? StopIcon : Mic01Icon} label={listening ? "Stop dictation" : "Dictate"} className={listening && "is-hearing"} onClick={onDictate} />}
          {onStop ? (
            <IconButton icon={StopIcon} label="Stop" size={12} className="send is-stop" onClick={onStop} />
          ) : empty && onVoice && !listening ? (
            <IconButton icon={AudioWave01Icon} label="Start voice" className="send" onClick={onVoice} />
          ) : (
            <IconButton type="submit" icon={ArrowUp02Icon} label="Send" className="send" disabled={!ready} />
          )}
        </div>
      </div>
      {!docked && strip}
    </form>
  );
}
/** What a message is asked with, each in its color. */
export const ComposerTools = ({ tools, onRemove }: { tools: ComposerTool[]; onRemove?: (id: string) => void }) => (
  <div className="composer-tools">
    {tools.map((tool) => (
      <span key={tool.id} style={tool.color ? ({ "--color": tool.color } as CSSProperties) : undefined}>
        <Icon name={tool.icon} size={14} />
        {tool.label}
        {onRemove && <Remove name={tool.label} onClick={() => onRemove(tool.id)} />}
      </span>
    ))}
  </div>
);
/** What goes with a message, each small, by its name. `onRemove`: while it isn't sent. */
export const ComposerFiles = ({ files, onRemove }: { files: ComposerFile[]; onRemove?: (id: string) => void }) => (
  <ul className="composer-files" aria-label="Files">
    {files.map((file) => (
      <li key={file.id} data-problem={!!file.problem || undefined} title={file.problem}>
        <span className="composer-thumb">{file.waiting ? <span className="spin" /> : file.image ? <img src={file.image} alt="" /> : <Icon name={file.icon ?? File01Icon} size={14} />}</span>
        <span className="composer-name">{file.name}</span>
        {(file.waiting || file.problem) && <span className="sr-only">{file.problem ?? "Being added"}</span>}
        {onRemove && <Remove name={file.name} onClick={() => onRemove(file.id)} />}
      </li>
    ))}
  </ul>
);
const NO_HINTS: string[] = [];
const LISTENING = ["Listening"];

const Remove = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button type="button" className="composer-remove" aria-label={`Remove ${name}`} onMouseDown={keep} onClick={onClick}>
    <Icon name="close" size={9} />
  </button>
);

function Hint({ hints }: { hints: string[] }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (hints.length < 2) return;
    const next = setInterval(() => setAt((n) => n + 1), 4000);
    return () => clearInterval(next);
  }, [hints.length]);
  const hint = hints[at % hints.length]!;
  return (
    <span key={hint} className="composer-hint" aria-hidden>
      {hint}
    </span>
  );
}

/** The words as they are heard, over the field's own: the newest is blue, and turns to ink as the next one comes. */
function Heard({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  const newest = parts.length - 1 - [...parts].reverse().findIndex((part) => part.trim());
  return (
    <div className="composer-heard" aria-hidden>
      {parts.map((part, i) => (i % 2 ? part : <span key={i} data-newest={i === newest || undefined}>{part}</span>))}
    </div>
  );
}

const QUIET = Array.from({ length: 16 }, () => 0);
/** How loud it was over the last second, the newest at the end. */
function Waves({ level, seconds }: { level: number; seconds: number }) {
  const now = useRef(level);
  now.current = level;
  const [bars, setBars] = useState(QUIET);
  useEffect(() => {
    const next = setInterval(() => setBars((was) => [...was.slice(1), Math.min(1, Math.max(0, now.current))]), 60);
    return () => clearInterval(next);
  }, []);
  return (
    <span className="composer-waves" aria-hidden>
      {bars.map((bar, i) => (
        <i key={i} style={{ scale: `1 ${0.12 + bar * 0.88}` }} />
      ))}
      <span>
        {Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, "0")}
      </span>
    </span>
  );
}

/** A choice in a composer's tray, most often a `Menu`'s trigger. Where there is no room, only one that is `on` keeps its words. `end`: after them, such as an `EffortBars`. */
export function TrayButton({ icon, label, on, end, className, ref, ...props }: { icon: AnyIcon; label: string; on?: boolean; end?: ReactNode; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button ref={ref} type="button" className={cx("tray-btn", on && "is-on", className)} aria-label={label} onMouseDown={keep} {...props}>
      <Icon name={icon} size={16} />
      <span>{label}</span>
      {end}
    </button>
  );
}

/** How hard a model thinks, as rising bars filled up to its `level`, from 1. */
export const EffortBars = ({ level, of = 3 }: { level: number; of?: number }) => (
  <span className="effort-bars" aria-hidden>
    {Array.from({ length: of }, (_, i) => (
      <i key={i} data-on={i < level || undefined} style={{ height: `${((i + 1) / of) * 100}%` }} />
    ))}
  </span>
);
