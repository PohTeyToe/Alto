// A new tab's page (tabs/tab-ids.ts NEW_TAB_ID), which the strip's plus opens: as a browser's new tab is, a field to
// search from, what the person pinned, the shell's own pages, and what they may want next, the files and apps they used
// last, over Home's wallpaper. Each is a tile: its picture over its name, as Home has its icons. A name typed in the field is searched for
// here, in the page, as Search finds it (components/QuickOpen.tsx useFound).
// Picking anything turns this tab into it, in its place, as an app's start page turns into the file picked there
// (StartPane.tsx). At its top right is Apps, as on Home (components/PagePanels.tsx), and Customize, in More (components/MorePanel.tsx), also says
// which of its parts the page has. Among the shell's pages is Create, as a widget (components/CreateWidget.tsx).
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { folderPicture } from "alto-ui/folder";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { AltoFace } from "../components/AltoFace";
import { CreateWidget, type WidgetSize } from "../components/CreateWidget";
import { AppIcon } from "../components/AppIcon";
import { FileGlyph } from "../components/Glyph";
import { AccountButton } from "../components/HeaderMenus";
import { usePages } from "../components/HeaderNav";
import { Icon } from "../components/Icon";
import { NavOpen } from "../components/NavSidebar";
import { CustomizeSlot, PageBar, PagePanels, SwitchRow, TellPanePanels, Tile, appThing, useApps, usePagePanels, type Thing } from "../components/PagePanels";
import { Wallpaper } from "../components/Wallpaper";
import { HitIcon, NothingFound, SHOWN, goTo, useFound, type Hit, type Where } from "../components/QuickOpen";
import { alone, appPane } from "../components/looks";
import type { AppSummary } from "../lib/apps";
import { mine } from "../lib/brought";
import { openMore } from "../lib/more";
import { openHomeFile, type HomeFile, type HostFolder } from "../lib/files";
import { isAppItself } from "../lib/live-files";
import { forkRefusal } from "../fork/fork";
import { useOpenedApps } from "../lib/opened-apps";
import { browseAt, openBrowse } from "../lib/open-browse";
import { appPin, folderPin, pinnedThings, usePinned } from "../lib/pinned";
import { failed } from "../lib/say";
import { useStorePlace } from "../lib/store-role";
import { NEW_TAB_ID, STORE_PATH, pageTabAt } from "../tabs/tab-ids";
import { closeTab, replaceTab, setTabInfo } from "../tabs/tabs";
import { useFiles } from "../files/use-files";
import { useKept } from "../lib/use-kept";
import { become } from "./become";

/** The most it suggests: two rows of tiles on a wide screen. */
const SUGGESTED = 12;

// A tile's picture for what has an icon and no picture of its own (a page of the shell): the icon on a tile, as a file's is (components/Glyph.tsx).
const iconTile = "flex-none grid place-items-center size-14 rounded-[22%] bg-popover text-ink-secondary [box-shadow:inset_0_0_0_1px_var(--tile-edge)] [--icon:28px] [&>svg]:size-7 [&>.agent-mark]:scale-150";

/** Which parts of the page are there, but for Create's widget, whose size says it. */
const PARTS = { face: true, pinned: true, pages: true, suggested: true };

type Part = { label: string; on: boolean; onChange: (on: boolean) => void };

export function NewTabPane({ active, side }: { active: boolean; side?: boolean }) {
  const navigate = useNavigate();
  const tree = useFiles();
  const pins = usePinned();
  const opened = useOpenedApps();
  const pages = usePages();
  const listed = useApps();
  const store = useStorePlace().did;
  const apps = useMemo<AppSummary[]>(() => listed ?? [], [listed]);
  useEffect(() => setTabInfo(NEW_TAB_ID, { name: "New tab", appKey: NEW_TAB_ID, title: "New tab" }), []);

  const files = useMemo(() => (tree && !(tree instanceof Error) ? tree.files : []), [tree]);

  const folders = tree && !(tree instanceof Error) ? tree.folders : undefined;

  const { pinned, suggested } = useMemo(() => {
    const ofFolder = (d: HostFolder): Thing => ({
      key: folderPin(d.host, d.id),
      name: d.name,
      picture: <AppIcon name={d.name} icon={folderPicture({ color: d.color })} appKey={d.id} />,
      open: async () => {
        const tab = await openBrowse(browseAt(d.host, d.id));
        return tab ? { tab } : undefined;
      },
    });
    const ofFile = (file: HomeFile): Thing => ({ key: file.key, name: file.title, picture: <FileGlyph app={file.app} name={file.title} size={56} />, open: async () => ({ tab: await openHomeFile(file) }) });
    const pinned = pinnedThings(pins, apps, files, folders).map((p) => ("app" in p ? appThing(p.app) : "file" in p ? ofFile(p.file) : ofFolder(p.folder)));
    // Which files are an app itself, not a file of it (live-files.ts), or its home file: among what was used last, the app's tile stands for those.
    const here = files.flatMap((f) => f.liveFile ?? []);
    const own = files.filter((f) => !(f.home || (f.liveFile && isAppItself(f.app, f.liveFile, here))));
    // What was used last, a file or an app, the latest first. Not an app that was only tried in its info, never opened.
    const used = [
      ...own.flatMap((file) => (file.at && !pins.includes(file.key) ? [{ at: Math.max(file.at, file.updated ?? 0), thing: ofFile(file) }] : [])),
      ...apps.flatMap((app) => (pins.includes(appPin(app.id)) || (app.brought && !opened[app.id]) ? [] : [{ at: opened[app.id]?.last ?? 0, thing: appThing(app) }])),
    ];
    return { pinned, suggested: used.sort((a, b) => b.at - a.at).slice(0, SUGGESTED).map((u) => u.thing) };
  }, [files, folders, apps, pins, opened]);
  // The shell's own pages (components/HeaderNav.tsx): each opens as a tab, in this one's place.
  const places = pages.map((p): Thing => ({ key: p.href, name: p.name, picture: <span className={iconTile}>{p.media}</span>, open: async () => ({ path: p.href }) }));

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

  const navOpen = useContext(NavOpen);
  const pane = useRef<HTMLDivElement>(null);
  const panels = usePagePanels("new-tab", pane);
  const customize = useContext(CustomizeSlot);
  const tell = useContext(TellPanePanels);
  const sheet = panels.phone && !!panels.open;
  useLayoutEffect(() => {
    if (active && !side) tell({ taken: panels.covers, sheet });
  }, [tell, active, side, panels.covers, sheet]);

  // Create's widget: its size, kept on this device, or "off" once the person took it off the page.
  const [create, setCreate] = useKept<WidgetSize | "off">("alto:new-tab-create", "medium");
  const copies = useMemo(() => mine(apps).filter((a) => !forkRefusal(a)), [apps]);
  // The page's other parts the person has on it. One with nothing to show has no switch: it would change nothing.
  const [shows, setShows] = useKept("alto:new-tab-parts", PARTS);
  const part = (key: keyof typeof PARTS, label: string): Part => ({ label, on: shows[key], onChange: (on) => setShows((was) => ({ ...was, [key]: on })) });
  const parts = [
    part("face", "Alto’s face"),
    ...(pinned.length ? [part("pinned", "Pinned")] : []),
    part("pages", "Alto’s pages"),
    { label: "Create", on: create !== "off", onChange: (on: boolean) => setCreate(on ? "medium" : "off") },
    ...(suggested.length ? [part("suggested", "Suggested")] : []),
  ];

  // A name typed: what it finds, the best match of each kind first, and the row the keys are on.
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [on, setOn] = useState(0);
  const search = useFound(query);
  const { found, typed, missing } = search;
  const hits: Hit[] = typed ? found.slice(0, SHOWN) : [];
  // The field has the keys as the tab comes to the front, as a browser's new tab does; not on a touch screen, where that brings the keyboard up.
  useEffect(() => {
    if (active && !matchMedia("(hover: none)").matches) field.current?.focus({ preventScroll: true });
  }, [active]);

  const tiles = (label: string, things: Thing[], widget?: ReactNode) => (
    <section className="@container flex flex-col gap-2" aria-label={label}>
      <h2 className="m-0 px-1 text-ui leading-ui font-normal text-kit-ink-2">{label}</h2>
      <ul className="list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-1 [--icon:56px]">
        {widget}
        {things.map((t) => (
          <li key={t.key}>
            <Tile thing={t} onPick={() => pick(t.open)} />
          </li>
        ))}
      </ul>
    </section>
  );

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
          {shows.face && <AltoFace size={48} />}
          <label className="flex items-center gap-2.5 w-full max-w-120 h-11 py-0 px-4 rounded-full bg-kit-surface text-(color:--kit-ink-3) shadow-kit-pill cursor-text [&>svg]:flex-none">
            <Icon name="search-01" size={16} />
            <input
              ref={field}
              type="text"
              role="combobox"
              className="flex-1 min-w-0 h-full p-0 border-0 rounded-none bg-transparent text-ink text-body leading-body [font-family:inherit] outline-none placeholder:text-(color:--kit-ink-3)"
              aria-label="Search"
              aria-autocomplete="list"
              aria-controls="new-tab-found"
              aria-expanded={hits.length > 0}
              aria-activedescendant={hits[on] ? `new-tab-found-${on}` : undefined}
              placeholder="Search apps, files and settings"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOn(0);
              }}
              onKeyDown={(e) => {
                // While an input method is choosing a word, its keys are its own (QuickOpen.tsx).
                if (composing(e) || (e.key === "Enter" && commitFirst(e))) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (!hits.length) return;
                  const to = (on + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
                  setOn(to);
                  document.getElementById(`new-tab-found-${to}`)?.scrollIntoView({ block: "nearest" });
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (hits[on]) pick(hits[on].open);
                } else if (escapes(e) && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
            />
          </label>
        </div>
        {typed ? (
          // What the name finds, in the tiles' place: a row each, its kind at its end; the keys' row is lit.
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
                      {h.name}
                      {h.ext && <span className="text-(color:--kit-ink-3)">.{h.ext}</span>}
                      {h.within && <span className="text-(color:--kit-ink-3)"> in {h.within}</span>}
                    </span>
                    <span className="flex-none text-caption leading-caption text-(color:--kit-ink-3)">{h.group}</span>
                  </button>
                </li>
              ))}
              {(found.length > SHOWN || missing.length > 0) && (
                <li role="presentation" className="px-3 pt-2 text-(color:--kit-ink-2) text-ui leading-ui">
                  {found.length > SHOWN && <p className="m-0">{found.length - SHOWN} more. Type more of the name to find them.</p>}
                  {missing.map((text) => <p key={text} className="m-0" role="alert">{text}</p>)}
                </li>
              )}
            </ul>
          ) : (
            <div className={alone}>
              <NothingFound search={search} />
              {missing.map((text) => <p key={text} role="alert">{text}</p>)}
            </div>
          )
        ) : (
          <>
            {shows.pinned && pinned.length > 0 && tiles("Pinned", pinned)}
            {(shows.pages || create !== "off") && tiles("Alto", shows.pages ? places : [], create !== "off" && <CreateWidget size={create} copies={copies} onSize={setCreate} onRemove={() => setCreate("off")} />)}
            {shows.suggested && suggested.length > 0 && tiles("Suggested", suggested)}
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
