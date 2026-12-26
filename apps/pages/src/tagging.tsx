// The "@" menu: who, which day, and what of the person's there is to name, in tabs. The page has it where the caret is
// (main.tsx), and Ask Alto over its field (chat.tsx), where a pick also goes with the message. The page's "/" menu has
// the same rows and keys.
import type { Linkable, LiveWorkerProfile } from "@alto-os/sdk";
import { DashboardSquare01Icon, FolderLibraryIcon, Message01Icon, UserAdd01Icon } from "@hugeicons/core-free-icons";
import { fileIcon } from "alto-ui/file-icon";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { Avatar, Icon, type AnyIcon } from "alto-ui/kit";
import { ScrollFade } from "alto-ui/kit/scroll-fade";
import { Fragment, isValidElement, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { PageMark } from "./glyphs";
import { linkOf } from "./inline";
import type { Listed } from "./main";

/** The tabs of the "@" menu, and the days it offers, by how far off they are. */
const TABS = ["All", "People", "Files", "Apps", "Chats"] as const;
const DAYS = [["Today", 0], ["Tomorrow", 1], ["Yesterday", -1]] as const;
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
/** A day ("2026-12-26") in the person's own way of writing one. */
export const sayDay = (day: string) => DAY.format(new Date(day));
/** The day here that is `off` days from now. */
const dayFrom = (off: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + off)).toISOString().slice(0, 10);
};

/** A link's icon: its file's, or what it is. */
export const linkIcon = (x: Pick<Linkable, "kind" | "app" | "name">): AnyIcon => (x.kind === "file" ? fileIcon(x.app, x.name) : x.kind === "chat" ? Message01Icon : DashboardSquare01Icon);

/**
 * Where what the menu offers comes from. `file`: this page's own. `self`: this person. `listed`: their pages.
 * `linkable`: what is outside Pages, by name; `ask` in it, Alto hasn't asked the person yet, and `onLinkable(true)` does.
 */
export type TagSources = {
  file: string;
  self: string;
  members?: LiveWorkerProfile[];
  onMembers: () => void;
  onShare: () => void;
  listed: { pages?: Listed[]; failed?: string; reload: () => void };
  linkable?: { all?: Linkable[]; ask?: boolean; problem?: string };
  onLinkable: (ask: boolean) => void;
};
/** A row. "tag": `text`, which links to `href`, and the page or the link it is. The others do something. One with no `group` stands first, under no name. */
export type Tag = { kind: "tag" | "share" | "names" | "upload"; label: string; icon?: ReactNode | AnyIcon; about?: string; group: string; text?: string; href?: string; page?: Listed; link?: Linkable };

/**
 * What the menu offers for what was `typed` after the "@" (undefined: it is closed), by the tab it is on: `first`, those
 * on the page by name, the person last (with nobody else to tag, a way to have them here), a few days, then their other
 * apps' files, their apps, their conversations in Chat, and their pages. All has the first few of each.
 */
export function useTags(typed: string | undefined, { file, self, members, onMembers, listed, linkable, onLinkable }: TagSources, first: Tag[] = []) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("All");
  const has = (name: string) => name.toLowerCase().includes(typed!);
  const outside = tab === "Files" || tab === "Apps" || tab === "Chats";
  const offers: Tag[] = typed === undefined ? [] : [
    ...first.filter((k) => has(k.label)),
    ...(members ?? []).filter((m) => m.name && has(m.name)).sort((a, b) => Number(a.id === self) - Number(b.id === self)).map((m): Tag => ({ kind: "tag", label: m.name!, icon: <Avatar name={m.name} image={m.image} size={20} />, about: m.id === self ? "You" : m.role === "viewer" ? "View only" : "Can edit", group: "People", text: `@${m.name}`, href: `person:${m.id}` })),
    ...(members && !typed && !members.some((m) => m.name && m.id !== self) ? [{ kind: "share", label: "Share this page", icon: UserAdd01Icon, about: "To tag other people", group: "People" } satisfies Tag] : []),
    ...DAYS.filter(([name]) => has(name)).map(([name, days]): Tag => {
      const day = dayFrom(days);
      return { kind: "tag", label: name, about: sayDay(day), group: "Dates", text: sayDay(day), href: `date:${day}` };
    }),
    ...(linkable?.all ?? []).filter((x) => has(x.name)).map((x): Tag => ({
      kind: "tag",
      label: x.name,
      icon: x.app.icon ? <img src={x.app.icon} alt="" /> : linkIcon(x),
      group: x.kind === "file" ? "Files" : x.kind === "app" ? "Apps" : "Chats",
      text: x.name,
      href: linkOf(x.url),
      link: x,
    })),
    // Until the person was asked, what opening one of their tabs does.
    ...(linkable?.ask && (!typed || outside) ? [{ kind: "names", label: "Show your files, apps and chats", icon: FolderLibraryIcon, about: "Alto asks once", group: outside ? tab : "Files" } satisfies Tag] : []),
    ...(listed.pages ?? []).filter((p) => p.file.actor !== file && has(p.title || "Untitled")).map((p): Tag => ({ kind: "tag", label: p.title || "Untitled", icon: <PageMark icon={p.icon} />, group: "Pages", text: p.title || "Untitled", href: `page:${p.file.actor}`, page: p })),
  ];
  const few = typed ? 6 : 3;
  const found = tab === "All" ? offers.filter((o, i) => o.group === "People" || i - offers.findIndex((x) => x.group === o.group) < few) : offers.filter((o) => o.group === tab || (tab === "Files" && (o.group === "Pages" || !o.group)));
  /** Another tab. Opening one of what is outside Pages is what Alto's question is asked for. */
  const openTab = (to: (typeof TABS)[number]) => {
    setTab(to);
    if (to !== "All" && to !== "People" && !linkable?.all) onLinkable(true);
  };
  useEffect(() => {
    if (typed === undefined) return;
    setTab("All");
    onMembers();
    listed.reload();
    onLinkable(false);
  }, [typed === undefined]);
  return {
    tab,
    openTab,
    next: (by: number) => openTab(TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length]!),
    /** What the "names" row does. */
    names: () => (outside ? onLinkable(true) : openTab("Files")),
    found,
    /** There is something to show: a tab may be empty while another isn't. */
    any: offers.length > 0,
    /** Its names are on their way: the menu waits for them. */
    waiting: typed !== undefined && (!members || (!listed.pages && !listed.failed) || !linkable),
    /** What a tab says for the rows it hasn't. */
    note: outside && linkable?.problem ? linkable.problem : found.length ? undefined : tab === "People" ? "Nobody on this page with that name" : outside && !linkable ? "Loading…" : `No ${tab.toLowerCase()} ${typed ? "with that name" : "yet"}`,
  };
}

/** A key pressed while a menu is open over a field that keeps the focus. Whether it was the menu's. `onTab`: Tab goes through its tabs. */
export function menuKey<T>(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "target" | "preventDefault" | "stopPropagation">, { rows, at, onAt, onPick, onTab, onClose }: { rows: T[]; at: number; onAt: (row: number) => void; onPick: (row: T) => void; onTab?: (by: number) => void; onClose: () => void }): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (onTab && e.key === "Tab" && !composing(e)) return onTab(e.shiftKey ? -1 : 1), true;
  if (escapes(e)) return onClose(), true;
  if (!rows.length) return false;
  if (e.key === "ArrowDown") onAt((at + 1) % rows.length);
  else if (e.key === "ArrowUp") onAt((at + rows.length - 1) % rows.length);
  else if (e.key === "Enter" || e.key === "Tab") commitFirst(e) || onPick(rows[at]!);
  else return false;
  return true;
}

/** A menu's rows, each section under its name (`named`), with a hairline between two (`lined`). `at`: the one the keys are on. */
export function Rows<T extends Pick<Tag, "label" | "icon" | "about" | "group" | "href"> & { kind: string }>({ rows, at, onAt, onPick, named, lined }: { rows: T[]; at: number; onAt: (row: number) => void; onPick: (row: T) => void; named?: boolean; lined?: boolean }) {
  return rows.map((k, i) => (
    <Fragment key={`${k.kind} ${k.href ?? k.label}`}>
      {named && k.group && k.group !== rows[i - 1]?.group && (
        <>
          {i > 0 && lined && <div className="slash-line" role="presentation" />}
          <div className="slash-group" role="presentation">
            {k.group}
          </div>
        </>
      )}
      <div className="slash-item" role="option" aria-selected={i === at} ref={i === at ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined} onPointerMove={() => i !== at && onAt(i)} onClick={() => onPick(k)}>
        {isValidElement(k.icon) ? <span className="slash-face">{k.icon}</span> : k.icon ? <Icon name={k.icon as AnyIcon} size={16} /> : null}
        <span>{k.label}</span>
        {k.about && <small>{k.about}</small>}
      </div>
    </Fragment>
  ));
}

/** The menu: its tabs, which stay while what is under them scrolls, and only All has the sections' names. */
export function TagMenu({ tags, at, onAt, onPick, style }: { tags: ReturnType<typeof useTags>; at: number; onAt: (row: number) => void; onPick: (row: Tag) => void; style: CSSProperties }) {
  return (
    <div className="menu floats slash is-tagging" style={style} onMouseDown={(e) => e.preventDefault()}>
      <div className="slash-tabs" role="tablist" aria-label="What to tag">
        {TABS.map((name) => (
          <button key={name} type="button" role="tab" tabIndex={-1} aria-selected={name === tags.tab} onClick={() => tags.openTab(name)}>
            {name}
          </button>
        ))}
      </div>
      <ScrollFade key={tags.tab} role="listbox" aria-label="Tag a person, a day, a file, an app or a chat">
        <Rows rows={tags.found} at={at} onAt={onAt} onPick={onPick} named={tags.tab === "All"} />
        {tags.note && <p className="slash-note">{tags.note}</p>}
      </ScrollFade>
    </div>
  );
}
