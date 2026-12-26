// Ask Alto, the assistant's chat (assistant.ts), after aiellie.apps' Decks (its chat.tsx): a bubble in the window's lower right
// corner, and once it is pressed a card there with what was said and a field to write in. What is said is the
// assistant's, so the card goes on where it was left, and the bubble says when it works or has answered meanwhile.
import { alto } from "@alto-os/sdk";
import { Add01Icon, ArrowUp02Icon, Image01Icon, Mic01Icon, MinusSignIcon, PencilEdit02Icon, StopIcon, Tick02Icon, Upload01Icon } from "@hugeicons/core-free-icons";
import { ACCEPT, attach } from "alto-ui/attach";
import { canDictate, dictate } from "alto-ui/dictate";
import { errorText } from "alto-ui/error-text";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { ComposerFiles, Icon, IconButton, keep, Notice, ShimmerText, Tip, Trace, TraceStep, type ComposerFile } from "alto-ui/kit";
import { AltoLogo } from "alto-ui/kit/logos";
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { isBusy, useAssistant, type Assistant, type Given, type Part, type Turn } from "./assistant";
import { naming } from "./editor";
import { Float } from "./float";
import { readPage } from "./reach";
import { linkIcon, menuKey, TagMenu, useTags, type Tag, type TagSources } from "./tagging";
import "./chat.css";

/** The highest the field gets before it scrolls. */
const FIELD = 132;

/** What to ask first, for a page with nothing on it, one with writing, and one that is only read. */
const STARTS = {
  blank: ["Draft a project plan", "Write meeting notes to fill in", "Make a packing list for a week away", "Outline a blog post"],
  written: ["Summarize this page", "Fix the spelling and grammar", "Make it shorter", "Suggest a title and an icon"],
  read: ["Summarize this page", "What are the main points?", "Explain this simply"],
};

/** `blank`: the page has nothing on it yet. `canEdit`: the person can change it, so the assistant can. */
export const Chat = memo(function Chat({ assistant, canEdit, blank, sources }: { assistant: Assistant; canEdit: boolean; blank: boolean; sources: TagSources }) {
  const open = useAssistant(assistant, (a) => a.open);
  const said = useAssistant(assistant, (a) => a.turns.length > 0);
  const busy = useAssistant(assistant, (a) => a.turns.some(isBusy));
  const news = useAssistant(assistant, (a) => a.news);
  // The keyboard goes where the chat's new shape is, after a key; a press of the mouse leaves it be.
  const focus = useRef(false);
  const bubble = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open && focus.current) bubble.current?.focus();
    focus.current = false;
  }, [open]);
  if (!open)
    return (
      <Tip label={busy ? "Alto is working" : "Ask Alto"} side="left">
        <button ref={bubble} type="button" className="chat-bubble" aria-label={busy ? "Ask Alto: working" : news ? "Ask Alto: answered" : "Ask Alto"} onClick={() => assistant.set({ open: true, news: false })}>
          <Icon name={AltoLogo} size={20} />
          {(busy || news) && <span className="chat-news">{busy && <span className="spin chat-spin" />}</span>}
        </button>
      </Tip>
    );
  const away = (keys: boolean) => {
    focus.current = keys;
    assistant.set({ open: false });
  };
  return (
    <section
      className="chat"
      role="dialog"
      aria-label="Ask Alto"
      onKeyDown={(e) => {
        if (!escapes(e) || e.defaultPrevented) return;
        e.preventDefault();
        away(true);
      }}
    >
      <header className="chat-head">
        <Icon name={AltoLogo} size={18} />
        <span className="chat-title">Ask Alto</span>
        {busy && <span className="spin chat-spin" role="status" aria-label="Working" />}
        {said && <IconButton icon={PencilEdit02Icon} label="New chat" side="top" onClick={() => assistant.clear()} />}
        <IconButton icon={MinusSignIcon} label="Minimize" side="top" onClick={(e) => away(!e.detail)} />
      </header>
      <Messages assistant={assistant} canEdit={canEdit} blank={blank} />
      <Composer assistant={assistant} canEdit={canEdit} sources={sources} />
    </section>
  );
});

/** The messages, at the newest words for as long as the person doesn't scroll away from them. With none yet, what to ask first. */
function Messages({ assistant, canEdit, blank }: { assistant: Assistant; canEdit: boolean; blank: boolean }) {
  const turns = useAssistant(assistant, (a) => a.turns);
  const box = useRef<HTMLDivElement>(null);
  const awayRef = useRef(false);
  useEffect(() => void markdown(), []);
  useLayoutEffect(() => {
    if (!awayRef.current) box.current!.scrollTop = box.current!.scrollHeight;
  }, [turns]);
  const starts = STARTS[!canEdit ? "read" : blank ? "blank" : "written"];
  return (
    <div
      ref={box}
      className="chat-scroll"
      onScroll={(e) => {
        const node = e.currentTarget;
        awayRef.current = node.scrollHeight - node.clientHeight - node.scrollTop > 24;
      }}
    >
      {turns.length ? (
        <div className="chat-messages" role="log" aria-label="Messages" aria-busy={turns.some(isBusy)}>
          {turns.map((t) => (
            <Said key={t.id} assistant={assistant} turn={t} last={t === turns.at(-1)} />
          ))}
        </div>
      ) : (
        <div className="chat-welcome">
          <p>{canEdit ? "Ask about this page, or say what to write or change." : "Ask about this page."}</p>
          <div className="chat-starts" role="group" aria-label="Things to ask">
            {starts.map((words) => (
              <button key={words} type="button" className="chat-start" onMouseDown={keep} onClick={() => assistant.set({ words })}>
                {words}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A message and its answer. `last`: nothing was said after it, so what it offers to do next can be done. */
const Said = memo(function Said({ assistant, turn, last }: { assistant: Assistant; turn: Turn; last: boolean }) {
  const { id, words, files, parts, state, error } = turn;
  const busy = isBusy(turn);
  // What it did to the page, one after another, is one list.
  const pieces: (Part | Part[])[] = [];
  for (const part of parts) {
    const before = pieces.at(-1);
    if ("did" in part && Array.isArray(before)) before.push(part);
    else pieces.push("did" in part ? [part] : part);
  }
  return (
    <div className="chat-turn">
      {files && <ComposerFiles files={files.map(chipOf)} />}
      {words && <p className="chat-said">{words}</p>}
      <div className="chat-answer">
        {pieces.map((piece, i) =>
          Array.isArray(piece) ? (
            <Trace key={i}>
              {piece.map((p, n) => "did" in p && <TraceStep key={n} icon={p.failed ? undefined : Tick02Icon} title={p.did} status={p.failed ? "failed" : undefined} />)}
            </Trace>
          ) : (
            "text" in piece && <Words key={i} text={piece.text} />
          ),
        )}
        {busy && <Now parts={parts} />}
        {state === "stopped" && <p className="chat-quiet">Stopped</p>}
        {state === "cut" && (
          <div className="chat-more">
            <p className="chat-quiet">It ran out of room before it was done.</p>
            {last && (
              <button type="button" className="outline-btn" onClick={() => assistant.send("Go on")}>
                Go on
              </button>
            )}
          </div>
        )}
        {error && (
          <Notice
            tone="problem"
            title={error.message}
            action={
              ["not-configured", "denied", "over-limit"].includes(error.code)
                ? { label: "Open Settings", run: () => void alto.openSettings().catch(() => {}) }
                : last && error.code !== "no-shell"
                  ? { label: "Try again", run: () => assistant.again(id) }
                  : undefined
            }
          />
        )}
      </div>
    </div>
  );
});

/** What draws Markdown is a good part of the page's code, so it comes once the chat is open. Until then, and without it, words are drawn as they were written. */
const markdown = () => import("alto-ui/markdown").then((m) => ({ default: m.Markdown }), () => ({ default: Plain }));
const Markdown = lazy(markdown);
const Plain = ({ text }: { text: string }) => (
  <div className="prose">
    {text.trim().split(/\n{2,}/).map((words, i) => (
      <p key={i}>{words}</p>
    ))}
  </div>
);
const Words = memo(function Words({ text }: { text: string }) {
  return (
    <Suspense fallback={<Plain text={text} />}>
      <Markdown text={text} />
    </Suspense>
  );
});

/** Says that the assistant is at it while nothing else does: before its first words, and when they stop coming. */
function Now({ parts }: { parts: Part[] }) {
  // The answer, once nothing has come to it for a second.
  const [quiet, setQuiet] = useState<Part[]>();
  useEffect(() => {
    const timer = setTimeout(() => setQuiet(parts), 1000);
    return () => clearTimeout(timer);
  }, [parts]);
  const last = parts.at(-1);
  if (last && "text" in last && quiet !== parts) return null;
  return <ShimmerText className="chat-quiet">{last ? "Working" : "Thinking"}</ShimmerText>;
}

/** What goes with a message, as the kit shows a file. */
const chipOf = (f: Given, i: number): ComposerFile => ({
  id: String(i),
  name: f.name,
  icon: f.type === "image" ? Image01Icon : f.type === "link" ? linkIcon(f) : undefined,
  image: f.type === "image" ? f.data : f.type === "link" ? f.app.icon : undefined,
});

/** What "@" and the plus offer before the rest: something from this device. */
const UPLOAD: Tag[] = [{ kind: "upload", label: "Upload a file", icon: Upload01Icon, about: "A picture or text", group: "" }];

/** What is attached, over the field, as tall as its words up to a few lines, between the plus and what dictates and sends, or stops what is being answered. */
function Composer({ assistant, canEdit, sources }: { assistant: Assistant; canEdit: boolean; sources: TagSources }) {
  const words = useAssistant(assistant, (a) => a.words);
  const files = useAssistant(assistant, (a) => a.files);
  const busy = useAssistant(assistant, (a) => a.turns.some(isBusy));
  const field = useRef<HTMLTextAreaElement>(null);
  /** What is still being read, by its name: nothing is sent until it is there. */
  const [reading, setReading] = useState<string[]>([]);
  const [problem, setProblem] = useState<string>();
  // With a finger, a field that has the focus brings up the keyboard, over what there is to read.
  useLayoutEffect(() => {
    if (matchMedia("(pointer: fine)").matches) field.current!.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "0";
    el.style.height = `${Math.min(FIELD, el.scrollHeight)}px`;
  }, [words]);
  const give = async (name: string, read: () => Given | Promise<Given>) => {
    setProblem(undefined);
    setReading((was) => [...was, name]);
    try {
      assistant.give(await read());
    } catch (e) {
      setProblem(errorText(e));
    }
    setReading((was) => was.filter((_, i) => i !== was.indexOf(name)));
  };
  const add = (list: File[]) => list.forEach((one) => void give(one.name, () => attach(one)));

  // The page's "@" menu (tagging.tsx), over the field: an "@" typed after a space or at the start opens it, and so does
  // the plus, which puts one there (`put`) and takes it out again where nothing comes of it.
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState(0);
  const [sign, setSign] = useState<{ from: number; put?: true }>();
  const [row, setRow] = useState(0);
  const after = sign && words[sign.from] === "@" && caret > sign.from ? words.slice(sign.from + 1, caret) : undefined;
  const query = after !== undefined && naming("@", after) ? after : undefined;
  const tags = useTags(query?.trim().toLowerCase(), sources, UPLOAD);
  const at = Math.min(row, tags.found.length - 1);
  useEffect(() => setRow(0), [query, tags.tab]);
  /** Puts the caret there as the field gets its new words, which would leave it at their end: before anything more is typed. */
  const moved = useRef<number>(undefined);
  const move = (to: number) => (setCaret(to), (moved.current = to));
  useLayoutEffect(() => {
    const to = moved.current;
    if (to === undefined || field.current!.value !== words) return;
    moved.current = undefined;
    if (document.activeElement === field.current) field.current!.setSelectionRange(to, to);
  });
  /** `text` in the place of the "@" and what was typed after it. */
  const put = (text: string) => {
    if (!sign) return;
    const to = sign.from + text.length;
    assistant.set({ words: words.slice(0, sign.from) + text + words.slice(caret) });
    setSign(undefined);
    move(to);
  };
  const close = () => (sign?.put && after === "" ? put("") : setSign(undefined));
  const closing = useRef(close);
  closing.current = close;
  useEffect(() => {
    if (sign && (query === undefined || (!tags.any && !tags.waiting))) close();
  });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!sign) return;
    const away = (e: PointerEvent) => !(e.target as Element).closest(".chat-write :is(textarea, .slash, [data-plus])") && closing.current();
    addEventListener("pointerdown", away, true);
    addEventListener("resize", redraw);
    return () => (removeEventListener("pointerdown", away, true), removeEventListener("resize", redraw));
  }, [!sign]);
  const plus = () => {
    if (sign) return close();
    const from = Math.min(caret, words.length);
    assistant.set({ words: `${words.slice(0, from)}@${words.slice(from)}` });
    setSign({ from, put: true });
    move(from + 1);
    // With a finger the keyboard stays away: the menu is there to be pressed.
    if (matchMedia("(pointer: fine)").matches) field.current!.focus();
  };
  /** A row, picked: a person or a day is words, and anything else goes with the message, by its name in the words too where an "@" was typed for it. */
  const pick = (k: Tag) => {
    if (k.kind === "names") return tags.names();
    const { page, link, text = "" } = k;
    put(k.kind !== "tag" || (sign?.put && (page || link)) ? "" : `${text} `);
    if (k.kind === "upload") picker.current!.click();
    else if (k.kind === "share") sources.onShare();
    else if (page) void give(text, async () => ({ type: "text", name: text, page: page.file.actor!, data: await readPage(page.file.actor!) }));
    else if (link) void give(text, () => ({ ...link, type: "link" }));
  };

  // Dictation: what is said goes after what the field had, until it is stopped, sent or put away.
  const [hearing, setHearing] = useState<{ stop(): void }>();
  const heard = useRef<{ stop(): void }>(undefined);
  const hush = () => {
    heard.current?.stop();
    heard.current = undefined;
    setHearing(undefined);
  };
  const speak = () => {
    setProblem(undefined);
    const before = words.trim();
    const mine = dictate({
      heard: (said) => heard.current === mine && assistant.set({ words: [before, said].filter(Boolean).join(" ") }),
      ended: (why) => {
        if (heard.current !== mine) return;
        hush();
        if (why) setProblem(why);
      },
      mayRestart: () => !assistant.busy,
    });
    heard.current = mine;
    setHearing(mine);
  };
  useEffect(() => hush, []);

  const ready = !!(words.trim() || files.length) && !reading.length;
  const send = () => {
    if (!ready || busy) return;
    hush();
    assistant.send();
  };
  return (
    <div
      ref={box}
      className="chat-write"
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        add([...e.dataTransfer.files]);
      }}
    >
      <Float show={query !== undefined && tags.any}>
        {() => {
          const { left, top, width } = box.current!.getBoundingClientRect();
          return <TagMenu tags={tags} at={at} onAt={setRow} onPick={pick} style={{ left: left + 6, bottom: innerHeight - top + 6, width: width - 12, maxHeight: Math.min(400, top - 14) }} />;
        }}
      </Float>
      {problem && (
        <p className="chat-problem" role="alert">
          {problem}
        </p>
      )}
      {files.length + reading.length > 0 && (
        <ComposerFiles
          files={[...files.map(chipOf), ...reading.map((name, i) => ({ id: `reading ${i}`, name, waiting: true }))]}
          onRemove={(id) => assistant.set({ files: files.filter((_, i) => String(i) !== id) })}
        />
      )}
      <div className="chat-field">
        <input ref={picker} type="file" hidden multiple accept={ACCEPT} onChange={(e) => (add([...e.target.files!]), (e.target.value = ""))} />
        <IconButton icon={Add01Icon} label="Attach" side="top" data-plus aria-expanded={query !== undefined} onClick={plus} />
        <textarea
          ref={field}
          rows={1}
          aria-label="Message to Alto"
          placeholder={hearing ? "Listening" : canEdit ? "Ask, or say what to write" : "Ask about this page"}
          enterKeyHint="send"
          value={words}
          onChange={(e) => {
            const { value, selectionStart: to } = e.target;
            assistant.set({ words: value });
            setCaret(to);
            if (!sign && value.length === words.length + 1 && value[to - 1] === "@" && (to < 2 || /\s/.test(value[to - 2]!))) setSign({ from: to - 1 });
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onPaste={(e) => {
            if (!e.clipboardData.files.length) return;
            e.preventDefault();
            add([...e.clipboardData.files]);
          }}
          onKeyDown={(e) => {
            if (query !== undefined && tags.any && menuKey(e, { rows: tags.found, at, onAt: setRow, onPick: pick, onTab: tags.next, onClose: close })) return e.preventDefault();
            if (e.key !== "Enter" || e.shiftKey || composing(e) || commitFirst(e)) return;
            e.preventDefault();
            send();
          }}
        />
        {canDictate && <IconButton swap icon={hearing ? StopIcon : Mic01Icon} label={hearing ? "Stop dictation" : "Dictate"} side="top" className={hearing && "is-hearing"} onClick={hearing ? hush : speak} />}
        <Tip label={busy ? "Stop" : "Send"} side="top">
          <button type="button" className={busy ? "send is-stop" : "send"} aria-label={busy ? "Stop" : "Send"} aria-disabled={(!busy && !ready) || undefined} onMouseDown={keep} onClick={() => (busy ? assistant.stop() : send())}>
            <Icon name={busy ? StopIcon : ArrowUp02Icon} />
          </button>
        </Tip>
      </div>
    </div>
  );
}
