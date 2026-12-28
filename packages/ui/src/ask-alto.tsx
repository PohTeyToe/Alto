// Ask Alto, an assistant's chat (assistant.ts), after aiellie.apps' Decks (its chat.tsx): a bubble in the window's lower
// right corner, and once it is pressed a card there with what was said and a field to write in. What is said is the
// assistant's, so the card goes on where it was left, and the bubble says when it works or has answered meanwhile. What
// it is about, what to ask it first and what an "@" offers are the app's (Pages, Registry, Baseline).
import { alto } from "@alto-os/sdk";
import { Add01Icon, ArrowUp02Icon, Image01Icon, Mic01Icon, MinusSignIcon, PencilEdit02Icon, StopIcon, Tick02Icon, Upload01Icon } from "@hugeicons/core-free-icons";
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { isBusy, useAssistant, type Assistant, type Given, type Part, type Turn } from "./assistant";
import { ACCEPT, attach } from "./attach";
import { canDictate, dictate } from "./dictate";
import { errorText } from "./error-text";
import { commitFirst, composing, escapes } from "./keys";
import { ComposerFiles, Icon, IconButton, keep, Notice, ShimmerText, Tip, Trace, TraceStep, type ComposerFile } from "./kit";
import { AltoLogo } from "./kit/logos";
import { Float, linkIcon, menuKey, useAt, type SignRow } from "./kit/sign-menu";
import "./ask-alto.css";

/** The highest the field gets before it scrolls. */
const FIELD = 132;

/** What an "@" in the field offers. */
export type Offers = {
  rows: SignRow[];
  /** The tab it is on: another starts at the first row. */
  tab: string;
  /** Goes to a tab further on, or back. */
  next: (by: number) => void;
  /** There is something to show: a tab may be empty while another isn't. */
  any: boolean;
  /** Its rows are on their way: the menu waits for them. */
  waiting?: boolean;
  menu: (at: { at: number; onAt: (row: number) => void; onPick: (row: SignRow) => void; style: CSSProperties }) => ReactNode;
  /** What a row picked puts in the place of the "@", what goes with the message for it, and what else it does. With nothing the menu stays. */
  pick: (row: SignRow, byButton: boolean) => { words?: string; give?: { name: string; read: () => Given | Promise<Given> }; then?: () => void } | undefined;
};
/**
 * `about`: a line on what it is for, over a few things to ask first (`starts`). `placeholder`: the field's. `useOffers`: a
 * hook, what the "@" menu has for what was `typed` after it (undefined: it is closed), `first` before the rest. Without it an
 * "@" is only a sign, and the plus picks files.
 */
type Words = { about: string; starts: string[]; placeholder: string };
type UseOffers = (typed: string | undefined, first: SignRow[]) => Offers;
const NOTHING: Offers = { rows: [], tab: "", next: () => {}, any: false, menu: () => null, pick: () => undefined };
const useNothing: UseOffers = () => NOTHING;

export const AskAlto = memo(function AskAlto({ assistant, about, starts, placeholder, useOffers = useNothing }: { assistant: Assistant; useOffers?: UseOffers } & Words) {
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
          <Icon name={AltoLogo} size={36} />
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
      <Messages assistant={assistant} about={about} starts={starts} />
      <Composer assistant={assistant} placeholder={placeholder} useOffers={useOffers} />
    </section>
  );
});

/** The messages, at the newest words for as long as the person doesn't scroll away from them. With none yet, what to ask first. */
function Messages({ assistant, about, starts }: { assistant: Assistant } & Omit<Words, "placeholder">) {
  const turns = useAssistant(assistant, (a) => a.turns);
  const box = useRef<HTMLDivElement>(null);
  const awayRef = useRef(false);
  const topRef = useRef(0);
  useEffect(() => void markdown(), []);
  useLayoutEffect(() => {
    if (!awayRef.current) box.current!.scrollTop = box.current!.scrollHeight;
  }, [turns]);
  // A long answer is drawn a moment after its words came (markdown.tsx).
  const talking = turns.length > 0;
  useEffect(() => {
    const node = box.current!;
    const sizes = new ResizeObserver(() => {
      if (!awayRef.current) node.scrollTop = node.scrollHeight;
    });
    sizes.observe(node.firstElementChild!);
    return () => sizes.disconnect();
  }, [talking]);
  return (
    <div
      ref={box}
      className="chat-scroll"
      onScroll={(e) => {
        const node = e.currentTarget;
        // More words may have come since it was scrolled to the last ones: only going up is leaving them.
        const foot = node.scrollHeight - node.clientHeight - node.scrollTop <= 24;
        if (foot || node.scrollTop < topRef.current) awayRef.current = !foot;
        topRef.current = node.scrollTop;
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
          <p>{about}</p>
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
  // What it did, one after another, is one list.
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

/** What draws Markdown is a good part of an app's code, so it comes once the chat is open. Until then, and without it, words are drawn as they were written. */
const markdown = () => import("./markdown").then((m) => ({ default: m.Markdown }), () => ({ default: Plain }));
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
const UPLOAD: SignRow[] = [{ kind: "upload", label: "Upload a file", icon: Upload01Icon, about: "A picture or text", group: "" }];

/** What is attached, over the field, as tall as its words up to a few lines, between the plus and what dictates and sends, or stops what is being answered. */
function Composer({ assistant, placeholder, useOffers }: { assistant: Assistant; placeholder: string; useOffers: UseOffers }) {
  const words = useAssistant(assistant, (a) => a.words);
  const files = useAssistant(assistant, (a) => a.files);
  const busy = useAssistant(assistant, (a) => a.turns.some(isBusy));
  const field = useRef<HTMLTextAreaElement>(null);
  /** What is still being read, by its name: nothing is sent until it is there. */
  const [reading, setReading] = useState<{ id: string; name: string }[]>([]);
  const waits = useRef(new Set<string>());
  const [problem, setProblem] = useState<string>();
  // With a finger, a field that has the focus brings up the keyboard, over what there is to read.
  useLayoutEffect(() => {
    if (matchMedia("(pointer: fine)").matches && !(assistant.cameBack && document.activeElement !== document.body)) field.current!.focus({ preventScroll: true });
    assistant.cameBack = false;
  }, []);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "0";
    el.style.height = `${Math.min(FIELD, el.scrollHeight)}px`;
  }, [words]);
  const give = async (name: string, read: () => Given | Promise<Given>) => {
    setProblem(undefined);
    const id = crypto.randomUUID();
    waits.current.add(id);
    setReading((was) => [...was, { id, name }]);
    // One that was removed meanwhile is nothing any more, nor is what went wrong with it.
    try {
      const file = await read();
      if (waits.current.has(id)) assistant.give(file);
    } catch (e) {
      if (waits.current.has(id)) setProblem(errorText(e));
    }
    leave(id);
  };
  const leave = (id: string) => (waits.current.delete(id), setReading((was) => was.filter((one) => one.id !== id)));
  const add = (list: File[]) => list.forEach((one) => void give(one.name, () => attach(one)));

  // The "@" menu, over the field.
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const sign = useAt(field, words, (words) => assistant.set({ words }));
  const { query, put, close } = sign;
  const [row, setRow] = useState(0);
  const offers = useOffers(query?.trim().toLowerCase(), UPLOAD);
  const at = Math.min(row, offers.rows.length - 1);
  useEffect(() => setRow(0), [query, offers.tab]);
  useEffect(() => {
    if (query !== undefined && !offers.any && !offers.waiting) close();
  });
  const pick = (row: SignRow) => {
    if (row.kind === "upload") return put(""), picker.current!.click();
    const picked = offers.pick(row, sign.byButton);
    if (!picked) return;
    put(picked.words ?? "");
    picked.then?.();
    if (picked.give) void give(picked.give.name, picked.give.read);
  };

  // Dictation: what is said goes after what is in the field, until the person types.
  const [hearing, setHearing] = useState<{ stop(): void; drop(): void }>();
  const speak = () => {
    setProblem(undefined);
    setHearing(
      dictate({
        into: field.current!,
        write: (words) => assistant.set({ words }),
        ended: (why) => {
          setHearing(undefined);
          if (why) setProblem(why);
        },
        mayRestart: () => !assistant.busy,
      }),
    );
  };
  useEffect(() => () => hearing?.stop(), [hearing]);

  const ready = !!(words.trim() || files.length) && !reading.length;
  const send = () => {
    if (!ready || busy) return;
    hearing?.drop();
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
      <Float show={query !== undefined && offers.any}>
        {() => {
          const { left, top, width } = box.current!.getBoundingClientRect();
          return offers.menu({ at, onAt: setRow, onPick: pick, style: { left: left + 6, bottom: innerHeight - top + 6, width: width - 12, maxHeight: Math.min(400, top - 14) } });
        }}
      </Float>
      {problem && (
        <p className="chat-problem" role="alert">
          {problem}
        </p>
      )}
      {files.length + reading.length > 0 && (
        <ComposerFiles
          files={[...files.map(chipOf), ...reading.map((one) => ({ ...one, waiting: true }))]}
          onRemove={(id) => (leave(id), assistant.set({ files: files.filter((_, i) => String(i) !== id) }))}
        />
      )}
      <div className="chat-field">
        <input ref={picker} type="file" hidden multiple accept={ACCEPT} onChange={(e) => (add([...e.target.files!]), (e.target.value = ""))} />
        <IconButton icon={Add01Icon} label="Attach" side="top" data-plus aria-expanded={useOffers === useNothing ? undefined : query !== undefined} onClick={useOffers === useNothing ? () => picker.current!.click() : sign.toggle} />
        <textarea
          ref={field}
          rows={1}
          aria-label="Message to Alto"
          placeholder={hearing ? "Listening" : placeholder}
          enterKeyHint="send"
          value={words}
          onChange={(e) => sign.typed(e.target)}
          onSelect={(e) => sign.selected(e.currentTarget)}
          onPaste={(e) => {
            if (!e.clipboardData.files.length) return;
            e.preventDefault();
            add([...e.clipboardData.files]);
          }}
          onKeyDown={(e) => {
            if (query !== undefined && offers.any && menuKey(e, { rows: offers.rows, at, onAt: setRow, onPick: pick, onTab: offers.next, onClose: close })) return e.preventDefault();
            if (e.key !== "Enter" || e.shiftKey || composing(e) || commitFirst(e)) return;
            e.preventDefault();
            send();
          }}
        />
        {canDictate && <IconButton swap icon={hearing ? StopIcon : Mic01Icon} label={hearing ? "Stop dictation" : "Dictate"} side="top" className={hearing && "is-hearing"} onClick={hearing ? () => hearing.stop() : speak} />}
        <Tip label={busy ? "Stop" : "Send"} side="top">
          <button type="button" className={busy ? "send is-stop" : "send"} aria-label={busy ? "Stop" : "Send"} aria-disabled={(!busy && !ready) || undefined} onMouseDown={keep} onClick={() => (busy ? assistant.stop() : send())}>
            <Icon name={busy ? StopIcon : ArrowUp02Icon} />
          </button>
        </Tip>
      </div>
    </div>
  );
}
