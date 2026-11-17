import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { AppInfo } from "../components/AppInfo";
import {
  ConfirmDialog,
  FolderPicker,
  FolderSheet,
  LauncherSheet,
  Menu,
  OPEN_URL,
  OpenUrlSheet,
  BuiltinSheet,
  type MenuItem,
} from "../components/HomeSheets";
import { openRemoteApp } from "../lib/remote-apps";
import { useReorder } from "../components/useReorder";
import { downloadApp, getApp, installFromUrl, listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { loadAccount } from "../lib/cloud";
import { useStoreAccess } from "../lib/catalog";
import {
  deleteGrain,
  getHome,
  grainTitle,
  keepGrain,
  listGrains,
  makeFolder,
  moveToFolder,
  newGrain,
  onGrainsChanged,
  removeFromHome,
  setHome,
  sortRecent,
  type Grain,
  type HomeEntry,
} from "../lib/grains";
import { eraseAppData, markOpenStart } from "../lib/sandbox";
import { releaseLabel } from "../lib/swbn/release";
import { useTabs } from "../lib/tabs";
import { desktop, isBrowserId, isTerminalId, newBrowserId, newTerminalId, STORE_ID } from "../terminal/bridge";

/** Keyboard move mode, started from the menu's Move item. */
interface MovingState {
  id: string;
  /** The order before the move, for Escape. */
  original: HomeEntry[];
}

function moveTo<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Columns in the grid, from how many items share the first row. */
function columnCount(grid: HTMLElement | null): number {
  const items = [...(grid?.children ?? [])] as HTMLElement[];
  if (items.length === 0) return 1;
  const top = items[0].offsetTop;
  return Math.max(1, items.filter((li) => li.offsetTop === top).length);
}

/** How long ago, tersely: "now", "5m", "3h", "2d", or a date. */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const FROM_LABEL: Record<Grain["from"], string> = {
  link: "From a link",
  file: "Opened file",
  new: "New",
  home: "On Home",
  migrated: "On Home",
};

/** Recent shows this many before "Show all". */
const RECENT_MAX = 6;

type Sheet =
  | { kind: "launcher"; appId: string }
  | { kind: "folder"; id: string; rename?: boolean }
  | { kind: "info"; appId: string }
  | { kind: "open-url" }
  | { kind: "builtin"; app: Builtin["key"] }
  | { kind: "pick-folder"; appId: string; grainId?: string }
  | { kind: "confirm"; title: string; text: string; action: string; run: () => Promise<void> };

const entryId = (e: HomeEntry) => e.id;

/** Built-in desktop apps (appOS Desktop only): shell UI, their tabs are their files. */
interface Builtin {
  key: "terminal" | "browser";
  name: string;
  icon: string;
  subtitle: string;
  numbered: boolean;
  isOwn: (id: string) => boolean;
  newId: () => string;
}

const BUILTINS: Builtin[] = [
  {
    key: "browser",
    name: "Browser",
    icon: "/icons/browser.svg",
    subtitle: "The web, in appOS",
    numbered: false,
    isOwn: isBrowserId,
    newId: newBrowserId,
  },
  {
    key: "terminal",
    name: "Terminal",
    icon: "/icons/terminal.svg",
    subtitle: "A shell on this Mac",
    numbered: true,
    isOwn: isTerminalId,
    newId: newTerminalId,
  },
];

const builtinEntryId = (b: Builtin) => `builtin:${b.key}`;

/** Home with every built-in app this build has: ones not placed yet go last. */
function withBuiltins(home: HomeEntry[], builtins: Builtin[]): HomeEntry[] {
  const missing = builtins.filter((b) => !home.some((e) => e.id === builtinEntryId(b)));
  return missing.length ? [...home, ...missing.map((b): HomeEntry => ({ type: "builtin", id: builtinEntryId(b) }))] : home;
}

/** The built-in apps this desktop build has. */
function builtinApps(): Builtin[] {
  const bridge = desktop();
  if (!bridge) return [];
  return BUILTINS.filter((b) => b.key === "terminal" || (b.key === "browser" && !!bridge.browser));
}

/**
 * Home: the apps, folders and built-ins, then Recent files. `query` filters
 * all of them by name (the canvas launcher's search, src/canvas/Launcher.tsx).
 */
export function Dashboard({ query = "" }: { query?: string } = {}) {
  const [entries, setEntries] = useState<HomeEntry[] | null>(null);
  const [apps, setApps] = useState<Map<string, AppSummary>>(new Map());
  const [grains, setGrains] = useState<Grain[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ items: MenuItem[]; label: string; x: number; y: number } | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [moving, setMoving] = useState<MovingState | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [allRecent, setAllRecent] = useState(false);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const closeMenu = useCallback(() => setMenu(null), []);
  // Built-in Terminal and Browser (src/terminal, src/browser): only inside
  // appOS Desktop, which provides the bridge. Their files are their open tabs.
  const builtins = builtinApps();
  const hasBuiltins = builtins.length > 0;
  const tabs = useTabs();
  // The App Store: only for members of the assistant-ui organization.
  const store = useStoreAccess();

  const saveOrder = useCallback((next: HomeEntry[]) => {
    setEntries(next);
    setHome(next).catch((e: Error) => setError(`Could not save the order: ${e.message}`));
  }, []);

  const grainsOfApp = useCallback((appId: string) => sortRecent(grains.filter((g) => g.app === appId)), [grains]);

  const reorder = useReorder<HomeEntry>({
    items: entries ?? [],
    getId: entryId,
    onLift: (entry, x, y) => openMenuFor(entry, x, y),
    onDragStart: closeMenu,
    onReorder: saveOrder,
    // Drop an app onto another to make a folder, or onto a folder to add it.
    canDropInto: (item, target) => item.type === "app" && target.type !== "builtin",
    onDropInto: (item, target) => {
      if (item.type !== "app") return;
      const done = target.type === "folder" ? moveToFolder(item.id, target.id) : makeFolder(item.id, target.id);
      done.catch((e: Error) => setError(e.message));
    },
  });

  useEffect(() => {
    let stale = false;
    const refresh = () => {
      // A change mid-drag waits for the drop.
      if (reorder.busy()) {
        window.setTimeout(refresh, 250);
        return;
      }
      Promise.all([getHome(), listApps(), listGrains()]).then(
        ([home, list, all]) => {
          if (stale) return;
          setApps(new Map(list.map((a) => [a.id, a])));
          setGrains(all);
          setEntries(withBuiltins(home, builtinApps()));
        },
        (e: Error) => setError(e.message),
      );
    };
    void refresh();
    const offApps = onAppsChanged(refresh);
    const offGrains = onGrainsChanged(refresh);
    return () => {
      stale = true;
      offApps();
      offGrains();
    };
  }, [reorder]);

  // appOS's menu: Open by URL.
  useEffect(() => {
    const show = () => setSheet({ kind: "open-url" });
    window.addEventListener(OPEN_URL, show);
    return () => window.removeEventListener(OPEN_URL, show);
  }, []);

  // /?install=<url> puts an app on Home (install links; the App Store uses the same path).
  const installUrl = params.get("install");
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!installUrl) return;
    setParams({}, { replace: true });
    if (handled.current.has(installUrl)) return;
    handled.current.add(installUrl);
    installFromUrl(installUrl).catch((e: Error) => setError(`Could not install ${installUrl}: ${e.message}`));
  }, [installUrl, setParams]);

  // Keyboard move: arrows move the icon, Enter saves, Escape puts it back.
  const links = useRef(new Map<string, HTMLElement>());
  const stepping = useRef(false);
  useLayoutEffect(() => {
    if (moving) links.current.get(moving.id)?.focus();
  }, [moving, entries]);

  const builtinOf = (e: HomeEntry) => (e.type === "builtin" ? builtins.find((b) => builtinEntryId(b) === e.id) : undefined);
  const nameOf = (e: HomeEntry) =>
    e.type === "folder" ? e.name : e.type === "builtin" ? (builtinOf(e)?.name ?? "App") : (apps.get(e.id)?.name ?? "App");

  function startMove(entry: HomeEntry) {
    if (!entries) return;
    setMoving({ id: entry.id, original: entries });
    const i = entries.findIndex((e) => e.id === entry.id) + 1;
    setAnnouncement(
      `Moving ${nameOf(entry)}, position ${i} of ${entries.length}. Use the arrow keys, Enter to save, Escape to cancel.`,
    );
  }

  function finishMove(save: boolean) {
    if (!moving || !entries) return;
    const entry = entries.find((e) => e.id === moving.id);
    if (save) saveOrder(entries);
    else setEntries(moving.original);
    setMoving(null);
    setAnnouncement(entry ? `${nameOf(entry)} ${save ? "moved" : "not moved"}.` : "");
  }

  function onMoveKey(entry: HomeEntry, e: ReactKeyboardEvent) {
    if (!entries || moving?.id !== entry.id) return;
    const from = entries.findIndex((x) => x.id === entry.id);
    const cols = columnCount(reorder.gridRef.current);
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
    if (e.key in step) {
      e.preventDefault();
      const to = Math.min(entries.length - 1, Math.max(0, from + step[e.key]));
      if (to === from) return;
      // React may move the focused node; don't treat that blur as leaving.
      stepping.current = true;
      flushSync(() => setEntries(moveTo(entries, from, to)));
      links.current.get(entry.id)?.focus();
      stepping.current = false;
      setAnnouncement(`${nameOf(entry)}, position ${to + 1} of ${entries.length}.`);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      finishMove(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finishMove(false);
    } else if (e.key === "Tab") {
      finishMove(true);
    }
  }

  // --- Actions

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  /** A launcher with one file opens it; otherwise its sheet lists them, with New. */
  function openLauncher(appId: string) {
    const list = grainsOfApp(appId);
    if (list.length === 1) {
      markOpenStart();
      navigate(`/apps/${list[0].id}`);
    } else setSheet({ kind: "launcher", appId });
  }

  /** None open: start one. Otherwise list them, with New. */
  function openBuiltin(b: Builtin) {
    if (!tabs.some(b.isOwn)) navigate(`/apps/${b.newId()}`);
    else setSheet({ kind: "builtin", app: b.key });
  }

  async function makeNew(appId: string) {
    const app = await getApp(appId);
    if (!app) return;
    const signedIn = (await loadAccount()).status === "signed-in";
    const g = await newGrain(app, { signedIn });
    markOpenStart();
    navigate(`/apps/${g.id}`);
  }

  function confirmDeleteGrain(g: Grain) {
    const app = apps.get(g.app);
    const title = grainTitle(g, app);
    setSheet({
      kind: "confirm",
      title: `Delete ${title}?`,
      text:
        g.kind === "cloud"
          ? "It leaves this device. The shared room stays for its other members."
          : g.live
            ? "It leaves this device. Anyone with its link can still open it."
          : "Its data on this device is deleted. This can't be undone.",
      action: "Delete",
      run: () => deleteGrain(g.id, eraseAppData),
    });
  }

  function confirmRemoveApp(app: AppSummary) {
    const n = grainsOfApp(app.id).length;
    setSheet({
      kind: "confirm",
      title: `Remove ${app.name}?`,
      text:
        n > 1
          ? `Its ${n} files and their data on this device are deleted. Shared rooms stay for their other members.`
          : "Its data on this device is deleted. Shared rooms stay for their other members.",
      action: "Remove",
      run: () => removeFromHome(app.id, eraseAppData),
    });
  }

  function openMenuFor(entry: HomeEntry, x: number, y: number) {
    if (entry.type === "folder") {
      setMenu({
        label: entry.name,
        x,
        y,
        items: [
          { label: "Open", run: () => setSheet({ kind: "folder", id: entry.id }) },
          { label: "Rename", run: () => setSheet({ kind: "folder", id: entry.id, rename: true }) },
          { label: "Move", run: () => startMove(entry) },
        ],
      });
      return;
    }
    if (entry.type === "builtin") {
      const b = builtinOf(entry);
      if (b) setMenu({ label: b.name, x, y, items: builtinMenuItems(b, entry) });
      return;
    }
    const app = apps.get(entry.id);
    if (!app) return;
    setMenu({ label: app.name, x, y, items: appMenuItems(app, { onHome: true }) });
  }

  function builtinMenuItems(b: Builtin, entry: HomeEntry): MenuItem[] {
    return [
      { label: "New", run: () => navigate(`/apps/${b.newId()}`) },
      { label: "Open windows", run: () => setSheet({ kind: "builtin", app: b.key }) },
      { label: "Move", run: () => startMove(entry) },
    ];
  }

  function appMenuItems(app: AppSummary, { onHome, inFolder }: { onHome: boolean; inFolder?: string }): MenuItem[] {
    const entry = entries?.find((e) => e.id === app.id);
    return [
      { label: "New", run: () => void makeNew(app.id).catch(fail) },
      { label: "Files", run: () => setSheet({ kind: "launcher", appId: app.id }) },
      { label: "App info", run: () => setSheet({ kind: "info", appId: app.id }) },
      ...(app.remote
        ? []
        : [{ label: "Download", run: () => void downloadApp(app.id).catch((e: Error) => setError(`Could not save ${app.name}: ${e.message}`)) }]),
      ...(onHome && entry && !inFolder ? [{ label: "Move", run: () => startMove(entry) }] : []),
      { label: "Move to folder", run: () => setSheet({ kind: "pick-folder", appId: app.id }) },
      { separator: true, label: "Remove", danger: true, run: () => confirmRemoveApp(app) },
    ];
  }

  const q = query.trim().toLowerCase();
  const matches = (...names: (string | undefined)[]) => !q || names.some((n) => n?.toLowerCase().includes(q));
  const recent = sortRecent(
    grains.filter((g) => !g.kept && apps.has(g.app) && matches(grainTitle(g, apps.get(g.app)!), apps.get(g.app)!.name)),
  );
  const shownRecent = allRecent || q ? recent : recent.slice(0, RECENT_MAX);
  const shownEntries = (entries ?? []).filter((e) =>
    e.type === "folder" ? matches(e.name, ...e.apps.map((id) => apps.get(id)?.name)) : matches(nameOf(e)),
  );
  const folders = (entries ?? []).filter((e): e is Extract<HomeEntry, { type: "folder" }> => e.type === "folder");
  const infoApp = sheet?.kind === "info" ? apps.get(sheet.appId) : undefined;

  return (
    <div className="home">
      {error && (
        <p className="error home-error" role="alert">
          {error}
        </p>
      )}
      {entries && (
        <ul className="app-grid" ref={reorder.gridRef}>
          {shownEntries.map((entry) => {
            const isMoving = moving?.id === entry.id;
            const common = {
              ref: (el: HTMLElement | null) => {
                if (el) links.current.set(entry.id, el);
                else links.current.delete(entry.id);
              },
              className: `app-icon${entry.type === "folder" ? " folder-icon" : ""}${isMoving ? " is-moving" : ""}`,
              draggable: false,
              "aria-describedby": isMoving ? "move-hint" : undefined,
              onDragStart: (e: React.DragEvent) => e.preventDefault(),
              onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
                e.preventDefault();
                // A touch hold shows the menu itself, at the finger.
                if (reorder.touchActive()) return;
                const rect = e.currentTarget.getBoundingClientRect();
                // Keyboard-opened menus have no pointer position.
                openMenuFor(entry, e.clientX || rect.left + rect.width / 2, e.clientY || rect.bottom);
              },
              onPointerDown: (e: React.PointerEvent) => {
                if (moving) finishMove(true);
                reorder.onPointerDown(entry.id, e);
              },
              onKeyDown: (e: ReactKeyboardEvent) => onMoveKey(entry, e),
              onBlur: () => {
                if (isMoving && !stepping.current) finishMove(true);
              },
            };
            if (entry.type === "folder") {
              const inside = entry.apps.map((id) => apps.get(id)).filter((a): a is AppSummary => !!a);
              return (
                <li key={entry.id} data-id={entry.id}>
                  <button
                    {...common}
                    type="button"
                    aria-label={`${entry.name}, folder, ${inside.length} apps`}
                    onClick={() => {
                      if (reorder.consumeClick() || moving) return;
                      setSheet({ kind: "folder", id: entry.id });
                    }}
                  >
                    <span className="icon-tile folder-tile" aria-hidden>
                      {inside.slice(0, 4).map((a) => (
                        <AppIcon key={a.id} name={a.name} icon={a.icon} appKey={a.key} />
                      ))}
                    </span>
                    <span className="app-label">{entry.name}</span>
                  </button>
                </li>
              );
            }
            if (entry.type === "builtin") {
              // Only where this build has it (appOS Desktop).
              const b = builtinOf(entry);
              if (!b) return null;
              const open = tabs.filter(b.isOwn).length;
              return (
                <li key={entry.id} data-id={entry.id} data-builtin={b.key}>
                  <button
                    {...common}
                    type="button"
                    aria-label={b.name}
                    aria-description={open ? `${open} open` : undefined}
                    onClick={() => {
                      if (reorder.consumeClick() || moving) return;
                      openBuiltin(b);
                    }}
                  >
                    <AppIcon name={b.name} icon={b.icon} appKey={b.key} />
                    <span className="app-label">{b.name}</span>
                  </button>
                </li>
              );
            }
            const app = apps.get(entry.id);
            if (!app) return null;
            const own = grainsOfApp(app.id);
            return (
              <li key={entry.id} data-id={entry.id}>
                <Link
                  {...common}
                  to={`/apps/${own[0]?.id ?? app.id}`}
                  aria-description={
                    [app.updates?.available && "Update available", own.length !== 1 && `${own.length} files`]
                      .filter(Boolean)
                      .join(", ") || undefined
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    if (reorder.consumeClick() || moving) return;
                    openLauncher(app.id);
                  }}
                >
                  <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
                  {app.updates?.available && (
                    <span
                      className="update-badge"
                      aria-hidden="true"
                      title={`Update available: ${releaseLabel(app.updates.available)}`}
                    />
                  )}
                  <span className="app-label">{app.name}</span>
                </Link>
              </li>
            );
          })}
          {/* The App Store: pinned after the user's apps, for assistant-ui members. */}
          {store && matches("App Store") && (
          <li data-builtin="store">
            <button
              type="button"
              className="app-icon"
              aria-label="App Store"
              onClick={() => {
                if (moving) finishMove(true);
                navigate(`/apps/${STORE_ID}`);
              }}
            >
              <AppIcon name="App Store" icon="/icons/store.svg" appKey="store" />
              <span className="app-label">App Store</span>
            </button>
          </li>
          )}
        </ul>
      )}
      {entries && entries.length === 0 && recent.length === 0 && !hasBuiltins && !q && <p className="home-empty">Drag an app file here.</p>}
      <p id="move-hint" className="visually-hidden">
        Arrow keys move the app. Enter saves, Escape cancels.
      </p>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {recent.length > 0 && (
        <section className={`recent${entries?.length ? " after-grid" : ""}`} aria-labelledby="recent-title">
          <h2 id="recent-title">Recent</h2>
          <ul>
            {shownRecent.map((g) => {
              const app = apps.get(g.app)!;
              const title = grainTitle(g, app);
              return (
                <li key={g.id} className="recent-row" data-grain-id={g.id}>
                  <Link className="recent-open" to={`/apps/${g.id}`} onClick={() => markOpenStart()}>
                    <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
                    <span className="recent-text">
                      <span className="recent-title">{title}</span>
                      <span className="recent-meta">
                        {[title !== app.name && app.name, g.kind === "cloud" || g.live ? "Shared" : FROM_LABEL[g.from], ago(g.openedAt ?? g.createdAt)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </Link>
                  <button className="ghost recent-add" onClick={() => void keepGrain(g.id).catch(fail)}>
                    Add to Home
                  </button>
                  <button
                    className="ghost recent-more"
                    aria-label={`More for ${title}`}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setMenu({
                        label: title,
                        x: r.right - 160,
                        y: r.bottom + 4,
                        items: [
                          { label: "Move to folder", run: () => setSheet({ kind: "pick-folder", appId: g.app, grainId: g.id }) },
                          { separator: true, label: "Delete", danger: true, run: () => confirmDeleteGrain(g) },
                        ],
                      });
                    }}
                  >
                    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
                      <circle cx="3" cy="8" r="1.5" fill="currentColor" />
                      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
                      <circle cx="13" cy="8" r="1.5" fill="currentColor" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
          {recent.length > RECENT_MAX && !q && (
            <button className="ghost recent-all" onClick={() => setAllRecent((v) => !v)}>
              {allRecent ? "Show less" : `Show all ${recent.length}`}
            </button>
          )}
        </section>
      )}

      {menu && <Menu {...menu} onClose={closeMenu} />}
      {infoApp && <AppInfo app={infoApp} onClose={() => setSheet(null)} />}
      {sheet?.kind === "launcher" && apps.get(sheet.appId) && (
        <LauncherSheet
          app={apps.get(sheet.appId)!}
          grains={grainsOfApp(sheet.appId)}
          onClose={() => setSheet(null)}
          onOpen={(g) => {
            setSheet(null);
            markOpenStart();
            navigate(`/apps/${g.id}`);
          }}
          onNew={() => {
            setSheet(null);
            void makeNew(sheet.appId).catch(fail);
          }}
          onDelete={(g) => confirmDeleteGrain(g)}
        />
      )}
      {sheet?.kind === "folder" &&
        (() => {
          const folder = folders.find((f) => f.id === sheet.id);
          if (!folder) return null;
          return (
            <FolderSheet
              folder={folder}
              rename={sheet.rename}
              apps={folder.apps.map((id) => apps.get(id)).filter((a): a is AppSummary => !!a)}
              onClose={() => setSheet(null)}
              onOpenApp={(id) => {
                const list = grainsOfApp(id);
                if (list.length === 1) setSheet(null);
                openLauncher(id);
              }}
              onMenu={(app, x, y) => setMenu({ label: app.name, x, y, items: appMenuItems(app, { onHome: true, inFolder: folder.id }) })}
              onError={fail}
            />
          );
        })()}
      {sheet?.kind === "pick-folder" && (
        <FolderPicker
          folders={folders}
          onClose={() => setSheet(null)}
          onPick={(folderId, name) => {
            const { appId, grainId } = sheet;
            setSheet(null);
            void (async () => {
              if (grainId) await keepGrain(grainId);
              await moveToFolder(appId, folderId, name);
            })().catch(fail);
          }}
        />
      )}
      {sheet?.kind === "builtin" &&
        (() => {
          const b = BUILTINS.find((x) => x.key === sheet.app)!;
          return (
            <BuiltinSheet
              name={b.name}
              icon={b.icon}
              subtitle={b.subtitle}
              numbered={b.numbered}
              ids={tabs.filter(b.isOwn)}
              onClose={() => setSheet(null)}
              onOpen={(id) => {
                setSheet(null);
                navigate(`/apps/${id}`);
              }}
              onNew={() => {
                setSheet(null);
                navigate(`/apps/${b.newId()}`);
              }}
            />
          );
        })()}
      {sheet?.kind === "open-url" && (
        <OpenUrlSheet
          onClose={() => setSheet(null)}
          onOpen={async (url) => {
            const g = await openRemoteApp(url);
            markOpenStart();
            navigate(`/apps/${g.id}`);
          }}
        />
      )}
      {sheet?.kind === "confirm" && (
        <ConfirmDialog
          title={sheet.title}
          text={sheet.text}
          action={sheet.action}
          onClose={() => setSheet(null)}
          onConfirm={() => {
            const run = sheet.run;
            setSheet(null);
            void run().catch(fail);
          }}
        />
      )}
    </div>
  );
}
