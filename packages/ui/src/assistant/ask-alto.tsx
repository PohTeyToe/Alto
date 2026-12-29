// Ask Alto, an assistant's chat (assistant.ts), after aiellie.apps' Decks (its chat.tsx): a bubble in the window's lower
// right corner, and once it is pressed a card of glass there, after Registry's Chat panel: its eyes over the chat's name, what was said in bubbles, and a field to write in. What is said is the
// assistant's, so the card goes on where it was left, and the bubble says when it works or has answered meanwhile. What
// it is about, what to ask it first and what an "@" offers are the app's (Pages, Registry, Baseline, Design), and it goes by
// the app's name (app-name.ts), as Alto's own assistant beside it is the one called Ask Alto. An app that says `more` has the whole of it: the
// chats from before in its title's menu, a menu of how it answers, and a card that is dragged anywhere, by its edges to another size, or is a panel beside the page.
import { Cancel01Icon, Delete02Icon, HandGrabIcon, MinusSignIcon, PencilEdit02Icon, PictureInPictureOnIcon, SidebarRightIcon } from "@hugeicons/core-free-icons";
import { memo, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useAppName } from "../files/app-name";
import { agoShort } from "../input/ago";
import { escapes } from "../input/keys";
import { AgentDots, cx, Glass, Icon, IconButton, Item, Line, Menu, PanelSize, Tip } from "../kit";
import type { SignRow } from "../kit/sign-menu";
import { isBusy, nameOfChat, useAssistant, type Assistant, type Given } from "./assistant";
import { setAssistantLook, useAssistantLook } from "./assistant-look";
import { Composer, useNothing, type More, type UseOffers } from "./composer";
import { EDGES, useDrag } from "./drag";
import { Messages } from "./messages";
import "./ask-alto.css";
import "./messages.css";
import "./composer.css";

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

/** How wide it is as a panel, until somebody drags its edge. */
export const PANEL = 344;
/** Whether the chat is open as a panel, which the page leaves its room. `room`: there is some for it. */
export function useDocked(assistant: Assistant, room: boolean): boolean {
  const open = useAssistant(assistant, (a) => a.open);
  const { panel } = useAssistantLook();
  return open && room && !!panel;
}

export const AskAlto = memo(function AskAlto({ assistant, about, starts, placeholder, useOffers = useNothing, more }: { assistant: Assistant; useOffers?: UseOffers; more?: More } & Words) {
  const open = useAssistant(assistant, (a) => a.open);
  const said = useAssistant(assistant, (a) => a.turns.length > 0);
  const busy = useAssistant(assistant, (a) => a.turns.some(isBusy));
  const news = useAssistant(assistant, (a) => a.news);
  // Without the name for the moment before it is read.
  const app = useAppName();
  const name = `Ask ${app}`.trim();
  // The keyboard goes where the chat's new shape is, after a key; a press of the mouse leaves it be.
  const focus = useRef(false);
  const bubble = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  const { at, width, height } = useAssistantLook();
  const docked = useDocked(assistant, !!more?.panel);
  /** A card, with the room to be moved and sized in. */
  const loose = !!more?.panel && !docked;
  const drag = useDrag(card);
  // With nothing said yet it is as high as its words, which keeps it inside a window made smaller.
  useLayoutEffect(() => {
    const self = card.current;
    if (!self) return;
    const measure = () => self.style.setProperty("--chat-high", `${self.offsetHeight}px`);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(self);
    return () => sizes.disconnect();
  }, [open]);
  useLayoutEffect(() => {
    if (!open && focus.current) bubble.current?.focus();
    focus.current = false;
  }, [open]);
  if (!open)
    return (
      <Tip label={busy ? (app ? `${app} is working` : "Working") : name} side="left">
        <AgentDots ref={bubble} pill looking={busy} className="chat-bubble" label={busy ? `${name}: working` : news ? `${name}: answered` : name} onClick={() => assistant.set({ open: true, news: false })}>
          {(busy || news) && <span className="chat-news">{busy && <span className="spin chat-spin" />}</span>}
        </AgentDots>
      </Tip>
    );
  const away = (keys: boolean) => {
    focus.current = keys;
    assistant.set({ open: false });
  };
  const moved = loose && !!at;
  const minimize = <IconButton icon={docked ? Cancel01Icon : MinusSignIcon} label={docked ? "Close" : "Minimize"} side={docked ? "bottom" : "top"} onClick={(e) => away(!e.detail)} />;
  const px = (n?: number) => n && `${n}px`;
  const style = docked ? { "--panel-width": px(more!.panel!.width) } : loose && { "--chat-right": px(at?.right), "--chat-bottom": px(at?.bottom), "--chat-width": px(width), "--chat-height": px(height) };
  return (
    <section
      ref={card}
      className={cx("chat", docked && "is-panel", moved && "is-moved", loose && !!height && "is-tall")}
      style={(style || undefined) as CSSProperties}
      role="dialog"
      aria-label={name}
      onKeyDown={(e) => {
        // A menu opened from it has the first Escape.
        if (!escapes(e) || e.defaultPrevented || (e.target as Element).closest("[popover]")) return;
        e.preventDefault();
        away(true);
      }}
    >
      <Glass frosted className="chat-ground">
        {null}
      </Glass>
      <header className="chat-head" {...(loose && drag.head)}>
        <div>
          {more ? !docked && minimize : said && <IconButton icon={PencilEdit02Icon} label="New chat" side="top" onClick={() => assistant.clear()} />}
          {more?.panel && <IconButton icon={docked ? PictureInPictureOnIcon : SidebarRightIcon} label={docked ? "Float over the page" : "Open as panel"} side={docked ? "bottom" : "top"} onClick={() => setAssistantLook({ panel: !docked })} />}
        </div>
        <div className="chat-who">
          <AgentDots label={app} size={40} looking={busy} />
          {more ? <Chats assistant={assistant} /> : <span className="chat-name">{name}</span>}
        </div>
        <div>
          {loose && <IconButton icon={HandGrabIcon} label="Drag to move" side="top" className="chat-grip" onKeyDown={drag.step} />}
          {(!more || docked) && minimize}
        </div>
      </header>
      <Messages assistant={assistant} about={about} starts={starts} />
      <Composer assistant={assistant} placeholder={placeholder} useOffers={useOffers} more={more} moved={moved} />
      {docked && <PanelSize name={name} width={more!.panel!.width} usually={PANEL} most={more!.panel!.most} onWidth={(wide) => setAssistantLook({ wide })} />}
      {loose && EDGES.map((edge) => <div key={edge} className="chat-edge" data-edge={edge} aria-hidden {...drag.edge(edge)} />)}
    </section>
  );
});

/** The chat's name, and in its menu a new one and those from before. */
function Chats({ assistant }: { assistant: Assistant }) {
  const name = useAssistant(assistant, (a) => nameOfChat(a.turns));
  const past = useAssistant(assistant, (a) => a.past);
  return (
    <Menu
      label="Chats"
      width={240}
      trigger={
        <button type="button" className="tb chat-name">
          <span>{name ?? "New chat"}</span>
          <Icon name="chevron-down" />
        </button>
      }
    >
      <Item icon={PencilEdit02Icon} onSelect={() => assistant.turnTo()}>
        New chat
      </Item>
      {(name || past.length > 0) && (
        <>
          <Line />
          <div className="menu-label">Chats on this device</div>
          {name && (
            <Item checked onSelect={() => {}}>
              {name}
            </Item>
          )}
          {past.map((talk) => (
            <Item key={talk.id} checked={false} end={agoShort(talk.at)} onSelect={() => assistant.turnTo(talk.id)}>
              {nameOfChat(talk.turns)}
            </Item>
          ))}
        </>
      )}
      {name && (
        <>
          <Line />
          <Item icon={Delete02Icon} danger onSelect={() => assistant.clear()}>
            Delete this chat
          </Item>
        </>
      )}
    </Menu>
  );
}
