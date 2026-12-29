import { Add01Icon, ArrowDownRight01Icon, ArrowUp02Icon, BrainIcon, CpuIcon, Mic01Icon, PreferenceHorizontalIcon, StopIcon, Upload01Icon } from "@hugeicons/core-free-icons";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useAppName } from "../files/app-name";
import { errorText } from "../input/error-text";
import { commitFirst, composing } from "../input/keys";
import { ComposerFiles, Glass, Icon, IconButton, Item, keep, Line, Menu, StripeMeter, Sub, Tip } from "../kit";
import { Float, menuKey, useAt, type SignRow } from "../kit/sign-menu";
import type { Offers } from "./ask-alto";
import { isBusy, useAssistant, type Assistant, type Given } from "./assistant";
import { MAKERS, MODELS, setAssistantLook, THINKING, useAssistantLook } from "./assistant-look";
import { ACCEPT, attach } from "./attach";
import { canDictate, dictate } from "./dictate";
import { chipOf } from "./messages";

/** The highest the field gets before it scrolls. */
const FIELD = 132;
/** What "@" and the plus offer before the rest: something from this device. */
const UPLOAD: SignRow[] = [{ kind: "upload", label: "Upload a file", icon: Upload01Icon, about: "A picture or text", group: "" }];

export type UseOffers = (typed: string | undefined, first: SignRow[]) => Offers;
const NOTHING: Offers = { rows: [], tab: "", next: () => {}, any: false, menu: () => null, pick: () => undefined };
export const useNothing: UseOffers = () => NOTHING;

/** The whole of it. `panel`: there is room for a panel beside the page, this wide (as its look has it, or PANEL), and `most` at the most. `menu`: the app's own rows in the menu of how it answers. */
export type More = { panel?: { width: number; most: number }; menu?: ReactNode };

/** How it answers: its model, how long it thinks, and what the app adds. */
function Options({ menu, moved }: { menu?: ReactNode; moved: boolean }) {
  const look = useAssistantLook();
  return (
    <Menu label="Options" tip="Options" side="top" align="end" width={224} trigger={<button type="button" className="ib" aria-label="Options"><Icon name={PreferenceHorizontalIcon} /></button>}>
      <Sub icon={CpuIcon} label="Models" end={MODELS.find((m) => m.id === look.model)!.name} up width={320} className="chat-models">
        {MAKERS.map((by, i) => (
          <Fragment key={by.name}>
            {i < 2 && (
              <p className="menu-label" aria-hidden>
                {i ? "With your key in AI Gateway" : "In Alto"}
              </p>
            )}
            {by.models.map((m) => (
              <Item key={m.id} media={<Icon name={by.icon} size={18} />} checked={m.id === look.model} end={<StripeMeter label="Capability" value={m.able} color={by.color} />} onSelect={() => setAssistantLook({ model: m.id })}>
                {m.name}
              </Item>
            ))}
          </Fragment>
        ))}
      </Sub>
      <Sub icon={BrainIcon} label="Thinking" end={THINKING.find((t) => t.value === look.thinking)!.name} up width={172}>
        {THINKING.map((t) => (
          <Item key={t.name} checked={t.value === look.thinking} onSelect={() => setAssistantLook({ thinking: t.value })}>
            {t.name}
          </Item>
        ))}
      </Sub>
      {menu}
      {moved && (
        <>
          <Line />
          <Item icon={ArrowDownRight01Icon} onSelect={() => setAssistantLook({ at: undefined })}>
            Back to the corner
          </Item>
        </>
      )}
    </Menu>
  );
}

/** What is attached, over the field, as tall as its words up to a few lines, between the plus and what dictates and sends, or stops what is being answered. */
export function Composer({ assistant, placeholder, useOffers, more, moved }: { assistant: Assistant; placeholder: string; useOffers: UseOffers; more?: More; moved: boolean }) {
  const app = useAppName();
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
    let wide: number;
    const fit = () => {
      if (wide === el.clientWidth) return;
      wide = el.clientWidth;
      el.style.height = "0";
      el.style.height = `${Math.min(FIELD, el.scrollHeight)}px`;
    };
    fit();
    // Send comes in beside it, and the chat is made wider or narrower.
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    return () => sizes.disconnect();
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
  // What is said ends over it, however high it is.
  useLayoutEffect(() => {
    const self = box.current!;
    const measure = () => self.parentElement!.style.setProperty("--chat-foot", `${self.offsetHeight}px`);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(self);
    return () => sizes.disconnect();
  }, []);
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
      <Glass live frosted className="chat-glass">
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
            aria-label={app ? `Message to ${app}` : "Message"}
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
          {more && <Options menu={more.menu} moved={moved} />}
          {canDictate && <IconButton swap icon={hearing ? StopIcon : Mic01Icon} label={hearing ? "Stop dictation" : "Dictate"} side="top" className={hearing && "is-hearing"} onClick={hearing ? () => hearing.stop() : speak} />}
          <Tip label={busy ? "Stop" : "Send"} side="top">
            <button type="button" className={busy ? "send is-stop" : "send"} aria-label={busy ? "Stop" : "Send"} aria-disabled={(!busy && !ready) || undefined} onMouseDown={keep} onClick={() => (busy ? assistant.stop() : send())}>
              <Icon name={busy ? StopIcon : ArrowUp02Icon} />
            </button>
          </Tip>
        </div>
      </Glass>
    </div>
  );
}
