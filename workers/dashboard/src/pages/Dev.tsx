import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ago } from "appos-ui/ago";
import { AppIcon } from "../components/AppIcon";
import { AppsEmpty } from "../components/AppsEmpty";
import { Button, IconButton } from "../components/Button";
import { useAppFilePicker } from "../components/DropToInstall";
import { GooeyPlus, type GooeyAction } from "../components/GooeyPlus";
import { ConfirmDialog, Trash } from "../components/HomeSheets";
import { Icon, IconSwap } from "../components/Icon";
import { Menu, MenuItem, MenuSeparator } from "../components/Menu";
import { Panels, usePanels } from "../components/Panels";
import { listApps, onAppsChanged } from "../lib/apps";
import { loadCatalog, useStoreAccess, type CatalogApp } from "../lib/catalog";
import { createDevApp, removeDevApp } from "../lib/dev-apps";
import { listDevApps, onDevAppsChanged, promotedApp, type DevAppSummary } from "../lib/dev-store";
import { FILES_APP_DID } from "../lib/files-app";
import { openQuickOpen } from "../lib/sandbox";
import { storeFilesApp, useOpenApp } from "../lib/use-open-app";
import { promoteDevApp } from "../lib/tools";
import { AGENTS_DOCS, EXAMPLES_APP } from "../name";
import { DevAsk } from "./DevAsk";
import { DevBar, DevCode, DevLogs, DevLogsHead, DevPreview, Tool, useDevApp, useLogs } from "./DevWorkspace";

/** A menu under the button that opened it: Add's, or an app's. `side`: opened from the sidebar, not the page. */
type DevMenu = { anchor: HTMLElement; side: boolean } & ({ kind: "add" } | { kind: "app"; id: string });

const CreateAppDialog = lazy(() => import("../components/CreateAppDialog"));

/**
 * Developer, in panels (components/Panels.tsx): the dev apps in the left one, and in the main one either all of them
 * (/dev) or the one open to work on, running (/dev/<id>, DevWorkspace.tsx), with its code in the right panel and its
 * logs in the bottom one. Add, an app's menu and its dialogs are here, so the sidebar, the list and the open app share them.
 * /dev/store is the App Store, laid out as /dev is. The sidebar also goes to Home's places: its apps, the Files app
 * and Trash. While it is put away, a
 * gooey plus beside the assistant has its first rows and Quick open.
 */
export function Dev() {
  const { id: param } = useParams();
  // /dev/store names the store, not an app: a dev app's id starts "dev-".
  const inStore = param === "store";
  const id = inStore ? undefined : param;
  const navigate = useNavigate();
  const [apps, setApps] = useState<DevAppSummary[] | null>(null);
  const [installed, setInstalled] = useState<Set<string>>(new Set());
  /** The apps here by what they are a copy of (a store app's DID). */
  const [copies, setCopies] = useState<Map<string, string>>(new Map());
  /** The Files app here, if it is. */
  const [filesApp, setFilesApp] = useState<string>();
  const store = useStoreAccess();
  const [trash, setTrash] = useState(false);
  const [menu, setMenu] = useState<DevMenu | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<DevAppSummary | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const fail = (e: unknown) => setStatus(e instanceof Error ? e.message : String(e));
  const { launch, openFromStore, opening } = useOpenApp(fail);
  /** Saves the open app's unsaved text now (set by its editor). */
  const flush = useRef<() => Promise<void>>(async () => {});
  const appFile = useAppFilePicker();
  const [app, setApp] = useDevApp(id);
  const logs = useLogs(id);
  /** Counts Reloads: each starts the preview over. */
  const [restart, setRestart] = useState(0);
  // An app is open, or on its way: its panels are there. Not for an address that names no app.
  const working = id !== undefined && app !== null;

  useEffect(() => {
    const refresh = () => listDevApps().then(setApps, (e: Error) => setStatus(e.message));
    void refresh();
    return onDevAppsChanged((c) => {
      if (c.kind !== "file") void refresh();
    });
  }, []);

  useEffect(() => {
    let stale = false;
    const load = () =>
      void listApps().then((list) => {
        if (stale) return;
        setInstalled(new Set(list.map((a) => a.id)));
        setCopies(new Map(list.flatMap((a) => (a.bundleId ? [[a.bundleId, a.id] as const] : []))));
        setFilesApp(list.find((a) => a.bundleId === FILES_APP_DID)?.id);
      }, () => {});
    load();
    const off = onAppsChanged(load);
    return () => {
      stale = true;
      off();
    };
  }, []);

  // What one app said doesn't follow the person to the next.
  useEffect(() => setStatus(null), [param]);

  async function promote(appId: string) {
    setPromoting(appId);
    setStatus("Adding to the home screen…");
    try {
      // The home screen gets what's in the editor, not the last autosave.
      if (appId === id) await flush.current();
      const r = await promoteDevApp(appId);
      setStatus(r.updated ? "Updated on the home screen" : "Added to the home screen");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setPromoting(null);
    }
  }

  /** The Files app, as Home's dock opens it: the one here, or for the App Store's members the store's, which this adds. */
  async function openFiles() {
    if (filesApp) return void launch(filesApp);
    const listed = await loadCatalog().then(storeFilesApp, (e: unknown) => void fail(e));
    if (listed) openFromStore(listed);
  }

  const toggleMenu = (anchor: HTMLElement, what: { kind: "add" } | { kind: "app"; id: string }) =>
    setMenu((current) => (current?.anchor === anchor ? null : { ...what, anchor, side: anchor.closest(".dev-side") !== null }));
  const addMenu = (anchor: HTMLElement) => toggleMenu(anchor, { kind: "add" });
  const appMenu = (appId: string, anchor: HTMLElement) => toggleMenu(anchor, { kind: "app", id: appId });
  const menuApp = menu?.kind === "app" ? apps?.find((a) => a.id === menu.id) : undefined;
  const menuPromoted = menuApp && promotedApp(menuApp, installed);

  return (
    <div className="dev">
      <Panels
        names={{ left: "apps", right: "code", bottom: "logs" }}
        // The code opens wide enough for its files beside the one open, and can be drawn out past the preview.
        sizes={{ left: ["288px", "192px", "400px"], right: ["520px", "280px", "75%"] }}
        defaultOpen={{ right: true }}
        left={
          <DevSide
            apps={apps}
            id={id}
            addAnchor={menu?.kind === "add" && menu.side ? menu.anchor : undefined}
            onAdd={addMenu}
            menuOpen={menu?.kind === "app" && menu.side ? menu.id : undefined}
            onMenu={appMenu}
            onFiles={filesApp || store ? () => void openFiles() : undefined}
            store={store}
            inStore={inStore}
            onTrash={() => setTrash(true)}
          />
        }
        right={working ? <>{app && <DevCode key={app.id} app={app} flush={flush} onApp={setApp} />}</> : undefined}
        bottom={working ? <DevLogs key={id} logs={logs} /> : undefined}
        headers={{
          left: <DevSideTitle />,
          main: app && (
            <DevBar
              app={app}
              promoted={Boolean(promotedApp(app, installed))}
              status={status}
              onReload={() => setRestart((n) => n + 1)}
              onMenu={(anchor) => appMenu(app.id, anchor)}
              menuOpen={menu?.kind === "app" && !menu.side && menu.id === app.id}
            />
          ),
          right: "Code",
          bottom: id && <DevLogsHead appId={id} count={logs.length} />,
        }}
      >
        {inStore ? (
          <DevStore
            copies={copies}
            opening={opening}
            status={status}
            onOpen={(c) => {
              const here = copies.get(c.id);
              if (here) void launch(here);
              else openFromStore(c);
            }}
          />
        ) : id === undefined ? (
          <DevHome
            apps={apps}
            installed={installed}
            status={status}
            onAdd={addMenu}
            addAnchor={menu?.kind === "add" && !menu.side ? menu.anchor : undefined}
            onMenu={appMenu}
            menuOpen={menu?.kind === "app" && !menu.side ? menu.id : undefined}
          />
        ) : app === null ? (
          <div className="dev-missing">
            <h2>This app isn&apos;t here</h2>
            <p>It may have been deleted, or the link may be wrong.</p>
            <Button className="secondary" onClick={() => navigate("/dev")}>
              All apps
            </Button>
          </div>
        ) : (
          app && <DevPreview key={app.id} app={app} restart={restart} />
        )}
        <DevGoo onOpen={() => setMenu(null)} onAdd={addMenu} onFiles={filesApp || store ? () => void openFiles() : undefined} />
      </Panels>
      <DevAsk app={app ? { id: app.id, name: app.name } : undefined} />

      {appFile.input}
      {menu?.kind === "add" && (
        <Menu label="Add" anchor={menu.anchor} align={menu.side ? "start" : "end"} onClose={() => setMenu(null)}>
          <MenuItem icon="pencil-edit-02" onClick={() => setCreating(true)}>Create…</MenuItem>
          <MenuItem icon="file-01" onClick={appFile.pick}>App file…</MenuItem>
          <MenuSeparator />
          <MenuItem icon="git-branch" onClick={() => window.open(AGENTS_DOCS, "_blank", "noopener,noreferrer")}>Build with agents</MenuItem>
        </Menu>
      )}
      {menu?.kind === "app" && menuApp && (
        <Menu label={menuApp.name} anchor={menu.anchor} align="end" onClose={() => setMenu(null)}>
          <MenuItem icon="add-01" disabled={promoting === menuApp.id} onClick={() => void promote(menuApp.id)}>
            {menuPromoted ? "Update home screen app" : "Add to home screen"}
          </MenuItem>
          {menuPromoted && (
            <MenuItem icon="arrow-up-right-01" onClick={() => navigate(`/apps/${menuPromoted}`)}>Open installed</MenuItem>
          )}
          <MenuSeparator />
          <MenuItem icon="delete-02" danger onClick={() => setDeleting(menuApp)}>Delete</MenuItem>
        </Menu>
      )}
      {creating && (
        <Suspense>
          <CreateAppDialog onClose={() => setCreating(false)} onSubmit={async (name, made) => navigate(`/dev/${(await createDevApp(name, "html", made)).id}`)} />
        </Suspense>
      )}
      {trash && <Trash onClose={() => setTrash(false)} onError={fail} />}
      {deleting && (
        <ConfirmDialog
          key={deleting.id}
          title={`Delete ${deleting.name}?`}
          text="This permanently deletes the draft and all its files."
          action="Delete"
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            const gone = deleting.id;
            setDeleting(null);
            void removeDevApp(gone).then(
              () => gone === id && navigate("/dev"),
              (e: Error) => setStatus(e.message),
            );
          }}
        />
      )}
    </div>
  );
}

/** The left panel's header: the way back to every app, and Quick open. On a phone the panel is a sheet, which a pick puts away. */
function DevSideTitle() {
  const { closeSheet } = usePanels();
  return (
    <>
      <Link to="/dev" className="dev-side-title" onClick={closeSheet}>
        Developer
      </Link>
      <Tool
        icon="search-01"
        label="Search"
        className="dev-side-search"
        onClick={() => {
          closeSheet();
          openQuickOpen();
        }}
      />
    </>
  );
}

/** Add, Quick open, Home and Files as a gooey plus beside the assistant, while the sidebar is put away. */
function DevGoo({ onOpen, onAdd, onFiles }: {
  onOpen: () => void;
  onAdd: (anchor: HTMLElement) => void;
  onFiles: (() => void) | undefined;
}) {
  const { isOpen } = usePanels();
  const navigate = useNavigate();
  if (isOpen("left")) return null;
  const actions: GooeyAction[] = [
    { icon: "add-01", label: "Add", onClick: onAdd },
    { icon: "search-01", label: "Search", onClick: openQuickOpen },
    { icon: "grid-view", label: "Apps", onClick: () => navigate("/") },
    ...(onFiles ? [{ icon: "folder-01" as const, label: "Files", onClick: onFiles }] : []),
  ];
  return <GooeyPlus className="dev-goo" label="Developer menu" actions={actions} onOpen={onOpen} />;
}

/** The left panel: Add and Home's places, over the dev apps (Drafts, which folds away), over Resources and Trash. */
function DevSide({ apps, id, addAnchor, onAdd, menuOpen, onMenu, onFiles, store, inStore, onTrash }: {
  apps: DevAppSummary[] | null;
  /** The app that's open. */
  id: string | undefined;
  /** The Add here that has its menu open: the row, or the one beside Drafts. */
  addAnchor: HTMLElement | undefined;
  onAdd: (anchor: HTMLElement) => void;
  /** The app whose menu is open from its row. */
  menuOpen: string | undefined;
  onMenu: (id: string, anchor: HTMLElement) => void;
  /** Opens the Files app, when there is one to open. */
  onFiles: (() => void) | undefined;
  /** Whether the person has the App Store. */
  store: boolean;
  /** The store is what's open. */
  inStore: boolean;
  onTrash: () => void;
}) {
  const { closeSheet } = usePanels();
  const [drafts, setDrafts] = useState(true);
  const addRow = useRef<HTMLButtonElement>(null);
  /** On a phone the panel is a sheet, which a pick puts away. */
  const pick = (go: () => void) => () => {
    closeSheet();
    go();
  };
  return (
    <div className="dev-side">
      <div className="dev-side-nav">
        <button ref={addRow} type="button" className="dev-side-row" aria-haspopup="menu" aria-expanded={addAnchor !== undefined && addAnchor === addRow.current} onClick={(e) => onAdd(e.currentTarget)}>
          <Icon name="add-01" />
          Add
        </button>
        <Link to="/" className="dev-side-row">
          <Icon name="grid-view" />
          Apps
        </Link>
        {onFiles && (
          <button type="button" className="dev-side-row" onClick={pick(onFiles)}>
            <Icon name="folder-01" />
            Files
          </button>
        )}
        {store && (
          <Link to="/dev/store" className="dev-side-row" aria-current={inStore ? "page" : undefined} onClick={closeSheet}>
            <Icon name="store-01" />
            Store
          </Link>
        )}
      </div>
      <nav className="dev-side-list" aria-label="Dev apps">
        <div className="dev-side-head">
          <button type="button" className="dev-side-fold" aria-expanded={drafts} onClick={() => setDrafts(!drafts)}>
            Drafts
            <Icon name="arrow-right-01" size={14} />
          </button>
          <Tool
            icon="add-01"
            label="Add"
            aria-haspopup="menu"
            aria-expanded={addAnchor !== undefined && addAnchor !== addRow.current}
            onClick={(e) => onAdd(e.currentTarget)}
          />
        </div>
        {drafts && apps?.map((a) => (
          <div key={a.id} className="dev-side-item">
            <Link to={`/dev/${a.id}`} className="dev-side-row" aria-current={a.id === id ? "page" : undefined} onClick={closeSheet}>
              <AppIcon name={a.name} icon={a.icon} appKey={a.id} />
              <span>{a.name}</span>
            </Link>
            <IconButton
              size="sm"
              icon="more-horizontal"
              label={`More for ${a.name}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen === a.id}
              onClick={(e) => onMenu(a.id, e.currentTarget)}
            />
          </div>
        ))}
        {drafts && apps?.length === 0 && <p>No apps yet.</p>}
      </nav>
      <div className="dev-side-nav">
        <a className="dev-side-row" href={EXAMPLES_APP} target="_blank" rel="noopener noreferrer" onClick={closeSheet}>
          <Icon name="book-open-01" />
          Resources
        </a>
        <button type="button" className="dev-side-row" onClick={pick(onTrash)}>
          <Icon name="delete-02" />
          Trash
        </button>
      </div>
    </div>
  );
}

/** Developer's cards as a grid or as list rows: kept on this device, as Home keeps its own. */
type View = "grid" | "list";
const VIEW_KEY = "appos:dev-view";
function useView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  return [
    view,
    (next) => {
      setView(next);
      try {
        localStorage.setItem(VIEW_KEY, next);
      } catch {
        // Kept for this visit only.
      }
    },
  ];
}

/**
 * A page's two filters, as Home's Filter has its own: one way a thing can be, and the other. With one chosen only
 * those show; with both or neither, everything does.
 */
type Sides = ReadonlySet<boolean>;
const passes = (on: Sides, is: boolean) => on.size !== 1 || on.has(is);

/**
 * A page's top in Developer: its title over a line about it, with a search over what it lists, Filter, the grid and
 * list switch, and its own buttons beside them.
 */
function DevHead({ title, lede, search, query, onQuery, sides, on, onSides, view, onView, children }: {
  title: string;
  lede: string;
  /** What the search field is called. */
  search: string;
  query: string;
  onQuery: (query: string) => void;
  /** What Filter calls the things that are, and the things that aren't. */
  sides: readonly [is: string, not: string];
  on: Sides;
  onSides: (on: Sides) => void;
  view: View;
  onView: (view: View) => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<HTMLElement | null>(null);
  const chosen = [true, false].filter((side) => on.has(side)).map((side) => sides[side ? 0 : 1]);
  return (
    <header className="dev-head">
      <div className="dev-head-text">
        <h2>{title}</h2>
        <p>{lede}</p>
      </div>
      <div className="dev-head-tools">
        <label className="home-search">
          <Icon name="search-01" />
          <input ref={input} type="text" placeholder={search} aria-label={search} value={query} onChange={(e) => onQuery(e.target.value)} />
          <IconButton
            size="sm"
            icon="cancel-01"
            className="home-search-clear"
            label="Clear search"
            data-shown={query ? "" : undefined}
            tabIndex={query ? 0 : -1}
            aria-hidden={!query}
            onClick={() => {
              onQuery("");
              input.current?.focus();
            }}
          />
        </label>
        <IconButton
          icon="filter-horizontal"
          data-badge={on.size > 0 ? "on" : "off"}
          label={chosen.length === 0 ? "Filter apps" : `Filter apps: ${chosen.join(", ")}`}
          data-tip="Filter"
          aria-haspopup="menu"
          aria-expanded={filter !== null}
          onClick={(e) => setFilter(filter ? null : e.currentTarget)}
        />
        <IconButton
          label={view === "grid" ? "Show apps as a list" : "Show apps as a grid"}
          data-tip={view === "grid" ? "List view" : "Grid view"}
          onClick={() => onView(view === "grid" ? "list" : "grid")}
        >
          <IconSwap name={view === "grid" ? "left-to-right-list-bullet" : "grid-view"} size={18} />
        </IconButton>
        {children}
      </div>
      {filter && (
        <Menu label="Filter apps" anchor={filter} align="end" onClose={() => setFilter(null)}>
          {[true, false].map((side) => (
            <MenuItem
              key={String(side)}
              checked={on.has(side)}
              keepOpen
              onClick={() => onSides(new Set(on.has(side) ? [...on].filter((o) => o !== side) : [...on, side]))}
            >
              {sides[side ? 0 : 1]}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem disabled={on.size === 0} keepOpen onClick={() => onSides(new Set())}>Reset</MenuItem>
        </Menu>
      )}
    </header>
  );
}

/**
 * /dev/store: the App Store's apps as cards, as /dev has the drafts, with a search over them. One opens as Home's
 * Store tab opens it: the copy here, or added by its first open. Files is left out, as there: it has its own row.
 */
function DevStore({ copies, opening, status, onOpen }: {
  /** The apps here by the store app they are a copy of. */
  copies: Map<string, string>;
  /** The store apps being added now. */
  opening: string[];
  status: string | null;
  onOpen: (app: CatalogApp) => void;
}) {
  const [catalog, setCatalog] = useState<CatalogApp[] | Error>();
  const [reread, setReread] = useState(0);
  const [query, setQuery] = useState("");
  const [on, setOn] = useState<Sides>(new Set());
  const [view, setView] = useView();
  useEffect(() => {
    let stale = false;
    void loadCatalog().then(
      (list) => !stale && setCatalog(list),
      (e: Error) => !stale && setCatalog(e),
    );
    return () => {
      stale = true;
    };
  }, [reread]);
  const wanted = query.trim().toLowerCase();
  const listed = Array.isArray(catalog) ? catalog.filter((c) => c.id !== FILES_APP_DID) : undefined;
  const shown = listed?.filter((c) => `${c.name} ${c.description}`.toLowerCase().includes(wanted) && passes(on, copies.has(c.id)));

  return (
    <div className="dev-home">
      <div className="dev-home-column">
        <DevHead title="Store" lede="Apps published for appOS. Open one to add it to yours." search="Search the store" query={query} onQuery={setQuery} sides={["Added", "Not added"]} on={on} onSides={setOn} view={view} onView={setView} />
        {status && <p className="dev-home-status" role="status">{status}</p>}
        {catalog instanceof Error && (
          <p className="dev-home-none" role="alert">
            {catalog.message}{" "}
            <Button className="secondary" onClick={() => (setCatalog(undefined), setReread((n) => n + 1))}>
              Try again
            </Button>
          </p>
        )}
        {shown && shown.length > 0 && (
          <section className="dev-group" aria-label="Apps">
            <h3>Apps</h3>
            <ul className="dev-cards" data-view={view}>
              {shown.map((c) => (
                <li key={c.id} className="dev-card">
                  <button type="button" className="dev-card-open" disabled={opening.includes(c.id)} onClick={() => onOpen(c)}>
                    <AppIcon name={c.name} icon={c.icon} appKey={c.id} />
                    <span className="dev-card-text">
                      <span className="dev-card-title">{c.name}</span>
                      <span className="dev-card-desc">
                        {opening.includes(c.id) ? "Opening…" : `${copies.has(c.id) ? "Added · " : ""}${c.needs ? `${c.description} Needs ${c.needs}.` : c.description}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {shown?.length === 0 && <p className="dev-home-none">{listed?.length ? "No apps match." : "No apps in the store yet."}</p>}
      </div>
    </div>
  );
}

/** /dev: every dev app as a card, under its title, with a search over them and Add beside it. */
function DevHome({ apps, installed, status, onAdd, addAnchor, onMenu, menuOpen }: {
  apps: DevAppSummary[] | null;
  installed: Set<string>;
  status: string | null;
  onAdd: (anchor: HTMLElement) => void;
  /** The Add button here that has its menu open. */
  addAnchor: HTMLElement | undefined;
  onMenu: (id: string, anchor: HTMLElement) => void;
  /** The app whose menu is open from its card. */
  menuOpen: string | undefined;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [on, setOn] = useState<Sides>(new Set());
  const [view, setView] = useView();
  const emptyAdd = useRef<HTMLButtonElement>(null);
  const wanted = query.trim().toLowerCase();
  // The newest work first.
  const shown = apps?.filter((a) => a.name.toLowerCase().includes(wanted) && passes(on, Boolean(promotedApp(a, installed)))).sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="dev-home">
      <div className="dev-home-column">
        <DevHead title="Developer" lede="Make apps and run them, each in its own sandbox." search="Search apps" query={query} onQuery={setQuery} sides={["On the home screen", "Not on the home screen"]} on={on} onSides={setOn} view={view} onView={setView}>
          <Button icon="add-01" className="dev-add" aria-haspopup="menu" aria-expanded={addAnchor !== undefined && addAnchor !== emptyAdd.current} onClick={(e) => onAdd(e.currentTarget)}>
            Add
            <Icon name="arrow-down-01" size={12} />
          </Button>
        </DevHead>
        {status && <p className="dev-home-status" role="status">{status}</p>}

        {shown && shown.length > 0 && (
          <section className="dev-group" aria-label="Drafts">
            <h3>Drafts</h3>
            <ul className="dev-cards" data-view={view}>
              {shown.map((a) => (
                <li key={a.id} className="dev-card">
                  <button type="button" className="dev-card-open" onClick={() => navigate(`/dev/${a.id}`)}>
                    <AppIcon name={a.name} icon={a.icon} appKey={a.id} />
                    <span className="dev-card-text">
                      <span className="dev-card-title">{a.name}</span>
                      <span className="dev-card-desc">
                        {promotedApp(a, installed) ? "On the home screen · " : ""}Edited {ago(a.updatedAt)}
                      </span>
                    </span>
                  </button>
                  <IconButton
                    size="sm"
                    icon="more-horizontal"
                    label={`More for ${a.name}`}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen === a.id}
                    onClick={(e) => onMenu(a.id, e.currentTarget)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {apps?.length === 0 ? (
          <AppsEmpty
            title="No apps yet"
            actions={
              <>
                <Button ref={emptyAdd} icon="add-01" className="dev-add" aria-haspopup="menu" aria-expanded={addAnchor !== undefined && addAnchor === emptyAdd.current} onClick={(e) => onAdd(e.currentTarget)}>
                  Add
                  <Icon name="arrow-down-01" size={14} />
                </Button>
                <Button className="secondary" onClick={() => window.open(AGENTS_DOCS, "_blank", "noopener,noreferrer")}>
                  Build with agents
                </Button>
              </>
            }
          >
            Create one, drop an app file here, or have an agent build one.
          </AppsEmpty>
        ) : (
          shown?.length === 0 && <p className="dev-home-none">No apps match.</p>
        )}
      </div>
    </div>
  );
}
