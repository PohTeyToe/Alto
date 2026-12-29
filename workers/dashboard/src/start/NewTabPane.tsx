// A new tab's page (tabs/tab-ids.ts NEW_TAB_ID), which the strip's plus opens, over Home's wallpaper: as a browser's new
// tab is, one line to write in, on the kit's Glass, under the assistant's eyes. What the line does is picked
// behind its plus (USES), and that says what is beside it and what the page has: Search finds a name here, in the page, as Search does
// (components/QuickOpen.tsx useFound), kept to a kind by its buttons, over what the person pinned and the files they used
// last (components/FileCards.tsx), or, with Search picked, over their apps and Alto's settings; Create and Ask are said to Chat, over things to say, with what else there is to do.
// Picking anything turns this tab into it, in its place, as an app's start page turns into the file picked there
// (StartPane.tsx). At its top right is Apps, as on Home (components/PagePanels.tsx), and Customize, in More (components/MorePanel.tsx), also says
// which of its parts the page has.
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { folderPicture } from "alto-ui/folder";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { AgentDots } from "alto-ui/kit/agent-dots";
import { Glass } from "alto-ui/kit/glass";
import { FileName, extOf } from "../components/FileName";
import { Menu, MenuItem } from "../components/Menu";
import { FileCards } from "../components/FileCards";
import { isIdea, someIdeas } from "../../../../apps/chat/src/ideas";
import { useAddMenu } from "../apps/NewApp";
import { AppIcon } from "../components/AppIcon";
import { AccountButton } from "../components/HeaderMenus";
import { Icon, type IconName } from "../components/Icon";
import { NavOpen } from "../components/NavSidebar";
import { CustomizeSlot, PageBar, PagePanels, SwitchRow, TellPanePanels, Tile, appThing, useApps, usePagePanels, type Thing } from "../components/PagePanels";
import { Tooltip } from "../components/Tooltip";
import { Wallpaper } from "../components/Wallpaper";
import { HitIcon, NothingFound, SHOWN, goTo, useFound, type Hit, type Where } from "../components/QuickOpen";
import { alone, appPane } from "../components/looks";
import type { AppSummary } from "../lib/apps";
import { pickedApp, useAssistant } from "../lib/assistant";
import { tellAssistant, type Told } from "../lib/told";
import { openMore } from "../lib/more";
import { openHomeFile, type HomeFile, type HostFolder } from "../lib/files";
import { isAppItself } from "../lib/live-files";
import { browseAt, openBrowse } from "../lib/open-browse";
import { folderPin, pinnedThings, usePinned } from "../lib/pinned";
import { failed } from "../lib/say";
import { useStorePlace } from "../lib/store-role";
import { DOCS, DOCS_NAME } from "../name";
import { NEW_TAB_ID, STORE_PATH, pageTabAt } from "../tabs/tab-ids";
import { closeTab, replaceTab, setTabInfo } from "../tabs/tabs";
import { useFiles } from "../files/use-files";
import { useKept } from "../lib/use-kept";
import { become } from "./become";

/** The most files used last: two rows of cards on a wide screen. */
const RECENTS = 6;
/** As many drafts, and things to say. */
const DRAFTS = 6;
const IDEAS = 6;

/** Which parts of the page are there. */
const PARTS = { face: true, pinned: true, recents: true };

/** What a search can be kept to, each a button beside the field while it searches: the kinds of what is found (QuickOpen.tsx useFound) that are of it. */
const KINDS: { name: string; icon: IconName; groups: string[] }[] = [
  { name: "Apps", icon: "grid-view", groups: ["Apps", "Not added yet", "App drafts"] },
  { name: "Files", icon: "file-01", groups: ["Files", "Folders"] },
  { name: "Settings", icon: "settings-01", groups: ["Settings"] },
];

/** What the field does with what is written, picked behind the plus. `hint`: in the empty field. `go`: its button's name. `chat`: it is said to Chat, in this mode of it. */
type Use = { name: string; icon: IconName; color: string; hint: string; go: string; chat?: Told["mode"] };
const SEARCH: Use = { name: "Search", icon: "search-01", color: "#2f6fe0", hint: "Search", go: "Open" };
const USES: Use[] = [
  SEARCH,
  { name: "Create", icon: "sparkles", color: "#7c4dcf", hint: "Describe an app", go: "Create", chat: "build" },
  { name: "Ask", icon: "message-01", color: "#d9730d", hint: "Ask a question", go: "Ask", chat: "ask" },
];

/** A search is one line, whatever was pasted. */
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ");

/** A card that is one button: something to say, or a place to go. */
const card =
  "border-0 bg-popover text-ink text-ui leading-ui [font-family:inherit] font-normal text-start outline-none [box-shadow:0_0_0_1px_var(--tile-edge)] [transition:background-color_120ms_ease-out] [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,var(--kit-ink)_4%,var(--popover))]";

/** A part of the page under its name. `more`: a button at the name's end. */
const Section = ({ name, more, children }: { name: string; more?: { label: string; onClick: () => void }; children: ReactNode }) => (
  <section className="@container flex flex-col gap-2 motion-safe:[animation:badge-in_250ms_var(--kit-ease)]" aria-label={name}>
    <div className="flex items-center justify-between px-1 text-ui leading-ui text-kit-ink-2">
      <h2 className="m-0 [font:inherit]">{name}</h2>
      {more && (
        <button type="button" className="relative p-0 border-0 bg-transparent text-inherit [font:inherit] outline-none [transition:color_120ms_ease-out] [&:is(:hover,:focus-visible)]:text-ink after:content-[''] after:absolute after:-inset-x-2 after:-inset-y-3" onClick={more.onClick}>
          {more.label}
        </button>
      )}
    </div>
    {children}
  </section>
);

const tileOf = (h: Hit): Thing => ({ key: h.key, name: h.name, picture: <HitIcon icon={h.icon} />, open: h.open });

const Tiles = ({ things, onPick }: { things: Thing[]; onPick: (open: Thing["open"]) => void }) => (
  <ul className="list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-1 [--icon:56px]">
    {things.map((t) => (
      <li key={t.key}>
        <Tile thing={t} onPick={() => onPick(t.open)} />
      </li>
    ))}
  </ul>
);

type Part = { label: string; on: boolean; onChange: (on: boolean) => void };

export function NewTabPane({ active, side }: { active: boolean; side?: boolean }) {
  const navigate = useNavigate();
  const tree = useFiles();
  const pins = usePinned();
  const listed = useApps();
  const store = useStorePlace().did;
  const apps = useMemo<AppSummary[]>(() => listed ?? [], [listed]);
  useEffect(() => setTabInfo(NEW_TAB_ID, { name: "New tab", appKey: NEW_TAB_ID, title: "New tab" }), []);

  const files = useMemo(() => (tree && !(tree instanceof Error) ? tree.files : []), [tree]);

  const folders = tree && !(tree instanceof Error) ? tree.folders : undefined;

  const { pinned, recents } = useMemo(() => {
    const ofFolder = (d: HostFolder): Thing => ({
      key: folderPin(d.host, d.id),
      name: d.name,
      picture: <AppIcon name={d.name} icon={folderPicture({ color: d.color })} appKey={d.id} />,
      open: async () => {
        const tab = await openBrowse(browseAt(d.host, d.id));
        return tab ? { tab } : undefined;
      },
    });
    const ofFile = (file: HomeFile): Thing => ({ key: file.key, name: file.title, ext: extOf(file), picture: <AppIcon name={file.app.name} icon={file.app.icon} appKey={file.app.key} />, open: async () => ({ tab: await openHomeFile(file) }) });
    const pinned = pinnedThings(pins, apps, files, folders).map((p) => ("app" in p ? appThing(p.app) : "file" in p ? ofFile(p.file) : ofFolder(p.folder)));
    // The files used last, the latest first, as the sidebar's Recents has them (components/NavSidebar.tsx): not one that is
    // an app itself, not a file of it (live-files.ts), or its home file, nor one that is pinned, over them.
    const here = files.flatMap((f) => f.liveFile ?? []);
    const recents = files.flatMap((file) => (!file.at || file.home || (file.liveFile && isAppItself(file.app, file.liveFile, here)) || pins.includes(file.key) ? [] : [{ file, used: Math.max(file.at, file.updated ?? 0) }]));
    return { pinned, recents: recents.sort((a, b) => b.used - a.used).slice(0, RECENTS) };
  }, [files, folders, apps, pins]);

  /**
   * This tab becomes what was picked, where it is. A file or an app takes its tab and the URL; a page of the shell that
   * opens as a tab takes its place in the strip; any other page is gone to, and this tab is put away; a pane of
   * Settings opens over it, and Customize beside it. Nothing to open (the person said not now) leaves the page.
   */
  const go = (to: Where | undefined) => {
    if (!to) return;
    if ("customize" in to) return openMore("customize");
    if ("settings" in to) return goTo(to, navigate);
    if ("path" in to) {
      // An app that is the store has a tab of its own, which Explore's address opens (Layout.tsx).
      const page = store && to.path === STORE_PATH ? undefined : pageTabAt(to.path);
      if (page) replaceTab(NEW_TAB_ID, page);
      else closeTab(NEW_TAB_ID);
      return navigate(to.path);
    }
    become(NEW_TAB_ID, to.tab, navigate);
  };
  const pick = (open: () => Promise<Where | undefined>) => void open().then(go, failed);
  /** Library, at a place of its own. */
  const browse = (at: string) => pick(async () => { const tab = await openBrowse(at); return tab && { tab }; });

  const navOpen = useContext(NavOpen);
  const pane = useRef<HTMLDivElement>(null);
  const panels = usePagePanels("new-tab", pane);
  const customize = useContext(CustomizeSlot);
  const tell = useContext(TellPanePanels);
  const sheet = panels.phone && !!panels.open;
  useLayoutEffect(() => {
    if (active && !side) tell({ taken: panels.covers, sheet });
  }, [tell, active, side, panels.covers, sheet]);

  // The page's parts the person has on it. One with nothing to show has no switch: it would change nothing.
  const [shows, setShows] = useKept("alto:new-tab-parts", PARTS);
  const part = (key: keyof typeof PARTS, label: string): Part => ({ label, on: shows[key], onChange: (on) => setShows((was) => ({ ...was, [key]: on })) });
  const parts = [
    part("face", "Alto’s face"),
    ...(pinned.length ? [part("pinned", "Pinned")] : []),
    ...(recents.length ? [part("recents", "Recents")] : []),
  ];

  // A name typed: what it finds, the best match of each kind first, and the row the keys are on.
  const field = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState("");
  const [on, setOn] = useState(0);
  const [kind, setKind] = useState<(typeof KINDS)[number]>();
  // What was picked behind the plus: none is Search too, without its badge.
  const [use, setUse] = useState<Use>();
  const plus = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  /** The menu was open as the press on the plus began, which closes it by itself: the press's click doesn't open it again. */
  const wasPicking = useRef(false);
  const does = use ?? SEARCH;
  const chat = does.chat;
  // Only Chat takes what is said here (pages/ChatOpen.tsx).
  const other = pickedApp(useAssistant());
  const search = useFound(chat ? "" : query);
  const { typed, missing } = search;
  const found = kind ? search.found.filter((h) => kind.groups.includes(h.group)) : search.found;
  // A kind that is picked is listed before a name is typed too, but for files, which the page has on it.
  const lists = !chat && (!!typed || (!!kind && kind.name !== "Files"));
  const hits: Hit[] = lists ? found.slice(0, SHOWN) : [];
  // Search picked behind the plus has what there is to go to on the page, where the page itself has what was pinned and used.
  const goes = !!use && !chat && !kind;
  const of = (group: Hit["group"]) => (goes ? search.found.filter((h) => h.group === group) : []);
  const openable = of("Apps");
  // Chat is among the apps already.
  const places = of("Settings").filter((h) => h.key !== "place:chat");
  const drafts = chat === "build" ? search.found.filter((h) => h.group === "App drafts").reverse().slice(0, DRAFTS) : [];
  // A few things to say, others each time they are asked for.
  const [turn, setTurn] = useState(0);
  const ideas = useMemo(() => (chat ? someIdeas(chat, IDEAS) : []), [chat, turn]);
  const ready = chat ? !!query.trim() : !!hits[on];
  const send = () => {
    if (!ready) return;
    if (!chat) return pick(hits[on]!.open);
    tellAssistant({ text: query.trim(), mode: chat });
    go({ path: "/chat" });
  };
  /** Not on a touch screen, where that brings the keyboard up. */
  const write = () => matchMedia("(hover: none)").matches || field.current?.focus({ preventScroll: true });
  const pickUse = (next?: Use) => {
    setUse(next);
    // What the person wrote goes along; an idea is only for what it was offered for.
    if (isIdea(query.trim())) setQuery("");
    else if (!next?.chat) setQuery(oneLine);
    setOn(0);
    write();
  };
  const add = useAddMenu();
  // The buttons beside the field: what a search is kept to, one of which can be on, or what else there is to do.
  const sides: { name: string; icon: IconName; on?: boolean; onClick: () => void }[] =
    chat === "build"
      ? [
          { name: "Start from scratch", icon: "pencil-edit-02", onClick: add.create },
          { name: "Open by URL", icon: "link-01", onClick: add.fromUrl },
          { name: "Open an app file", icon: "file-01", onClick: add.fromFile },
        ]
      : chat === "ask"
        ? [
            { name: "Your chats", icon: "history", onClick: () => go({ path: "/chat" }) },
            { name: DOCS_NAME, icon: "book-open-01", onClick: () => go({ path: DOCS }) },
            { name: "Troubleshooting", icon: "help-circle", onClick: () => go({ path: `${DOCS}/troubleshooting` }) },
          ]
        : KINDS.map((k) => ({
            name: k.name,
            icon: k.icon,
            on: k === kind,
            onClick: () => {
              setKind(k === kind ? undefined : k);
              setOn(0);
              write();
            },
          }));
  // As tall as what is written, up to eight lines; a search stays one.
  useLayoutEffect(() => {
    const el = field.current!;
    let width = 0;
    // Again as its width changes: it widens over the buttons beside it, and in a narrow one the hint takes more lines.
    const fit = () => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 204)}px`;
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [query, chat, use]);
  // The field has the keys as the tab comes to the front, as a browser's new tab does; not on a touch screen, where that brings the keyboard up.
  useEffect(() => {
    if (active) write();
  }, [active]);

  return (
    // Home's wallpaper is behind it, the shell's own, as behind Home (Layout.tsx), so it goes on under the header and the
    // panels beside the page. The pane is clear, and reaches up under the header (AppView.tsx .app-host), which what is
    // on the page scrolls under. Beside another tab it is over a wallpaper of its own.
    <div ref={pane} className={`${appPane} page-pane [&:not(.side)]:bg-transparent ${active ? " active [.app-host.active_&.app-pane]:visible" : ""}${side ? " side" : ""}`} data-app-id={NEW_TAB_ID} inert={!active}>
      {side && <Wallpaper still={!active} />}
      {/* Beside the open panel the page keeps to the room that is left, as beside the shell's own (Layout.tsx .main). */}
      <div
        className="absolute inset-0 overflow-y-auto [overscroll-behavior:contain] pt-[var(--header-h)] motion-safe:[transition:right_300ms_var(--kit-ease)] [.shell:has(.panel-edge[data-sizing=drag])_&]:[transition:none]"
        style={{ right: panels.taken }}
      >
      <div className="w-full max-w-160 my-0 mx-auto pt-[min(14vh,120px)] px-4 pb-[calc(var(--corner-room)_+_var(--safe-bottom))] flex flex-col gap-8" role="region" aria-label="New tab">
        <div className="flex flex-col items-center gap-6">
          {shows.face && <AgentDots pill size={52} label="Alto" looking={!!query} />}
          <div className="w-full flex items-end">
            {/* Frosted, as it is written on, and its size changes; as clear as the buttons beside it. */}
            <Glass frosted className="flex-1 min-w-0 rounded-[22px]! [&>.glass-pane]:bg-[color-mix(in_srgb,var(--kit-surface)_62%,transparent)]!">
              {/* On a phone, words said to Chat have the whole width, over the plus and the badge, as in the kit's Composer. */}
              <div
                className={`flex items-end gap-1 p-1.5 cursor-text ${chat && query ? "max-sm:flex-wrap max-sm:[&>textarea]:order-first max-sm:[&>textarea]:basis-full" : ""}`}
                onMouseDown={(e) => {
                  if ((e.target as Element).closest("button, textarea")) return;
                  e.preventDefault();
                  field.current!.focus();
                }}
              >
                <Tooltip
                  off={picking}
                  trigger={
                    <button
                      ref={plus}
                      type="button"
                      aria-label="What to do"
                      aria-haspopup="menu"
                      aria-expanded={picking}
                      className="grid place-items-center flex-none size-8 p-0 border-0 rounded-full bg-transparent text-kit-ink outline-none [transition:background-color_80ms_ease-out] [&:is(:hover,:focus-visible,[aria-expanded=true])]:bg-kit-hover active:bg-kit-press aria-expanded:pointer-events-auto [&>svg]:[transition:rotate_250ms_var(--kit-ease)] aria-expanded:[&>svg]:rotate-45 motion-reduce:[&>svg]:[transition:none]"
                      onPointerDown={() => (wasPicking.current = picking)}
                      onClick={(e) => setPicking(!(e.detail ? wasPicking.current : picking))}
                    >
                      <Icon name="add-01" />
                    </button>
                  }
                >
                  Search, create or ask
                </Tooltip>
                {picking && (
                  <Menu label="What to do" anchor={plus.current} sideOffset={6} onClose={() => setPicking(false)}>
                    {USES.map((u) => (
                      <MenuItem key={u.name} icon={u.icon} checked={u === use} disabled={!!u.chat && !!other} description={u.chat && other ? "Needs Chat as your assistant" : undefined} onClick={() => pickUse(u)}>
                        {u.name}
                      </MenuItem>
                    ))}
                  </Menu>
                )}
                {use && (
                  // As a tool picked in the kit's Composer (composer.css .composer-tools), in its color.
                  <span
                    key={use.name}
                    className="flex items-center gap-[5px] flex-none h-7 my-0.5 pl-[9px] pr-[5px] rounded-full bg-[color-mix(in_srgb,var(--color)_9%,transparent)] text-[color-mix(in_oklab,var(--color)_78%,var(--kit-ink))] text-ui leading-ui whitespace-nowrap motion-safe:[animation:badge-in_200ms_ease-out]"
                    style={{ "--color": use.color } as CSSProperties}
                  >
                    <Icon name={use.icon} size={14} />
                    {use.name}
                    <button
                      type="button"
                      aria-label={`Remove ${use.name}`}
                      className="relative grid place-items-center flex-none size-4.5 p-0 border-0 rounded-full bg-transparent text-inherit opacity-70 outline-none [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,currentColor_12%,transparent)] [&:is(:hover,:focus-visible)]:opacity-100 [@media(pointer:coarse)]:before:content-[''] [@media(pointer:coarse)]:before:absolute [@media(pointer:coarse)]:before:-inset-2"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pickUse()}
                    >
                      <Icon name="cancel-01" size={10} />
                    </button>
                  </span>
                )}
                <textarea
                  ref={field}
                  rows={1}
                  role={chat ? undefined : "combobox"}
                  wrap={chat && query ? "soft" : "off"}
                  className="max-sm:data-badge:placeholder:text-transparent block flex-1 min-w-0 min-h-8 m-0 py-1 px-1.5 resize-none [scrollbar-width:none] border-0 rounded-none bg-transparent text-ink text-[length:15px] leading-6 [@media(pointer:coarse)]:text-[length:16px] [font-family:inherit] outline-none placeholder:text-(color:--kit-ink-2)"
                  aria-label={does.name}
                  {...(!chat && { "aria-autocomplete": "list", "aria-controls": "new-tab-found", "aria-expanded": hits.length > 0 })}
                  aria-activedescendant={hits[on] ? `new-tab-found-${on}` : undefined}
                  data-badge={use && ""}
                  placeholder={kind && !chat ? `Search ${kind.name.toLowerCase()}` : does.hint}
                  autoComplete="off"
                  autoCapitalize={chat ? "sentences" : "off"}
                  spellCheck={!!chat}
                  enterKeyHint={chat ? "send" : "go"}
                  value={query}
                  onChange={(e) => {
                    setQuery(chat ? e.target.value : oneLine(e.target.value));
                    setOn(0);
                  }}
                  onKeyDown={(e) => {
                    // While an input method is choosing a word, its keys are its own (QuickOpen.tsx).
                    if (composing(e) || (e.key === "Enter" && commitFirst(e))) return;
                    if (!chat && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                      e.preventDefault();
                      if (!hits.length) return;
                      const to = (on + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
                      setOn(to);
                      document.getElementById(`new-tab-found-${to}`)?.scrollIntoView({ block: "nearest" });
                    } else if (e.key === "Enter" && !(chat && e.shiftKey)) {
                      e.preventDefault();
                      send();
                    } else if (e.key === "Backspace" && !query && use) {
                      e.preventDefault();
                      pickUse();
                    } else if (escapes(e) && query) {
                      e.preventDefault();
                      setQuery("");
                    }
                  }}
                />
                {/* There once there is something to do. */}
                {query.trim() && (
                  <Tooltip
                    trigger={
                      <button
                        type="button"
                        aria-label={does.go}
                        aria-disabled={!ready || undefined}
                        className="ml-auto grid place-items-center flex-none size-8 p-0 border-0 rounded-full bg-solid text-background outline-none [transition:background-color_150ms_ease-in-out] motion-safe:[animation:badge-in_200ms_ease-out] [&:is(:hover,:focus-visible)]:bg-foreground aria-disabled:bg-[light-dark(#a3a3a3,#5a5a5a)]! aria-disabled:text-[light-dark(#ffffff,#b5b5b5)]! aria-disabled:cursor-default"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={send}
                      >
                        <Icon name="arrow-up-02" />
                      </button>
                    }
                  >
                    {does.go}
                  </Tooltip>
                )}
              </div>
            </Glass>
            {/* On a phone they give their room to what is written, once the badge takes some of it. */}
            <div
              className={`flex-none flex justify-end gap-2 w-(--wide) ml-2 motion-safe:[transition:width_250ms_var(--kit-ease),margin_250ms_var(--kit-ease),opacity_150ms_ease-out,visibility_150ms] ${use && query ? "max-sm:w-0 max-sm:ml-0 max-sm:opacity-0 max-sm:invisible" : ""}`}
              style={{ "--wide": `${sides.length * 52 - 8}px` } as CSSProperties}
              role="group"
              aria-label={chat ? `More ways to ${does.name.toLowerCase()}` : "Search only"}
            >
              {/* The one that is on is solid, without the glass's light, which would gray it. */}
              {sides.map((side, i) => (
                <Glass
                  key={side.name}
                  live
                  className={`flex-none size-11 motion-safe:[animation:badge-in_250ms_var(--kit-ease)_backwards] ${side.on ? "text-background [&>.glass-pane]:bg-solid! [&>.glass-pane]:shadow-kit-pill! [&>.glass-pane]:after:hidden!" : "text-kit-ink"} [&>.glass-pane]:[transition:background-color_150ms_ease-out]`}
                  style={{ animationDelay: `${i * 40}ms` }}
                >
                  <Tooltip
                    trigger={
                      <button
                        type="button"
                        aria-label={side.name}
                        aria-pressed={side.on}
                        className="grid place-items-center size-full p-0 border-0 rounded-full bg-transparent text-inherit outline-none"
                        // A press keeps the caret in the field, so typing goes on.
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={side.onClick}
                      >
                        <Icon name={side.icon} size={20} />
                      </button>
                    }
                  >
                    {side.on ? `Only ${side.name.toLowerCase()}` : side.name}
                  </Tooltip>
                </Glass>
              ))}
            </div>
          </div>
        </div>
        {lists ? (
          // What the name finds, or all of the kind that is picked, in the page's place: a row each, its kind at its end; the keys' row is lit.
          hits.length ? (
            <ul id="new-tab-found" className="list-none m-0 p-0 flex flex-col gap-0.5" role="listbox" aria-label="Found">
              {hits.map((h, i) => (
                <li key={h.key} role="presentation">
                  <button
                    type="button"
                    id={`new-tab-found-${i}`}
                    role="option"
                    aria-selected={i === on}
                    tabIndex={-1}
                    className="w-full h-10 flex items-center gap-2.5 py-0 px-3 border-0 rounded-[10px] bg-transparent text-ink text-ui leading-ui [font-family:inherit] font-normal text-start outline-none [--icon:20px] [&_.icon-tile]:rounded-xs aria-selected:bg-kit-hover"
                    // A press keeps the caret in the field, so typing goes on.
                    onMouseDown={(e) => e.preventDefault()}
                    onPointerMove={() => i !== on && setOn(i)}
                    onClick={() => pick(h.open)}
                  >
                    <HitIcon icon={h.icon} />
                    <span className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                      <FileName name={h.name} ext={h.ext} />
                      {h.within && <span className="text-(color:--kit-ink-3)"> in {h.within}</span>}
                    </span>
                    {(typed || h.group !== kind?.name) && <span className="flex-none text-caption leading-caption text-(color:--kit-ink-3)">{h.group}</span>}
                  </button>
                </li>
              ))}
              {typed && (found.length > SHOWN || missing.length > 0) && (
                <li role="presentation" className="px-3 pt-2 text-(color:--kit-ink-2) text-ui leading-ui">
                  {found.length > SHOWN && <p className="m-0">{found.length - SHOWN} more. Type more of the name to find them.</p>}
                  {missing.map((text) => <p key={text} className="m-0" role="alert">{text}</p>)}
                </li>
              )}
            </ul>
          ) : (
            <div className={alone}>
              {kind && search.found.length && !search.waiting ? <p>Nothing in {kind.name.toLowerCase()} is called “{typed}”.</p> : <NothingFound search={search} />}
              {missing.map((text) => <p key={text} role="alert">{text}</p>)}
            </div>
          )
        ) : (
          <>
            {openable.length > 0 && (
              <Section name="Apps">
                <Tiles things={openable.map(tileOf)} onPick={pick} />
              </Section>
            )}
            {places.length > 0 && (
              <Section name="Settings">
                <ul className="list-none m-0 p-0 grid grid-cols-2 @min-[480px]:grid-cols-3 gap-2 [--icon:16px]">
                  {places.map((h) => (
                    <li key={h.key} className="min-w-0 grid">
                      <button type="button" className={`${card} min-w-0 h-11 flex items-center gap-2.5 px-3 rounded-[14px]`} onClick={() => pick(h.open)}>
                        <HitIcon icon={h.icon} />
                        <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{h.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {drafts.length > 0 && (
              <Section name="Your drafts" more={{ label: "View all", onClick: () => browse("/?drafts") }}>
                <Tiles things={drafts.map(tileOf)} onPick={pick} />
              </Section>
            )}
            {/* Out of the way of the person's own words. */}
            {chat && (!query.trim() || isIdea(query.trim())) && (
              <Section key={chat} name={chat === "build" ? "Ideas for an app" : "Questions to start with"} more={{ label: "Show others", onClick: () => setTurn(turn + 1) }}>
                <ul className="list-none m-0 p-0 grid grid-cols-1 @min-[480px]:grid-cols-3 gap-3">
                  {ideas.map((idea) => (
                    <li key={idea.label} className="min-w-0 grid">
                      <button
                        type="button"
                        aria-pressed={query.trim() === idea.ask}
                        className={`${card} min-w-0 h-auto flex flex-col gap-1 p-3 rounded-[16px] aria-pressed:bg-[color-mix(in_srgb,var(--kit-ink)_7%,var(--popover))]`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setQuery(idea.ask);
                          write();
                        }}
                      >
                        <span className="text-balance">{idea.label}</span>
                        <span className="line-clamp-2 text-caption leading-caption text-kit-ink-2">{idea.ask}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {!chat && !kind && !goes && shows.pinned && pinned.length > 0 && (
              <Section name="Pinned">
                <Tiles things={pinned} onPick={pick} />
              </Section>
            )}
            {!chat && !goes && (kind || shows.recents) && recents.length > 0 && (
              <Section name="Recents" more={{ label: "View all", onClick: () => browse("/?recents") }}>
                <FileCards files={recents} live={active} onOpen={(file) => pick(async () => ({ tab: await openHomeFile(file) }))} />
              </Section>
            )}
          </>
        )}
      </div>
      </div>
      {/* The person, or a guest's Sign in, where the shell's own pages have it (Layout.tsx). In the page, so a phone's sheet comes over it. */}
      <AccountButton className="absolute z-1 left-4 bottom-[calc(14px_+_var(--safe-bottom))]" away={navOpen} onHome={false} />
      <PageBar panels={panels} />
      <PagePanels
        panels={panels}
        open={(what) =>
          pick(async () => {
            const tab = await what();
            return tab ? { tab } : undefined;
          })
        }
      />
      {active &&
        customize &&
        createPortal(
          <section aria-labelledby="new-tab-parts">
            <h3 id="new-tab-parts" className="m-0 text-ui leading-ui font-normal text-kit-ink-2">On this page</h3>
            {parts.map((p) => (
              <SwitchRow key={p.label} {...p} />
            ))}
          </section>,
          customize,
        )}
    </div>
  );
}
