// Search, which ⌘K or Ctrl+K and the button beside All tabs open (Layout.tsx): over the whole window under the tabs, as a phone's menu is
// (NavSidebar.tsx NavMenu), a field across the top, and under it two parts: at the left everything that was found, by kind (apps, those not added yet too, drafts in Dev, Alto's places, guides, agent sessions, folders, and files on this device or any host),
// at the right the one the pointer or the keyboard is on, large (FoundPreview.tsx), which a phone has no room for. Found by name
// (alto-ui/find, as the Files app's search), never by what's in a file, and opened as Home and Alto's menus open it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { shownExtension } from "alto-ui/file-kinds";
import { folderPicture } from "alto-ui/folder";
import { findByName } from "alto-ui/find";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { FileName } from "../components/FileName";
import { AppIcon } from "../components/AppIcon";
import { IconButton } from "../components/Button";
import { FoundPreview } from "./FoundPreview";
import { Icon, type IconName } from "../components/Icon";
import { useIsMobile } from "../components/Panels";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { useAccount } from "../lib/cloud";
import { mine } from "../lib/brought";
import { isExploreApp } from "../lib/public-apps";
import { useStorePlace } from "../lib/store-role";
import { listDevApps, onDevAppsChanged, promotedApp, type DevAppSummary } from "../lib/dev-store";
import { folderNames, hostLabel, openApp, openHomeFile, unlisted, type HomeFile } from "../lib/files";
import { useLiveSessions } from "../lib/file-agents";
import { browseAt, openBrowse } from "../lib/open-browse";
import { openMore } from "../lib/more";
import { openAt, type OpenAt } from "../lib/opening";
import { useOthers } from "../lib/use-others";
import { hostsThat, useFiles } from "../files/use-files";
import { docPath, type Doc } from "../../explore/doc-list";
import { searchName } from "../../former-names";
import { openSettings } from "../settings/open";
import { type SettingsPane, SETTINGS_FINDS } from "../settings/panes";
import { PAGE_TABS, STORE, STORE_PATH } from "../tabs/tab-ids";
import { DOCS, DOCS_NAME, PRODUCT_NAME } from "../name";

/** The most it lists, and a new tab's page: enough to pick from; more of the name finds the rest. */
export const SHOWN = 50;

/** Customize's, but for a phone, which has none. */
const SIDEBAR = "Sidebar";

/**
 * Alto's own places: Settings itself (no pane's name says "settings"), its panes and what is in them as its own field
 * finds them (settings/panes.ts), Customize and what is in that (components/MorePanel.tsx), and Chat. What is in a
 * pane is listed only for a name typed, as in Settings.
 */
const PLACES: ({ key: string; name: string; within?: string; meta: string; glyph: IconName } & Where)[] = [
  { key: "settings", name: "Settings", settings: "ai", meta: `${PRODUCT_NAME}'s settings.`, glyph: "settings-01" },
  ...SETTINGS_FINDS.map((f) => ({ key: f.key, name: f.name, within: f.within, settings: f.pane, setting: f.within && f.name, meta: f.within ? `In Settings, under ${f.within}.` : "A part of Settings.", glyph: f.icon })),
  { key: "customize", name: "Customize", customize: true, meta: "How Alto looks.", glyph: "magic-wand-01" },
  ...["Theme", "Background", "Motion", SIDEBAR].map((name) => ({ key: `customize:${name}`, name, within: "Customize", customize: true as const, meta: "In Customize.", glyph: "magic-wand-01" as const })),
  { key: "chat", name: "Chat", path: "/chat", meta: "A conversation with the assistant, which makes apps.", glyph: "message-01" },
];

/** Where a pick goes: a tab (an app's file, or its start page), a page of the shell, a pane of Settings (with a setting in it in view), or Customize. */
export type Where = { tab: string | OpenAt } | { path: string } | { settings: SettingsPane; setting?: string } | { customize: true };
const tabOf = (tab: string | OpenAt | undefined): Where | undefined => (tab ? { tab } : undefined);

/** Something found: its kind, its name, what it is (for a file, where), what Enter does in a word, what its preview is of when not its icon (FoundPreview.tsx), and where it goes. */
export type Hit = { key: string; group: string; name: string; /** What a name typed is matched to, when not its name alone. */ finds?: string; ext?: string; within?: string; meta: string; does: string; shows?: { app: string } | { file: HomeFile } | { page: string }; icon: { name: string; icon?: string; appKey: string } | IconName; open: () => Promise<Where | undefined> };

/** An app's picture, which is its files' too; or for one of Alto's places its icon, in the room the picture would take. */
export function HitIcon({ icon, large }: { icon: Hit["icon"]; large?: boolean }) {
  if (typeof icon !== "string") return <AppIcon {...icon} />;
  return (
    <span className="grid flex-none place-items-center w-[var(--icon)] h-[var(--icon)]">
      <Icon name={icon} size={large ? 32 : 16} />
    </span>
  );
}

/** Help's guides and examples, by title: read with the first name typed, as the docs' index is a file of its own. */
function useGuides(on: boolean): Doc[] {
  const [guides, setGuides] = useState<Doc[]>([]);
  useEffect(() => {
    if (on) void import("virtual:docs").then((m) => setGuides(m.default), () => {});
  }, [on]);
  return guides;
}

/**
 * Everything a name finds (all there is, for none typed): by kind, in the order the list has them, each kind's best
 * match first. Search lists it, and so does a new tab's page (start/NewTabPane.tsx), under its own field.
 * With it, what there is to say of the files and apps that couldn't be listed (`missing`), and whether what is found is all
 * there is: files may still be on their way (`waiting`), or not listed (`partly`).
 */
export function useFound(query: string) {
  const signedIn = useAccount().status === "signed-in";
  const storePlace = useStorePlace();
  const phone = useIsMobile();
  const [apps, setApps] = useState<AppSummary[] | Error>([]);
  const [drafts, setDrafts] = useState<DevAppSummary[]>([]);
  const typed = query.trim();
  // What only a name typed finds is read once one is.
  const { others, coming } = useOthers(apps instanceof Error ? undefined : apps, !!typed);
  const sessions = useLiveSessions(signedIn && !!typed);
  const guides = useGuides(!!typed);
  // Files wait on their hosts, and join the list as they come in.
  const tree = useFiles();
  useEffect(() => {
    let stale = false;
    // Apps are on this device and come first. Read again as they change: a new tab's page stays as long as its tab.
    const readApps = () =>
      void listApps().then(
        (a) => !stale && setApps(mine(a)),
        (e: unknown) => !stale && setApps(e instanceof Error ? e : new Error(String(e))),
      );
    const readDrafts = () => void listDevApps().then((d) => !stale && setDrafts(d), () => {});
    readApps();
    readDrafts();
    const offApps = onAppsChanged(readApps);
    const offDrafts = onDevAppsChanged(readDrafts);
    return () => {
      stale = true;
      offApps();
      offDrafts();
    };
  }, []);

  const loaded = tree && !(tree instanceof Error) ? tree : undefined;
  // Where a file is: its host, then its folders, so two of one name are told apart.
  const place = (f: HomeFile) => [hostLabel(f.host), ...folderNames(loaded?.folders ?? [], f.folder, f.host)].join(" › ");
  const files: Hit[] = (loaded?.files ?? []).map((f) => ({
    key: `file:${f.key}`,
    group: "Files",
    name: f.title,
    ext: shownExtension({ ext: f.app.extension }, f.title),
    meta: `A ${f.draft ? "draft" : "file"} in ${f.app.name}, on ${place(f)}.`,
    does: `Open in ${f.app.name}`,
    icon: { name: f.app.name, icon: f.app.icon, appKey: f.app.key },
    shows: { file: f },
    open: async () => ({ tab: await openHomeFile(f) }),
  }));
  const installed = new Set((apps instanceof Error ? [] : apps).map((a) => a.id));
  const app = { group: "Apps", does: "Open" };
  // By kind, in the order the list has them: files last, as there are the most of them.
  const kinds: Hit[][] = [
    [
      ...(apps instanceof Error ? [] : apps).filter((a) => a.bundleId !== storePlace.did && !isExploreApp(a.bundleId)).map((a): Hit => ({ ...app, key: `app:${a.id}`, name: a.name, finds: searchName(a.name, a.bundleId), meta: a.description && a.description !== a.name ? a.description : "An app.", icon: { name: a.name, icon: a.icon, appKey: a.key }, shows: { app: a.name }, open: async () => tabOf(await openApp(a.id)) })),
      // The store, by the names it had too.
      { ...app, key: "app:store", name: storePlace.name, finds: `${storePlace.name} ${STORE.name} App Store`, meta: "Apps to add to Alto.", icon: storePlace, shows: { page: STORE_PATH }, open: async () => ({ path: STORE_PATH }) },
      { ...app, key: "app:agents", name: "Agents", meta: "Coding agents on your computers, and their sessions.", icon: "robot-01", shows: { page: PAGE_TABS["page-agents"]! }, open: async () => ({ path: PAGE_TABS["page-agents"]! }) },
    ],
    typed ? others.map((o): Hit => ({ key: `other:${o.did}`, group: "Not added yet", name: o.name, finds: searchName(o.name, o.did), meta: o.description || "An app.", does: "Add and open", icon: { name: o.name, icon: o.icon, appKey: o.did }, shows: { app: o.name }, open: async () => tabOf(await o.open()) })) : [],
    // A dev app put on the home screen is that app there (an App hit), not a draft, as Home and Developer count it.
    drafts.filter((d) => !promotedApp(d, installed)).map((d) => ({ key: `draft:${d.id}`, group: "App drafts", name: d.name, meta: "A draft in Dev.", does: "Open in Dev", icon: { name: d.name, icon: d.icon, appKey: d.id }, open: async () => ({ path: `/dev/${d.id}` }) })),
    PLACES.filter((p) => (typed || !p.within) && !(phone && p.name === SIDEBAR)).map(({ key, name, within, meta, glyph, ...to }) => ({ key: `place:${key}`, group: "Settings", name, within, meta, does: "Open", icon: glyph, open: async () => to })),
    typed ? [
      { key: "place:docs", group: "Help", name: DOCS_NAME, finds: `${DOCS_NAME} Alto docs documentation guides support`, meta: "Guides for using Alto and building apps.", does: "Open", icon: "book-open-01", shows: { page: DOCS }, open: async () => ({ path: DOCS }) },
      { key: "place:troubleshooting", group: "Help", name: "Troubleshooting", finds: "Troubleshooting fix a problem", meta: "Find a missing file, check a save or get back into Alto.", does: "Open", icon: "help-circle", shows: { page: `${DOCS}/troubleshooting` }, open: async () => ({ path: `${DOCS}/troubleshooting` }) },
      ...guides.filter((d) => d.slug !== "troubleshooting").map((d): Hit => ({ key: `guide:${d.slug}`, group: "Help", name: d.title, meta: d.summary, does: "Open", icon: "book-open-01", shows: { page: docPath(d) }, open: async () => ({ path: docPath(d) }) })),
    ] : [],
    sessions.map((s) => ({ key: `session:${s.id}`, group: "Agents", name: s.name, meta: "An agent session.", does: "Open", icon: "robot-01", open: async () => ({ path: `/agents/${s.id}` }) })),
    // Trash is the Alto cloud's: its page (pages/Trash.tsx).
    signedIn ? [{ key: "place:trash", group: "Files", name: "Trash", meta: "What you deleted, kept 30 days.", does: "Open", icon: "delete-02", shows: { page: "/trash" }, open: async () => ({ path: "/trash" }) }] : [],
    typed ? (loaded?.folders ?? []).map((d): Hit => ({ key: `folder:${d.host}:${d.id}`, group: "Folders", name: d.name, meta: `A folder on ${[hostLabel(d.host), ...folderNames(loaded!.folders, d.parent, d.host)].join(" › ")}.`, does: "Open", icon: { name: d.name, icon: folderPicture({ color: d.color }), appKey: d.id }, open: async () => tabOf(await openBrowse(browseAt(d.host, d.id))) })) : [],
    files,
  ];
  // Each kind keeps its own order (Home's for files: the last opened first) until a name is typed, then its best match
  // is first.
  const found = kinds.flatMap((kind) => (typed ? findByName<Hit>(kind, typed, (h) => h.finds ?? h.name, (h) => h.ext && `.${h.ext}`) : kind));
  const missing = [
    apps instanceof Error && `Couldn't list your apps: ${apps.message}`,
    tree instanceof Error ? `Couldn't list your files: ${tree.message}` : unlisted(loaded) && `Some files aren't here: ${unlisted(loaded)}`,
  ].filter((text) => typeof text === "string");
  return { found, typed, missing, waiting: coming || !tree || hostsThat(loaded, "loading").length > 0, partly: !loaded || !!unlisted(loaded) };
}

/** Goes where a pick goes: a pane of Settings, a page of the shell, or a tab. */
export function goTo(to: Exclude<Where, { customize: true }>, navigate: ReturnType<typeof useNavigate>) {
  if ("settings" in to) openSettings(to.settings, to.setting);
  else if ("path" in to) navigate(to.path);
  else openAt(typeof to.tab === "string" ? { id: to.tab } : to.tab, navigate);
}

/**
 * What the field does: what `query` finds, the row that is
 * picked and the keys that move it, and opening one, which ends in `done` with where to go.
 */
function useSearch(query: string, done: (to: Where) => void) {
  const [picked, setPicked] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [error, setError] = useState<string>();
  const { found, typed, missing, waiting, partly } = useFound(query);
  const shown = found.slice(0, SHOWN);
  // The pick follows its row as files join the list; the top one until another is picked.
  const pick = Math.max(0, shown.findIndex((h) => h.key === picked));
  const on = shown[pick];

  const open = (h: Hit) => {
    setOpening(h.key);
    setError(undefined);
    h.open().then(
      (to) => {
        // Not opened (openApp's no): the person is still here.
        if (!to) return setOpening(undefined);
        done(to);
      },
      (e: unknown) => {
        setOpening(undefined);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };
  const move = (i: number) => {
    setPicked(shown[i]?.key);
    document.getElementById(`quick-open-${i}`)?.scrollIntoView({ block: "nearest" });
  };

  const notes = [
    found.length > SHOWN && `${found.length - SHOWN} more. Type more of the name to find them.`,
    ...missing,
    error,
  ].map((text, i) => text && <p key={i} className={`m-0 pt-3 px-1 ${i ? "text-danger" : ""}`} role={i ? "alert" : undefined}>{text}</p>);

  const onKeyDown = (e: KeyboardEvent) => {
    // While an input method (Japanese, Chinese…) is choosing a word, its keys are its own: Enter takes the word.
    // An Esc that ends what is being composed must not close Search, either.
    if (e.key === "Escape" && !escapes(e)) e.preventDefault();
    if (composing(e) || (e.key === "Enter" && commitFirst(e))) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length) move((pick + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (on && !opening) open(on);
    }
  };
  return { shown, typed, setPicked, pick, on, opening, open, move, onKeyDown, notes, waiting, partly };
}

/** The words where a name finds nothing: none while files are on their way, which may yet have it. */
export function NothingFound({ search: { typed, waiting, partly } }: { search: Pick<ReturnType<typeof useFound>, "typed" | "waiting" | "partly"> }) {
  if (waiting) return null;
  return partly ? <p>Nothing found so far for “{typed}”.</p> : <p>Nothing here is called “{typed}”. Search looks at names, not at what's in files.</p>;
}

/** A row of what was found, under its kind's name where that begins, on a phone as a row of its menu is (NavSidebar.tsx menuLink), else as the sidebar's are. `lit`: the one Enter opens. */
function FoundRow({ search, hit: h, i, lit }: { search: ReturnType<typeof useSearch>; hit: Hit; i: number; lit: boolean }) {
  return (
    <li role="presentation">
      {h.group !== search.shown[i - 1]?.group && <p className="m-0 pt-5 px-1 desk:px-2.5 pb-1 text-(color:--kit-ink-3) text-caption leading-caption">{h.group}</p>}
      <button
        type="button"
        id={`quick-open-${i}`}
        role="option"
        aria-selected={lit}
        aria-busy={search.opening === h.key}
        tabIndex={-1}
        className="flex items-center gap-3 w-full min-h-14 py-0 px-1 border-0 border-b border-b-border rounded-none bg-transparent text-ink-secondary text-[length:18px] leading-6 [font-family:inherit] font-normal text-start outline-none [transition:color_150ms_ease-out] active:text-ink can-hover:aria-selected:text-ink [&_.icon-tile]:rounded-xs desk:min-h-10 desk:px-2.5 desk:border-b-0 desk:rounded-[10px] desk:text-ink desk:text-body desk:leading-body desk:aria-selected:bg-kit-hover"
        // A press keeps the caret in the field, so typing goes on.
        onMouseDown={(e) => e.preventDefault()}
        // Moving the pointer picks, so the row it's on is the one Enter opens; a list scrolled under a still one doesn't.
        onPointerMove={() => !lit && search.setPicked(h.key)}
        onClick={() => !search.opening && search.open(h)}
      >
        <HitIcon icon={h.icon} />
        <span className="flex-auto min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
          <FileName name={h.name} ext={h.ext} />
          {h.within && <span className="text-(color:--kit-ink-3)"> in {h.within}</span>}
        </span>
      </button>
    </li>
  );
}

const sides = "pr-[max(16px,var(--safe-right))] pl-[max(16px,var(--safe-left))]";

/** What it covers is inert, and going anywhere puts it away (both Layout.tsx). `onOver`: it is there, or has left. */
export function QuickOpen({ onOver, onClose }: { onOver: (on: boolean) => void; onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const search = useSearch(query, (to) => {
    onClose();
    if ("customize" in to) openMore("customize");
    else goTo(to, navigate);
  });
  const { shown, pick, on, notes } = search;
  const phone = useIsMobile();
  const over = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const had = useRef<Element | null>(null);
  // The field has the keys as it opens, and what had them (`had`) has them again as it closes.
  useLayoutEffect(() => {
    const it = over.current!;
    const from = (had.current ??= document.activeElement);
    field.current!.focus({ preventScroll: true });
    onOver(true);
    return () => {
      onOver(false);
      if ((it.contains(document.activeElement) || document.activeElement === document.body) && from instanceof HTMLElement) requestAnimationFrame(() => document.activeElement === document.body && from.focus({ preventScroll: true }));
    };
  }, [onOver]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog:modal, [role=menu]")) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div ref={over} role="dialog" aria-label="Search" className="quick-open absolute inset-x-0 top-[var(--header-h)] bottom-0 z-40 flex flex-col bg-background text-kit-ink-2 text-ui leading-ui motion-safe:[animation:nav-menu-in_250ms_var(--kit-ease)_both]">
      <div className={`${sides} flex-none flex items-center gap-2 pt-3 pb-2 desk:pb-3 desk:border-b desk:border-b-border`}>
        <label className="flex-1 min-w-0 flex items-center gap-2 h-11 px-4 rounded-full bg-muted text-(color:--kit-ink-3) cursor-text [&>svg]:flex-none">
          <Icon name="search-01" size={16} />
          <input
            ref={field}
            type="text"
            role="combobox"
            className="flex-1 min-w-0 h-full p-0 border-0 rounded-none bg-transparent text-ink text-[length:16px] [font-family:inherit] outline-none placeholder:text-(color:--kit-ink-3)"
            aria-label="Search"
            aria-autocomplete="list"
            aria-controls="quick-open-list"
            aria-expanded={shown.length > 0}
            aria-activedescendant={on ? `quick-open-${pick}` : undefined}
            placeholder="Search apps, files and settings"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              search.setPicked(undefined);
            }}
            onKeyDown={search.onKeyDown}
          />
        </label>
        <IconButton icon="cancel-01" label="Close search" className="flex-none" onClick={onClose} />
      </div>
      {on ? (
        <div className="flex-1 min-h-0 flex">
          <ul
            id="quick-open-list"
            className={`${sides} m-0 pt-0 pb-[calc(16px_+_var(--safe-bottom))] list-none overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] [scroll-padding-block:48px_16px] [--icon:20px] flex-1 min-w-0 desk:flex-none desk:w-[clamp(260px,34%,420px)] desk:pr-2 desk:pl-[max(8px,var(--safe-left))]`}
            role="listbox"
            aria-label="Found"
          >
            {shown.map((h, i) => (
              <FoundRow key={h.key} search={search} hit={h} i={i} lit={h === on} />
            ))}
            <li role="presentation" className="desk:px-1.5">{notes}</li>
          </ul>
          {!phone && (
            <div className="flex-1 min-w-0 overflow-y-auto border-l border-l-border p-6 pr-[max(24px,var(--safe-right))]">
              <FoundPreview key={on.key} hit={on} />
            </div>
          )}
        </div>
      ) : (
        <div className={`${sides} py-12 text-center text-pretty [&>p]:m-0`}>
          <NothingFound search={search} />
          {notes}
        </div>
      )}
    </div>
  );
}
