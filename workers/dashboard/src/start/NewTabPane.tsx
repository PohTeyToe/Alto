// A new tab's page (lib/tab-ids.ts NEW_TAB_ID), which the strip's plus opens: as a browser's new tab is, a field to
// search from, what the person pinned, the shell's own pages, and what they may want next, the files and apps they used
// last, over Home's wallpaper. Each is a tile: its picture over its name, as Home has its icons. A name typed in the field is searched for
// here, in the page, as Search's dialog finds it (components/QuickOpen.tsx useFound; ⌘K still opens the dialog).
// Picking anything turns this tab into it, in its place, as an app's start page turns into the file picked there
// (StartPane.tsx).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { AltoFace } from "../components/AltoFace";
import { AppIcon } from "../components/AppIcon";
import { FileGlyph } from "../components/Glyph";
import { usePages } from "../components/HeaderNav";
import { Icon } from "../components/Icon";
import { Wallpaper } from "../components/Wallpaper";
import { HitIcon, goTo, useFound, type Hit, type Where } from "../components/QuickOpen";
import { alone, appPane } from "../components/looks";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { useAssistant } from "../lib/assistant";
import { tabAt } from "../lib/file-addresses";
import { openApp, openHomeFile, type HomeFile } from "../lib/files";
import { isAppItself } from "../lib/live-files";
import { useOpenedApps } from "../lib/opened-apps";
import { usePinned } from "../lib/pinned";
import { useRemovals } from "../lib/remove-app";
import { markOpenStart } from "../lib/sandbox";
import { say } from "../lib/say";
import { useStorePlace } from "../lib/store-role";
import { NEW_TAB_ID, pageTabAt } from "../lib/tab-ids";
import { closeTab, replaceTab, setTabInfo } from "../lib/tabs";
import { useFiles } from "../lib/use-files";
import { renameScreen } from "../lib/windows";

/** The most it suggests: two rows of tiles on a wide screen. */
const SUGGESTED = 12;
/** The most a name typed lists: more of the name finds the rest. */
const FOUND = 12;
/** A pinned app's key among the pins (lib/pinned.ts), beside the files' own keys, as the sidebar has it. */
const appPin = (id: string) => `app:${id}`;

type Thing = { key: string; name: string; picture: ReactNode; open: () => Promise<Where | undefined> };

const failed = (e: unknown) => say(e instanceof Error ? e.message : String(e), true);

// A tile's picture for what has an icon and no picture of its own (a page of the shell): the icon on a tile, as a file's is (components/Glyph.tsx).
const iconTile = "flex-none grid place-items-center size-14 rounded-[22%] bg-popover text-ink-secondary [box-shadow:inset_0_0_0_1px_var(--tile-edge)] [--icon:28px] [&>svg]:size-7 [&>.agent-dots]:scale-150";

export function NewTabPane({ active, side }: { active: boolean; side?: boolean }) {
  const navigate = useNavigate();
  const tree = useFiles();
  const pins = usePinned();
  const opened = useOpenedApps();
  const pages = usePages();
  const { removing } = useRemovals();
  // The apps the shell has places of its own for: the assistant's and the store's.
  const assistant = useAssistant()?.did;
  const store = useStorePlace().did;
  const [listed, setApps] = useState<AppSummary[]>();
  useEffect(() => {
    const read = () => void listApps().then(setApps, () => setApps([]));
    read();
    return onAppsChanged(read);
  }, []);
  useEffect(() => setTabInfo(NEW_TAB_ID, { name: "New tab", appKey: NEW_TAB_ID, title: "New tab" }), []);

  const files = useMemo(() => (tree && !(tree instanceof Error) ? tree.files : []), [tree]);
  const apps = useMemo(() => (listed ?? []).filter((a) => !removing.has(a.id) && a.bundleId !== store && a.bundleId !== assistant), [listed, removing, store, assistant]);

  const { pinned, suggested } = useMemo(() => {
    const ofFile = (file: HomeFile): Thing => ({ key: file.key, name: file.title, picture: <FileGlyph app={file.app} size={56} />, open: async () => ({ tab: await openHomeFile(file) }) });
    const ofApp = (app: AppSummary): Thing => ({
      key: appPin(app.id),
      name: app.name,
      picture: <AppIcon name={app.name} icon={app.icon} appKey={app.key} />,
      open: async () => {
        const tab = await openApp(app.id);
        return tab ? { tab } : undefined;
      },
    });
    // Which files are an app itself, not a file of it (live-files.ts), or its home file: the app's tile stands for those.
    const here = files.flatMap((f) => f.liveFile ?? []);
    const own = files.filter((f) => !(f.home || (f.liveFile && isAppItself(f.app, f.liveFile, here))));
    // The newest pin first, as the sidebar's Pinned has them.
    const pinned = [...pins].reverse().flatMap((key): Thing[] => {
      const app = apps.find((a) => appPin(a.id) === key);
      const file = own.find((f) => f.key === key);
      return app ? [ofApp(app)] : file ? [ofFile(file)] : [];
    });
    // What was used last, a file or an app, the latest first.
    const used = [
      ...own.flatMap((file) => (file.at && !pins.includes(file.key) ? [{ at: Math.max(file.at, file.updated ?? 0), thing: ofFile(file) }] : [])),
      ...apps.flatMap((app) => (pins.includes(appPin(app.id)) ? [] : [{ at: opened[app.id]?.last ?? 0, thing: ofApp(app) }])),
    ];
    return { pinned, suggested: used.sort((a, b) => b.at - a.at).slice(0, SUGGESTED).map((u) => u.thing) };
  }, [files, apps, pins, opened]);
  // The shell's own pages (components/HeaderNav.tsx): each opens as a tab, in this one's place.
  const places = pages.map((p): Thing => ({ key: p.href, name: p.name, picture: <span className={iconTile}>{p.media}</span>, open: async () => ({ path: p.href }) }));

  /**
   * This tab becomes what was picked, where it is. A file or an app takes its tab and the URL; a page of the shell that
   * opens as a tab takes its place in the strip; any other page is gone to, and this tab is put away; a pane of
   * Settings opens over it. Nothing to open (the person said not now) leaves the page.
   */
  const go = (to: Where | undefined) => {
    if (!to) return;
    if ("settings" in to) return goTo(to, navigate);
    if ("path" in to) {
      const page = pageTabAt(to.path);
      if (page) replaceTab(NEW_TAB_ID, page);
      else closeTab(NEW_TAB_ID);
      return navigate(to.path);
    }
    const id = typeof to.tab === "string" ? to.tab : to.tab.id;
    markOpenStart();
    renameScreen(NEW_TAB_ID, id);
    replaceTab(NEW_TAB_ID, id);
    if (tabAt(window.location.pathname)?.id === NEW_TAB_ID) navigate(`/apps/${id}`, { replace: true });
  };
  const pick = (open: () => Promise<Where | undefined>) => void open().then(go, failed);

  // A name typed: what it finds, the best match of each kind first, and the row the keys are on.
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [on, setOn] = useState(0);
  const { found, typed } = useFound(query);
  const hits: Hit[] = typed ? found.slice(0, FOUND) : [];
  // The field has the keys as the tab comes to the front, as a browser's new tab does; not on a touch screen, where that brings the keyboard up.
  useEffect(() => {
    if (active && !matchMedia("(hover: none)").matches) field.current?.focus({ preventScroll: true });
  }, [active]);

  const tiles = (label: string, things: Thing[]) => (
    <section className="flex flex-col gap-2" aria-label={label}>
      <h2 className="m-0 px-1 text-ui leading-ui font-normal text-kit-ink-2">{label}</h2>
      <ul className="list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-1">
        {things.map((t) => (
          <li key={t.key}>
            <button
              type="button"
              className="w-full h-auto flex flex-col items-center gap-2 pt-3 pb-2 px-1 border-0 rounded-[14px] bg-transparent text-ink text-ui leading-ui [font-family:inherit] font-normal outline-none [--icon:56px] [transition:background-color_120ms_ease-out] [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,var(--kit-hover)_70%,transparent)] active:bg-kit-hover"
              onClick={() => pick(t.open)}
            >
              {t.picture}
              <span className="flex-none max-w-full overflow-hidden text-ellipsis whitespace-nowrap">{t.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    // Home's wallpaper is behind it, as behind Home: the pane reaches up under the header for it (AppView.tsx .app-host),
    // so the header's glass has the wallpaper too, and what is on the page starts under the header and scrolls over it.
    <div className={`${appPane} new-tab-pane ${active ? " active [.app-host.active_&.app-pane]:visible" : ""}${side ? " side" : ""}`} data-app-id={NEW_TAB_ID} inert={!active}>
      <Wallpaper />
      <div className="absolute inset-0 overflow-y-auto [overscroll-behavior:contain] pt-[var(--header-h)]">
      <div className="w-full max-w-160 my-0 mx-auto pt-[min(14vh,120px)] px-4 pb-[calc(32px_+_var(--safe-bottom))] flex flex-col gap-8" role="region" aria-label="New tab">
        <div className="flex flex-col items-center gap-6">
          <AltoFace size={48} />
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
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (hits.length) setOn((on + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (hits[on]) pick(hits[on].open);
                } else if (e.key === "Escape" && query) {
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
            </ul>
          ) : (
            <div className={alone}>
              <p>Nothing here is called “{typed}”. Search looks at names, not at what's in files.</p>
            </div>
          )
        ) : (
          <>
            {pinned.length > 0 && tiles("Pinned", pinned)}
            {tiles("Alto", places)}
            {suggested.length > 0 && tiles("Suggested", suggested)}
          </>
        )}
      </div>
      </div>
    </div>
  );
}
