import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { Button, IconButton, ghostButton } from "../components/Button";
import { IconSwap } from "../components/Icon";
import { AppList, AppsSkeleton, type AppsItem } from "../components/HomeSheets";
import { Panels, usePanels } from "../components/Panels";
import { toggleChat } from "../components/Sidebar";
import { Skeleton, SkeletonReveal } from "../components/SkeletonReveal";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { loadCatalog, storeTools, type CatalogApp } from "../lib/catalog";
import { useAccount } from "../lib/cloud";
import { getSalt } from "../lib/origins";
import { openSettings } from "../lib/sandbox";
import type { McpTool } from "../lib/swbn/mcp-listing";
import { setTabInfo } from "../lib/tabs";
import { BUILTIN_APPS } from "../lib/tab-ids";
import { useOpenApp, type StoreItem } from "../lib/use-open-app";

/** The shelves, in order: System first, then as the explore page has them (explore/Apps.tsx): an app's `category` in the catalog, and the shelf's name. An app with another category is on the last. */
const SHELVES: [key: string, label: string][] = [["system", "System"], ["create", "Create"], ["voice", "Voice"], ["accounts", "Personal"], ["agents", "Agents"], ["developer", "Developer"], ["other", "Other"]];
const shelfOf = (category?: string) => (SHELVES.some(([key]) => key === category) ? category! : "other");

/** A picture of an app's own page, where the explore page has one (explore/AppDetails.tsx), by its name in lower case with dashes. */
const PREVIEWS = import.meta.glob<string>("../../explore/previews/*.jpg", { eager: true, import: "default" });
const preview = (name: string) => PREVIEWS[`../../explore/previews/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.jpg`];

/** The System shelf's order: Alto's own first, then the store's other system apps as the catalog has them. */
const SYSTEM_FIRST = ["Files", "Browse", "Settings", "Assistant", "Agents"];
const systemRank = (name: string) => (SYSTEM_FIRST.indexOf(name) + 1 || SYSTEM_FIRST.length + 1);

/** A card on a shelf: a store app, or a part of Alto itself (Settings, the assistant, Agents), which is always here and only opens. */
type StoreApp = AppsItem & { shelf: string; publisher: string; about: string; needs?: string; /** The store's entry: none for a part of Alto. */ app?: CatalogApp };

/** The store's apps under their shelves. A press on one shows its details in the panel beside them. */
function Shelves({ items, shown, onPick }: { items: StoreApp[]; shown?: string; onPick: (id: string) => void }) {
  const { isOpen, toggle } = usePanels();
  const open = isOpen("right");
  return SHELVES.map(([key, label]) => [label, items.filter((a) => a.shelf === key).sort((a, b) => (key === "system" ? systemRank(a.name) - systemRank(b.name) : 0))] as const)
    .filter(([, shelf]) => shelf.length)
    .map(([label, shelf]) => (
      <section key={label} className="store-shelf">
        <h2>{label}</h2>
        <AppList label={label} items={shelf.map((a) => ({ ...a, selected: open && a.key === shown, details: () => (onPick(a.key), open || toggle("right")) }))} />
      </section>
    ));
}

/** Shows and hides the details panel, in the bar with Search and Reload: filled while the panel is open. */
function DetailsToggle() {
  const { isOpen, toggle } = usePanels();
  const open = isOpen("right");
  const label = open ? "Hide details" : "Show details";
  return (
    <IconButton label={label} tip={label} shortcut="mod+i" aria-expanded={open} onClick={() => toggle("right")}>
      <IconSwap name={open ? "sidebar-right" : "layout-align-right"} />
    </IconButton>
  );
}

/** Each app's tools as they were read, by its DID, so its details open again without another read. */
const TOOLS = new Map<string, Promise<McpTool[] | null>>();

/** The tools the app's files serve agents (its build's listing, storeTools): each one's name and what it does. */
function Tools({ app }: { app: CatalogApp }) {
  /** Undefined until read; null when the build lists none or can't be read. */
  const [tools, setTools] = useState<{ id: string; tools: McpTool[] | null }>();
  useEffect(() => {
    let gone = false;
    const read = TOOLS.get(app.id) ?? storeTools(app).catch(() => null);
    TOOLS.set(app.id, read);
    void read.then((list) => !gone && setTools({ id: app.id, tools: list }));
    return () => {
      gone = true;
    };
  }, [app]);
  const list = tools?.id === app.id ? tools.tools : undefined;
  return (
    <section className="store-tools">
      <h3>Tools</h3>
      <SkeletonReveal
        loading={list === undefined}
        skeleton={
          <span className="skeleton-lines">
            <Skeleton width={96} />
            <Skeleton width={220} />
          </span>
        }
      >
        {list?.length ? (
          <ul>
            {list.map((t) => (
              <li key={t.name}>
                <code>{t.name}</code>
                {t.description && <span>{t.description}</span>}
              </li>
            ))}
          </ul>
        ) : (
          list !== undefined && <p>None listed in this build.</p>
        )}
      </SkeletonReveal>
    </section>
  );
}

/** One app's details, as the explore page's (explore/AppDetails.tsx): what it is, who it is by, its button, a picture of it, what to know, and its tools for agents. */
function Details({ item }: { item: StoreApp }) {
  const picture = preview(item.name);
  return (
    <article className="store-details">
      <header>
        <AppIcon name={item.name} icon={item.icon} appKey={item.appKey} />
        <div>
          <h2>{item.name}</h2>
          <p>By {item.publisher}</p>
        </div>
        <Button onClick={item.open}>{item.added ? "Open" : "Add"}</Button>
      </header>
      <p>{item.about}</p>
      {picture && <img src={picture} alt="" width={800} height={500} />}
      <dl>
        <div>
          <dt>Developer</dt>
          <dd>{item.publisher}</dd>
        </div>
        <div>
          <dt>Category</dt>
          <dd>{SHELVES.find(([key]) => key === item.shelf)![1]}</dd>
        </div>
        {item.needs && (
          <div>
            <dt>Needs</dt>
            <dd>{item.needs.charAt(0).toUpperCase() + item.needs.slice(1)}</dd>
          </div>
        )}
        <div>
          <dt>In your apps</dt>
          <dd>{item.added ? "Yes" : "Not yet"}</dd>
        </div>
      </dl>
      {item.app && <Tools app={item.app} />}
    </article>
  );
}

/**
 * The built-in App Store, an app of the shell's own in a tab (/apps/store), for the store's members
 * (workers/dashboard/store.ts): the store's apps by shelf, each a card with Open once it is in your apps and Add until
 * then. One opens its copy here, and is added first when there is none (useOpenApp's storeList). A press on a card
 * shows the app's details in a panel at the right (Panels), a sheet on a phone.
 */
export function StorePane({ id, active, side }: { id: string; active: boolean; side?: boolean }) {
  /** The store's catalog, or why it didn't load; a count that reads it again. */
  const [catalog, setCatalog] = useState<CatalogApp[] | Error>();
  const [reread, setReread] = useState(0);
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** What the list is narrowed to, and whether its field is open in the bar. */
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  /** The app whose details the panel shows: the last one pressed, so it stays drawn while the panel closes. */
  const [shown, setShown] = useState<string>();
  const navigate = useNavigate();
  const signedIn = useAccount().status === "signed-in";
  const { opening, storeList } = useOpenApp((e) => setError(e instanceof Error ? e.message : String(e)));

  // The field takes the typing once it is open: it is inert until then.
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);

  useEffect(() => setTabInfo(id, { ...BUILTIN_APPS.store, title: "App Store\nApps to add to your home screen" }), [id]);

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

  // Recover this install's salt while the person browses. Only an open contacts an app's origin.
  useEffect(() => {
    if (active && Array.isArray(catalog) && catalog.length && navigator.onLine) void getSalt().catch(() => {});
  }, [active, catalog]);

  useEffect(() => {
    let stale = false;
    const refresh = () => void listApps().then((list) => !stale && setApps(list), () => {});
    refresh();
    const off = onAppsChanged(refresh);
    return () => {
      stale = true;
      off();
    };
  }, []);

  const toItem = ({ app: c, added, description, open }: StoreItem): StoreApp => ({
    app: c,
    shelf: shelfOf(c.category),
    publisher: c.publisher,
    about: c.description,
    needs: c.needs,
    key: c.id,
    appKey: c.id,
    name: c.name,
    icon: c.icon,
    status: opening.includes(c.id) ? "Opening…" : undefined,
    added,
    description,
    open,
  });
  // Alto's own, on the System shelf beside the store's: always here, so each only opens. Agents is the cloud's: only signed in.
  const own = (key: string, name: string, icon: string, about: string, open: () => void, needs?: string): StoreApp => ({ shelf: "system", publisher: "Alto", key, appKey: key, name, icon, description: about, about, needs, added: true, open });
  const builtin = [
    own("settings", "Settings", "/icons/settings.svg", "AI and voice, app permissions, your account and how Alto looks.", () => openSettings()),
    own("assistant", "Assistant", "/icons/icon.svg", "Chat with Alto, in a panel beside what you have open.", toggleChat),
    ...(signedIn ? [own("agents", "Agents", "/icons/agents.svg", "Your coding agents' sessions in the cloud.", () => navigate("/agents"), "sign-in")] : []),
  ];
  const list = (needle: string) => {
    const { items, empty } = storeList(Array.isArray(catalog) ? catalog : [], apps, needle, true);
    return { items: [...items.map(toItem), ...builtin.filter((a) => a.name.toLowerCase().includes(needle.trim().toLowerCase()))], empty };
  };
  const listed = list(query);
  const items = listed.items;
  const all = query ? list("").items : items;

  // From the whole catalog, so a search that hides its card leaves the panel as it is.
  const detailed = all.find((a) => a.key === shown);

  return (
    <div className={`app-pane store-pane${active ? " active" : ""}${side ? " side" : ""}`} data-app-id={id} inert={!active}>
      <Panels right={detailed ? <Details item={detailed} /> : null} names={{ right: "details" }} sizes={{ right: ["22rem", "18rem", "32rem"] }}>
      {/* The bar: the kit's pills, floating over the column that scrolls under them. */}
      <header className="store-bar">
        <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none">
          <IconButton
            label="Search"
            tip="Search"
            icon="search-01"
            aria-expanded={searching}
            onClick={() => (setSearching(!searching), setQuery(""))}
          />
          <input
            ref={field}
            className={searching ? "store-search open" : "store-search"}
            type="search"
            placeholder="Search apps"
            aria-label="Search apps"
            inert={!searching}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setSearching(false), setQuery(""))}
          />
          <IconButton label="Reload" tip="Reload" icon="refresh" onClick={() => (setCatalog(undefined), setReread((n) => n + 1))} />
          {detailed && <DetailsToggle />}
        </div>
      </header>
      <div className="store">
        <h1>App Store</h1>
        {error && (
          <p className="error [.popover.tab-tools_&]:m-1 [.popover.tab-tools_&]:rounded-sm [.popover.tab-tools_&]:text-danger [.popover.tab-tools_&]:bg-danger-soft text-danger mt-3 mx-0 mb-0 [.home-invited_&]:basis-full [.home-invited_&]:mt-0 [.home-invited_&]:mx-3 [.home-invited_&]:mb-2 [.home-invited_&]:text-ui" role="alert">
            {error}
          </p>
        )}
        {catalog instanceof Error ? (
          <p className="store-empty" role="alert">
            {catalog.message}{" "}
            <button type="button" className={ghostButton} onClick={() => (setCatalog(undefined), setReread((n) => n + 1))}>
              Try again
            </button>
          </p>
        ) : (
          <SkeletonReveal loading={!catalog} skeleton={<AppsSkeleton view="list" />}>
            {catalog && (items.length ? <Shelves items={items} shown={shown} onPick={setShown} /> : <p className="store-empty">{listed.empty}</p>)}
          </SkeletonReveal>
        )}
      </div>
      </Panels>
    </div>
  );
}
