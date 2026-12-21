import { Suspense, createElement, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AssistantRuntimeProvider, ThreadListItemPrimitive, ThreadListPrimitive, useAuiState } from "@assistant-ui/react";
import { ago } from "alto-ui/ago";
import { AppIcon } from "../components/AppIcon";
import { AppsEmpty } from "../components/AppsEmpty";
import { Button, IconButton } from "../components/Button";
import { useAppFilePicker } from "../components/DropToInstall";
import { GooeyPlus, type GooeyAction } from "../components/GooeyPlus";
import { ConfirmDialog, Trash } from "../components/HomeSheets";
import { Icon } from "../components/Icon";
import { Menu, MenuItem, MenuSeparator, MenuSub } from "../components/Menu";
import { Panels, usePanels } from "../components/Panels";
import { downloadApp, getApp, listApps, onAppsChanged, type AppSummary, type InstalledApp } from "../lib/apps";
import { loadCatalog, loadUnpublished, storeApp, storeBuild, useStoreAccess, type CatalogApp } from "../lib/catalog";
import { createDevApp, forkToDraft, removeDevApp, zipToDraft } from "../lib/dev-apps";
import { listDevApps, onDevAppsChanged, promotedApp, type DevAppSummary } from "../lib/dev-store";
import { loadFileTree, newFile, openHomeFile, type HomeFile } from "../lib/files";
import type { LiveFile } from "../lib/live-files";
import { appBytes } from "../lib/hosted";
import { listRepoApps, runRepoApp, type RepoApp } from "../lib/repo-apps";
import { openQuickOpen } from "../lib/sandbox";
import { useOpenApp, type StoreItem } from "../lib/use-open-app";
import type { DevApp } from "../lib/dev-store";
import { isStarter } from "../lib/starter";
import { PageSkeleton, SkeletonReveal } from "../components/SkeletonReveal";
import { promoteDevApp } from "../lib/tools";
import { useKept } from "../lib/use-kept";
import { AGENTS_DOCS, EXAMPLES_APP } from "../name";
import { SKILLS, type Skill } from "../lib/dev-skills";
import { DevAsk, threadSlug, useChatAddress, useDevAssistant } from "./DevAsk";
import { DevChat } from "./DevChat";
import { AppBar, AppCode, AppPreview, DevBar, DevCode, DevLogs, DevLogsHead, DevPreview, Tool, useDevApp, useLogs } from "./DevWorkspace";

/** A menu under the button that opened it: Add's, the Chat page's Add tab's, a dev app's, an installed app's or a store app's. `side`: opened from the sidebar, not the page. */
type DevMenu = { anchor: HTMLElement; side: boolean } & ({ kind: "add" } | { kind: "tabs" } | { kind: "app"; id: string } | { kind: "home"; id: string } | { kind: "store"; app: CatalogApp });

const AppInfo = lazy(() => import("../components/AppInfo").then((m) => ({ default: m.AppInfo })));
const CreateAppDialog = lazy(() => import("../components/CreateAppDialog"));
const AppFileDialog = lazy(() => import("../components/AppFileDialog"));

/**
 * Developer, in panels (components/Panels.tsx): the dev apps in the left one, and in the main one either all of them
 * (/dev) or the one open to work on, running (/dev/<id>, DevWorkspace.tsx), with its code in the right panel and its
 * logs in the bottom one. Add, an app's menu and its dialogs are here, so the sidebar, the list and the open app share them.
 * /dev/chat is a conversation with the assistant as a page (DevChat.tsx), and /dev/chat/<thread> one already begun,
 * with the app it is about running in the right panel, where Add tab puts a Code toggle in the panel's header to see
 * its code instead: the sidebar's Chat starts one, and its Chats lists them all.
 * /dev/connectors is what the assistant works with (its skills), laid out as /dev is. The person's apps, their files
 * and the store are lists under the Chat page's plus. An
 * installed app opens as a dev app does (/dev/<its id>), to look at: itself running, beside the files of its build,
 * read-only. The sidebar also goes to Trash. While it is put away, a
 * gooey plus beside the assistant has its first rows and Quick open.
 */
export function Dev() {
  const { id: param, thread } = useParams();
  // /dev/chat and /dev/connectors name a page, not an app: a dev app's id starts "dev-", and any other id is an
  // installed app's. /dev/store, /dev/apps and /dev/files were pages once: what they listed is under Chat's plus.
  const inChat = param === "chat";
  const inConnectors = param === "connectors";
  const gone = param === "store" || param === "apps" || param === "files";
  const id = inChat || inConnectors || gone ? undefined : param;
  /** The skill a press on its card opened, in the right panel of Connectors. */
  const [skillName, setSkillName] = useState<string>();
  const skill = inConnectors ? SKILLS.find((s) => s.name === skillName) : undefined;
  const homeId = id && !id.startsWith("dev-") ? id : undefined;
  const navigate = useNavigate();
  useEffect(() => {
    if (gone) navigate("/dev/chat", { replace: true });
  }, [gone]);
  const [apps, setApps] = useState<DevAppSummary[] | null>(null);
  const [installed, setInstalled] = useState<Set<string>>(new Set());
  /** The apps here, with what each is a copy of (a store app's DID). */
  const [homeApps, setHomeApps] = useState<AppSummary[]>([]);
  /** App info, open on an app here, with its files. */
  const [info, setInfo] = useState<{ id: string; files: HomeFile[] } | null>(null);
  /** A question a store app's menu asks before it acts. */
  const store = useStoreAccess();
  /** The repository's apps the store doesn't list yet: for members, as the store is. */
  const [unpublished, setUnpublished] = useState<CatalogApp[]>([]);
  /** The repository's apps, on the dev server: undefined anywhere else, and until they load. */
  const [repo, setRepo] = useState<RepoApp[]>();
  useEffect(() => {
    if (import.meta.env.DEV) void listRepoApps().then(setRepo, fail);
  }, []);
  /** The store's apps, for their logos and Chat's Store: undefined while they load, an Error when they couldn't. */
  const [catalog, setCatalog] = useState<CatalogApp[] | Error>();
  /** Counts Chat's Store's Try again: each loads the catalog again. */
  const [catalogTry, setCatalogTry] = useState(0);
  const [trash, setTrash] = useState(false);
  const [menu, setMenu] = useState<DevMenu | null>(null);
  const [creating, setCreating] = useState(false);
  /** Add's "Zip file…", open. */
  const [zipping, setZipping] = useState(false);
  const [deleting, setDeleting] = useState<DevAppSummary | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const fail = (e: unknown) => setStatus(e instanceof Error ? e.message : String(e));
  const { go, goFromHere, launch, opening, storeList } = useOpenApp(fail);
  /** Saves the open app's unsaved text now (set by its editor). */
  const flush = useRef<() => Promise<void>>(async () => {});
  const appFile = useAppFilePicker();
  const assistant = useDevAssistant(inChat);
  useChatAddress(assistant.runtime, inChat, inChat ? thread : undefined);
  /** The Chat page's right panel has a Code toggle in its header (kept on this device), and whether it is pressed. */
  const [chatCode, setChatCode] = useKept("alto:dev-chat-code", false);
  const [codeShown, setCodeShown] = useState(false);
  const showCode = chatCode && codeShown;
  // The dev app on screen: the one the address names, or on the Chat page the one its thread is about.
  const [app, setApp] = useDevApp(inChat ? assistant.appId : homeId ? undefined : id);
  assistant.open.current = app ? { id: app.id, name: app.name } : undefined;
  /** The installed app that's open, whole: undefined while it loads, null when there is none. */
  const [homeApp, setHomeApp] = useState<{ id: string; app: InstalledApp | null }>();
  const home = homeApp?.id === homeId ? homeApp?.app : undefined;
  /** The file the open installed app's preview runs on, picked on its start page: none, and a file-based app shows that page. */
  const [pickedFile, setHomeFile] = useState<{ app: string; file: LiveFile }>();
  const homeFile = pickedFile && pickedFile.app === homeId ? pickedFile.file : undefined;
  const logs = useLogs(id);
  /** Counts Reloads: each starts the preview over. */
  const [restart, setRestart] = useState(0);
  // An app is open, or on its way: its panels are there. Not for an address that names no app.
  const working = id !== undefined && (homeId ? home : app) !== null;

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
        setHomeApps(list);
      }, () => {});
    load();
    const off = onAppsChanged(load);
    return () => {
      stale = true;
      off();
    };
  }, []);

  useEffect(() => {
    if (!homeId) return;
    let stale = false;
    const load = () => void getApp(homeId).then((found) => !stale && setHomeApp({ id: homeId, app: found ?? null }), () => {});
    load();
    // An update is another build: its preview and its code follow it.
    const off = onAppsChanged(load);
    return () => {
      stale = true;
      off();
    };
  }, [homeId]);

  useEffect(() => {
    let stale = false;
    if (store) void loadUnpublished().then((list) => !stale && setUnpublished(list), () => {});
    else setUnpublished([]);
    return () => {
      stale = true;
    };
  }, [store]);

  useEffect(() => {
    let stale = false;
    setCatalog(undefined);
    if (store) void loadCatalog().then((list) => !stale && setCatalog(list), (e: unknown) => !stale && setCatalog(e instanceof Error ? e : new Error(String(e))));
    return () => {
      stale = true;
    };
  }, [store, catalogTry]);

  // An app here shows its logo as the store has it now, not the one inside the build it runs,
  // which may be an older drawing. An app the store doesn't have keeps its own.
  const logos = new Map([...(Array.isArray(catalog) ? catalog : []), ...unpublished].flatMap((c) => (c.icon ? [[c.id, c.icon] as const] : [])));
  const shownApps = homeApps.map((a) => ({ ...a, icon: logos.get(a.bundleId) ?? a.icon }));

  // What one app said doesn't follow the person to the next.
  useEffect(() => setStatus(null), [param]);

  async function promote(appId: string) {
    setPromoting(appId);
    setStatus("Adding to the home screen…");
    try {
      // The home screen gets what's in the editor, not the last autosave.
      if (appId === app?.id) await flush.current();
      const r = await promoteDevApp(appId);
      setStatus(r.updated ? "Updated on the home screen" : "Added to the home screen");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setPromoting(null);
    }
  }

  /**
   * A store app's menu acts on the copy here, as Home's menu does; one that isn't here yet is added first, as opening
   * it would. `then` gets the copy.
   */
  function onCopy(c: CatalogApp, doing: string, then: (app: AppSummary) => Promise<unknown> | void) {
    const copy = homeApps.find((a) => a.bundleId === c.id);
    if (!copy) setStatus(`Adding ${c.name}…`);
    void (copy ? Promise.resolve(copy) : storeApp(c))
      .then(async (app) => {
        await then(app);
        setStatus((s) => (s === `Adding ${c.name}…` ? null : s));
      })
      .catch((e: unknown) => setStatus(`Could not ${doing} ${c.name}: ${e instanceof Error ? e.message : String(e)}`));
  }
  const makeNew = async (appId: string) => {
    const app = await getApp(appId);
    if (!app) throw new Error("The app is no longer here.");
    return newFile(app);
  };
  const storeNew = (c: CatalogApp) => {
    const open = goFromHere();
    onCopy(c, "make a file in", (app) => makeNew(app.id).then(open));
  };
  const storeInfo = (c: CatalogApp) =>
    onCopy(c, "show", async (app) => {
      const { files } = await loadFileTree();
      setInfo({ id: app.id, files: files.filter((f) => f.app.id === app.id) });
    });
  /**
   * A press on a repository app in the sidebar: the dev server runs it from its source with `alto dev` (and builds it
   * again on every change to its folder), and its dev link opens (pages/DevRun.tsx).
   */
  const repoOpen = (app: RepoApp) => {
    const at = window.location.href;
    setStatus(`Building ${app.name} from the repository…`);
    void runRepoApp(app.dir).then(
      (link) => {
        setStatus((s) => (s === `Building ${app.name} from the repository…` ? null : s));
        if (window.location.href === at) navigate(link);
      },
      (e: unknown) => setStatus(`Could not run ${app.name}: ${e instanceof Error ? e.message : String(e)}`),
    );
  };
  const storeDownload = (c: CatalogApp) => onCopy(c, "save", (app) => downloadApp(app.id));
  /**
   * Fork, in Developer: the app's newest build becomes a draft (forkToDraft), opened to edit unless the person went
   * elsewhere meanwhile. Nothing is added to Home, and the store's app stays as it is.
   */
  const forkInto = (name: string, build: () => Promise<Parameters<typeof forkToDraft>>) => {
    const at = window.location.href;
    setStatus(`Forking ${name}…`);
    void build()
      .then((from) => forkToDraft(...from))
      .then(
        (draft) => (window.location.href === at ? navigate(`/dev/${draft.id}`) : setStatus(`Forked ${name} into Drafts`)),
        (e: unknown) => setStatus(`Could not fork ${name}: ${e instanceof Error ? e.message : String(e)}`),
      );
  };
  const storeFork = (c: CatalogApp) =>
    forkInto(c.name, async () => {
      const { bytes, version, build } = await storeBuild(c);
      return [bytes, { did: c.id, name: c.name, version, build }];
    });
  /** The same for an app here: the build it runs becomes the draft. */
  const homeFork = (a: AppSummary) =>
    forkInto(a.name, async () => {
      const whole = await getApp(a.id);
      if (!whole) throw new Error("The app is no longer here.");
      return [await appBytes(whole), { did: a.bundleId, name: a.name, version: a.version, build: a.build }];
    });
  const homeInfo = (a: AppSummary) =>
    void loadFileTree().then(({ files }) => setInfo({ id: a.id, files: files.filter((f) => f.app.id === a.id) }), fail);
  const infoApp = info && homeApps.find((a) => a.id === info.id);

  const toggleMenu = (anchor: HTMLElement, what: { kind: "add" } | { kind: "tabs" } | { kind: "app"; id: string } | { kind: "home"; id: string } | { kind: "store"; app: CatalogApp }) =>
    setMenu((current) => (current?.anchor === anchor ? null : { ...what, anchor, side: anchor.closest(".dev-side") !== null }));
  const addMenu = (anchor: HTMLElement) => toggleMenu(anchor, { kind: "add" });
  const appMenu = (appId: string, anchor: HTMLElement) => toggleMenu(anchor, { kind: "app", id: appId });
  const homeMenu = (appId: string, anchor: HTMLElement) => toggleMenu(anchor, { kind: "home", id: appId });
  const menuApp = menu?.kind === "app" ? apps?.find((a) => a.id === menu.id) : undefined;
  const menuHome = menu?.kind === "home" ? homeApps.find((a) => a.id === menu.id) : undefined;
  const menuPromoted = menuApp && promotedApp(menuApp, installed);

  const devBar = app && (
    <DevBar
      app={app}
      promoted={Boolean(promotedApp(app, installed))}
      status={status}
      onReload={() => setRestart((n) => n + 1)}
      onMenu={(anchor) => appMenu(app.id, anchor)}
      menuOpen={menu?.kind === "app" && !menu.side && menu.id === app.id}
    />
  );

  return (
    // Around every page of Developer: assistant-ui keeps the thread inside its provider, and the conversation outlasts a page.
    <AssistantRuntimeProvider runtime={assistant.runtime}>
      <div className="dev relative flex-1 min-w-0 min-h-0 flex text-ui leading-ui [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:h-auto [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:p-0 [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:[border:none] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:[background:none] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:text-inherit [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:[font-family:inherit] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:text-[length:inherit] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:[font-weight:inherit] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:[font-style:inherit] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:leading-[inherit] [&_:where(.dev-side-row,_.dev-side-fold,_.dev-file-open,_.dev-card-open,_.dev-name,_.dev-file-tab_button)]:text-left [&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button]:absolute [&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button]:top-1/2 [&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button]:right-[3px] [&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button]:[transform:translateY(-50%)] [&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button]:opacity-0 [&_:is(.dev-side-item,_.dev-card,_.dev-file):is(:hover,_:focus-within)>.icon-button]:opacity-100 [&&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button[aria-expanded='true']]:opacity-100 no-hover:[&_:is(.dev-side-item,_.dev-card,_.dev-file)>.icon-button]:opacity-100 [&_.panel-header-title>.icon-tile]:[--icon:20px] [&_.panel-header-title>.icon-tile]:my-0 [&_.panel-header-title>.icon-tile]:mx-1 [&_.panel-header-title>.icon-tile]:rounded-sm [.about-code>&]:h-full [.about-code>&>*]:flex-1 [.about-code>&>*]:min-w-0">
        <Panels
          names={{ left: "apps", right: inChat ? "preview" : inConnectors ? "skill" : "code", bottom: "logs" }}
          // The code opens wide enough for its files beside the one open, and can be drawn out past the preview.
          sizes={{ left: ["288px", "192px", "400px"], right: ["520px", "280px", "75%"] }}
          defaultOpen={{ right: true }}
          keep="alto:dev-panels"
          left={
            <DevSide
              apps={apps}
              id={id}
              addAnchor={menu?.kind === "add" && menu.side ? menu.anchor : undefined}
              onAdd={addMenu}
              menuOpen={menu?.kind === "app" && menu.side ? menu.id : undefined}
              onMenu={appMenu}
              installed={shownApps}
              homeMenuOpen={menu?.kind === "home" && menu.side ? menu.id : undefined}
              onHomeMenu={homeMenu}
              repo={repo}
              onRepoOpen={repoOpen}
              at={inChat ? "chat" : inConnectors ? "connectors" : undefined}
              onTrash={() => setTrash(true)}
            />
          }
          right={
            inChat ? (
              app ? (
                // The preview stays running behind the code.
                <>
                  <ChatPreview key={app.id} app={app} restart={restart} hidden={showCode} />
                  {showCode && <DevCode key={app.id} app={app} flush={flush} onApp={setApp} />}
                </>
              ) : undefined
            ) : skill ? (
              <DevSkill skill={skill} />
            ) : working ? (
              <>{home ? <AppCode key={home.id} app={home} /> : app && <DevCode key={app.id} app={app} flush={flush} onApp={setApp} />}</>
            ) : undefined
          }
          bottom={working ? <DevLogs key={id} logs={logs} /> : undefined}
          headers={{
            left: <DevSideTitle />,
            main: home ? (
              <AppBar
                app={{ ...home, icon: logos.get(home.bundleId) ?? home.icon }}
                status={status}
                onFiles={homeFile ? () => setHomeFile(undefined) : undefined}
                onReload={() => setRestart((n) => n + 1)}
                onMenu={(anchor) => homeMenu(home.id, anchor)}
                menuOpen={menu?.kind === "home" && !menu.side && menu.id === home.id}
              />
            ) : inChat ? undefined : devBar,
            // On the Chat page the app is in the right panel, under its own bar.
            right: inChat ? (
              devBar && (
                <>
                  {devBar}
                  {/* The design system's icon Toggle: pressed, the panel shows the code. */}
                  {chatCode && <Tool icon="source-code" label="Code" aria-pressed={showCode} onClick={() => setCodeShown(!showCode)} />}
                  <Tool icon="add-01" label="Add tab" aria-haspopup="menu" aria-expanded={menu?.kind === "tabs"} onClick={(e) => toggleMenu(e.currentTarget, { kind: "tabs" })} />
                </>
              )
            ) : skill ? (
              skill.title
            ) : (
              "Code"
            ),
            bottom: id && <DevLogsHead appId={id} count={logs.length} />,
          }}
        >
          {inChat ? (
            <DevChat
              appId={app?.id}
              apps={apps}
              onApp={assistant.setApp}
              installed={shownApps}
              onInstalled={(app) => navigate(`/dev/${app}`)}
              onFile={(f) => void openHomeFile(f).then(go, fail)}
              store={store ? { items: Array.isArray(catalog) ? storeList(catalog, homeApps, "").items : catalog, retry: () => setCatalogTry((n) => n + 1) } : undefined}
              opening={opening}
              status={status}
              model={assistant.model}
              gateway={assistant.gateway}
              onModel={assistant.setModel}
            />
          ) : inConnectors ? (
            <DevConnectors open={skill?.name} onOpen={setSkillName} />
          ) : id === undefined ? (
            <DevHome
              apps={apps}
              installed={installed}
              status={status}
              onAdd={addMenu}
              addAnchor={menu?.kind === "add" && !menu.side ? menu.anchor : undefined}
              onMenu={appMenu}
              menuOpen={menu?.kind === "app" && !menu.side ? menu.id : undefined}
              // One with no build uploaded, and no copy here, has nothing to open.
              unpublished={(query) =>
                storeList(unpublished, homeApps, query).items.map((s) => (s.added || s.app.latest ? s : { ...s, description: `No build yet · ${s.description}`, open: undefined }))
              }
              opening={opening}
              onStoreMenu={(app, anchor) => toggleMenu(anchor, { kind: "store", app })}
              storeMenuOpen={menu?.kind === "store" ? menu.app.id : undefined}
            />
          ) : home ? (
            <AppPreview key={home.id} app={home} restart={restart} file={homeFile} onFile={(file) => setHomeFile(file && { app: home.id, file })} />
          ) : (homeId ? home : app) === null ? (
            // /dev/<id>: the app's name in the main header, over its code; it runs in the right panel and logs in the
            // bottom one.
            <div className="dev-missing flex-1 flex flex-col items-center justify-center gap-1 p-4 text-center text-muted-foreground [&_h2]:m-0 [&_h2]:text-heading [&_h2]:font-book [&_h2]:text-foreground [&_p]:m-0 [&_.button]:mt-3">
              <h2>This app isn&apos;t here</h2>
              <p>It may have been deleted, or the link may be wrong.</p>
              <Button className="secondary" onClick={() => navigate("/dev")}>
                All apps
              </Button>
            </div>
          ) : (
            app && <DevPreview key={app.id} app={app} restart={restart} />
          )}
          {/* The Chat page's composer has that corner. */}
          {!inChat && <DevGoo onOpen={() => setMenu(null)} onAdd={addMenu} />}
        </Panels>
        {/* On the Chat page the conversation is the page. */}
        {!inChat && <DevAsk app={app ? { id: app.id, name: app.name } : undefined} onNew={assistant.startNew} />}

        {appFile.input}
        {menu?.kind === "add" && (
          <Menu label="Add" anchor={menu.anchor} align={menu.side ? "start" : "end"} onClose={() => setMenu(null)}>
            <MenuItem icon="pencil-edit-02" onClick={() => setCreating(true)}>Create…</MenuItem>
            <MenuItem icon="file-01" onClick={appFile.pick}>App file…</MenuItem>
            <MenuItem icon="folder-01" onClick={() => setZipping(true)}>Zip file…</MenuItem>
            <MenuSeparator />
            <MenuItem icon="git-branch" onClick={() => window.open(AGENTS_DOCS, "_blank", "noopener,noreferrer")}>Build with agents</MenuItem>
          </Menu>
        )}
        {menu?.kind === "tabs" && (
          <Menu label="Add tab" anchor={menu.anchor} align="end" onClose={() => setMenu(null)}>
            <MenuItem
              icon="source-code"
              checked={chatCode}
              onClick={() => {
                setChatCode(!chatCode);
                setCodeShown(!chatCode);
              }}
            >
              Code
            </MenuItem>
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
        {menu?.kind === "home" && menuHome && (
          <Menu label={menuHome.name} anchor={menu.anchor} align="end" onClose={() => setMenu(null)}>
            <MenuItem icon="arrow-up-right-01" onClick={() => void launch(menuHome.id)}>Open</MenuItem>
            <MenuItem icon="information-circle" onClick={() => homeInfo(menuHome)}>App info</MenuItem>
            <MenuItem icon="download-01" onClick={() => void downloadApp(menuHome.id).catch((e: Error) => setStatus(`Could not save ${menuHome.name}: ${e.message}`))}>Download</MenuItem>
            {!menuHome.remote && <MenuItem icon="git-fork" onClick={() => homeFork(menuHome)}>Fork to Drafts</MenuItem>}
          </Menu>
        )}
        {menu?.kind === "store" && (
          <Menu label={menu.app.name} anchor={menu.anchor} align="end" onClose={() => setMenu(null)}>
            {!homeApps.some((a) => a.bundleId === menu.app.id) && (
              <MenuItem icon="grid-view" onClick={() => onCopy(menu.app, "add", () => setStatus(`Added ${menu.app.name} to your apps`))}>Add to Apps</MenuItem>
            )}
            <MenuItem icon="add-01" onClick={() => storeNew(menu.app)}>New</MenuItem>
            <MenuItem icon="information-circle" onClick={() => storeInfo(menu.app)}>App info</MenuItem>
            <MenuItem icon="download-01" onClick={() => storeDownload(menu.app)}>Download</MenuItem>
            <MenuItem icon="git-fork" onClick={() => storeFork(menu.app)}>Fork to Drafts</MenuItem>
          </Menu>
        )}
        {infoApp && (
          <Suspense fallback={null}>
            <AppInfo
              app={infoApp}
              onClose={() => setInfo(null)}
              onOpen={() => {
                setInfo(null);
                void launch(infoApp.id);
              }}
              files={{
                files: info.files,
                onOpen: (f) => {
                  setInfo(null);
                  void openHomeFile(f).then(go, fail);
                },
                onNew: () => {
                  setInfo(null);
                  const open = goFromHere();
                  void makeNew(infoApp.id).then(open, fail);
                },
              }}
            />
          </Suspense>
        )}
        {creating && (
          <Suspense>
            <CreateAppDialog onClose={() => setCreating(false)} onSubmit={async (name, made) => navigate(`/dev/${(await createDevApp(name, "html", made)).id}`)} />
          </Suspense>
        )}
        {zipping && (
          <Suspense>
            <AppFileDialog
              kind="zip"
              onClose={() => setZipping(false)}
              onFile={(file) => void zipToDraft(file).then((draft) => navigate(`/dev/${draft.id}`), (e: Error) => setStatus(`Could not add ${file.name}: ${e.message}`))}
            />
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
    </AssistantRuntimeProvider>
  );
}

/** The left panel's header: the way back to every app, and Quick open. On a phone the panel is a sheet, which a pick puts away. */
function DevSideTitle() {
  const { closeSheet } = usePanels();
  return (
    <>
      <Link to="/dev" className="dev-side-title py-1 px-2.5 rounded-lg text-foreground text-heading leading-[24px] font-normal no-underline [transition:background-color_150ms_ease-in-out] hover:bg-hover focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2" onClick={closeSheet}>
        Developer
      </Link>
      {/* Search, at the header's end beside the panel's toggle. */}
      <Tool
        icon="search-01"
        label="Search"
        className="dev-side-search ml-auto"
        onClick={() => {
          closeSheet();
          openQuickOpen();
        }}
      />
    </>
  );
}

/**
 * The Chat page's app, running: the design system's SkeletonReveal. While the assistant is writing an app that has
 * no page of its own yet (it is still the welcome page), a skeleton of a page pulses in its place; the app cross-fades
 * in once it has one, or the assistant stops.
 */
function ChatPreview({ app, restart, hidden }: { app: DevApp; restart: number; hidden: boolean }) {
  const running = useAuiState((s) => s.thread.isRunning);
  const loading = running && isStarter(app.files["/index.html"]);
  return (
    // The Chat page's right panel: the app's preview, which stays running while the header's Code toggle shows its
    // code.
    <div className="chat-side-view flex-1 min-h-0 flex flex-col [&[hidden]]:hidden [&>.reveal]:flex-1 [&>.reveal]:min-h-0 [&_.reveal-content]:flex [&_.reveal-content]:flex-col [&_.reveal-content]:min-h-0" hidden={hidden}>
      <SkeletonReveal
        loading={loading}
        skeleton={<PageSkeleton />}
      >
        <DevPreview app={app} restart={restart} />
      </SkeletonReveal>
    </div>
  );
}

/** Add and Quick open as a gooey plus beside the assistant, while the sidebar is put away. */
function DevGoo({ onOpen, onAdd }: {
  onOpen: () => void;
  onAdd: (anchor: HTMLElement) => void;
}) {
  const { isOpen } = usePanels();
  if (isOpen("left")) return null;
  const actions: GooeyAction[] = [
    { icon: "add-01", label: "Add", onClick: (plus) => plus && onAdd(plus) },
    { icon: "search-01", label: "Search", onClick: openQuickOpen },
  ];
  return /* Developer's: beside the assistant's critter (.ask-ai, 48px at 16px from the right), level with its middle, while the sidebar is put away. */ <GooeyPlus className="dev-goo [&.dev-goo]:fixed right-19 bottom-[calc(30px_+_var(--safe-bottom))] z-30" label="Developer menu" actions={actions} onOpen={onOpen} />;
}

/** A conversation with the assistant in the sidebar's Chats: its first question, which opens it on the Chat page (its address picks the thread), and Delete. */
function DevSideChat({ at }: { at: boolean }) {
  const { closeSheet } = usePanels();
  const id = useAuiState((s) => s.threadListItem.id);
  const title = useAuiState((s) => s.threadListItem.title) || "New chat";
  const current = useAuiState((s) => s.threadListItem.id === s.threads.mainThreadId);
  return (
    <ThreadListItemPrimitive.Root className="dev-side-item relative flex">
      <Link to={`/dev/chat/${threadSlug(id)}`} className="dev-side-row [.dev_&]:flex-1 [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_.dev-side-nav>&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" aria-current={at && current ? "page" : undefined} onClick={closeSheet}>
        <span>{title}</span>
      </Link>
      <ThreadListItemPrimitive.Delete asChild>
        <IconButton size="sm" icon="delete-02" label={`Delete chat: ${title}`} />
      </ThreadListItemPrimitive.Delete>
    </ThreadListItemPrimitive.Root>
  );
}

/**
 * The left panel: Chat, Add and Developer's pages, over the conversations with the assistant (Chats), the apps (Apps)
 * and the dev apps (Drafts), each of which folds away, over Resources and Trash. Apps on the dev server are the
 * repository's (apps/), each run from its source by a press, so an edit to its folder shows here; anywhere else they
 * are the apps the person has.
 */
function DevSide({ apps, id, addAnchor, onAdd, menuOpen, onMenu, installed, homeMenuOpen, onHomeMenu, repo, onRepoOpen, at, onTrash }: {
  apps: DevAppSummary[] | null;
  /** The app that's open. */
  id: string | undefined;
  /** The Add here that has its menu open: the row, or the one beside Drafts. */
  addAnchor: HTMLElement | undefined;
  onAdd: (anchor: HTMLElement) => void;
  /** The app whose menu is open from its row. */
  menuOpen: string | undefined;
  onMenu: (id: string, anchor: HTMLElement) => void;
  /** The apps the person has, as Home lists them. */
  installed: AppSummary[];
  /** The installed app whose menu is open from its row. */
  homeMenuOpen: string | undefined;
  onHomeMenu: (id: string, anchor: HTMLElement) => void;
  /** The repository's apps, on the dev server (scripts/relay.ts REPO_SHOWN); a press runs one in dev mode. */
  repo: RepoApp[] | undefined;
  onRepoOpen: (app: RepoApp) => void;
  /** The page that's open, when it is one of these. */
  at: "chat" | "connectors" | undefined;
  onTrash: () => void;
}) {
  const { closeSheet } = usePanels();
  const [drafts, setDrafts] = useKept("alto:dev-side-drafts", true);
  const [installs, setInstalls] = useKept("alto:dev-side-installed", true);
  const [chats, setChats] = useKept("alto:dev-side-chats", true);
  const anyChats = useAuiState((s) => s.threads.threadIds.length > 0);
  // The thread on screen is one not asked anything yet: Chat's own, not one of Chats.
  const fresh = useAuiState((s) => !s.threads.threadIds.includes(s.threads.mainThreadId));
  const addRow = useRef<HTMLButtonElement>(null);
  /** On a phone the panel is a sheet, which a pick puts away. */
  const pick = (go: () => void) => () => {
    closeSheet();
    go();
  };
  return (
    // Add and Home's places at the top, Resources and Trash at the bottom, and the drafts scroll between them.
    <div className="dev-side flex-1 min-h-0 flex flex-col pt-1 px-2 pb-0">
      {/* Resources and Trash, under a line the panel's width. */}
      <div className="dev-side-nav flex-none flex flex-col gap-0.5 last:my-0 last:-mx-2 last:p-2 last:border-t last:border-t-border">
        <Link to="/dev/chat" className="dev-side-row [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" aria-current={at === "chat" && fresh ? "page" : undefined} onClick={closeSheet}>
          <Icon name="message-01" />
          Chat
        </Link>
        <button ref={addRow} type="button" className="dev-side-row [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" aria-haspopup="menu" aria-expanded={addAnchor !== undefined && addAnchor === addRow.current} onClick={(e) => onAdd(e.currentTarget)}>
          <Icon name="add-01" />
          Add
        </button>
        <Link to="/dev/connectors" className="dev-side-row [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" aria-current={at === "connectors" ? "page" : undefined} onClick={closeSheet}>
          <Icon name="plug-01" />
          Connectors
        </Link>
        {/* Agent sessions (Agents.tsx), which ask a person who is signed out to sign in. */}
        <Link to="/agents" className="dev-side-row [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8">
          <Icon name="ai-magic" />
          Agents
        </Link>
      </div>
      <nav className="dev-side-list flex-1 min-h-0 flex flex-col gap-0.5 my-2 mx-0 overflow-y-auto [scrollbar-width:none] [&_p]:m-0 [&_p]:py-1.5 [&_p]:px-2.5 [&_p]:text-muted-foreground" aria-label="Chats and apps">
        {anyChats && (
          // Drafts, which folds its apps away, and Add at the row's end: there on hover, focus, an open menu or a
          // touch screen.
          <div className="dev-side-head flex-none h-7.5 flex items-center justify-between gap-1 py-0 pr-0.5 pl-2 [&>.icon-button]:opacity-0 [.dev-side-list:is(:hover,_:focus-within)_&>.icon-button]:opacity-100 [&>.icon-button[aria-expanded='true']]:opacity-100 no-hover:[&>.icon-button]:opacity-100">
            <button type="button" className="dev-side-fold focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1 [.dev_&]:rounded-sm [.dev_&]:text-ink-subtle [.dev_&]:[transition:color_150ms_ease-in-out] [&&.dev-side-fold]:hover:text-foreground [&>svg]:[transition:transform_150ms_cubic-bezier(0.4,0,0.2,1)] [&[aria-expanded='true']>svg]:[transform:rotate(90deg)] motion-reduce:[&>svg]:[transition:none]!" aria-expanded={chats} onClick={() => setChats(!chats)}>
              Chats
              <Icon name="arrow-right-01" size={14} />
            </button>
          </div>
        )}
        {chats && <ThreadListPrimitive.Items>{() => <DevSideChat at={at === "chat"} />}</ThreadListPrimitive.Items>}
        {(repo ?? installed).length > 0 && (
          <div className="dev-side-head flex-none h-7.5 flex items-center justify-between gap-1 py-0 pr-0.5 pl-2 [&>.icon-button]:opacity-0 [.dev-side-list:is(:hover,_:focus-within)_&>.icon-button]:opacity-100 [&>.icon-button[aria-expanded='true']]:opacity-100 no-hover:[&>.icon-button]:opacity-100">
            <button type="button" className="dev-side-fold focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1 [.dev_&]:rounded-sm [.dev_&]:text-ink-subtle [.dev_&]:[transition:color_150ms_ease-in-out] [&&.dev-side-fold]:hover:text-foreground [&>svg]:[transition:transform_150ms_cubic-bezier(0.4,0,0.2,1)] [&[aria-expanded='true']>svg]:[transform:rotate(90deg)] motion-reduce:[&>svg]:[transition:none]!" aria-expanded={installs} onClick={() => setInstalls(!installs)}>
              Apps
              <Icon name="arrow-right-01" size={14} />
            </button>
          </div>
        )}
        {installs && repo?.map((c) => (
          <div key={c.dir} className="dev-side-item relative flex">
            <button type="button" className="dev-side-row [.dev_&]:flex-1 [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_.dev-side-nav>&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" onClick={pick(() => onRepoOpen(c))}>
              <AppIcon name={c.name} icon={c.icon} appKey={c.dir} />
              <span>{c.name}</span>
            </button>
          </div>
        ))}
        {installs && !repo && installed.map((a) => (
          <div key={a.id} className="dev-side-item relative flex">
            <Link to={`/dev/${a.id}`} className="dev-side-row [.dev_&]:flex-1 [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_.dev-side-nav>&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" aria-current={a.id === id ? "page" : undefined} onClick={closeSheet}>
              <AppIcon name={a.name} icon={a.icon} appKey={a.key} />
              <span>{a.name}</span>
            </Link>
            <IconButton
              size="sm"
              icon="more-horizontal"
              label={`More for ${a.name}`}
              aria-haspopup="menu"
              aria-expanded={homeMenuOpen === a.id}
              onClick={(e) => onHomeMenu(a.id, e.currentTarget)}
            />
          </div>
        ))}
        <div className="dev-side-head flex-none h-7.5 flex items-center justify-between gap-1 py-0 pr-0.5 pl-2 [&>.icon-button]:opacity-0 [.dev-side-list:is(:hover,_:focus-within)_&>.icon-button]:opacity-100 [&>.icon-button[aria-expanded='true']]:opacity-100 no-hover:[&>.icon-button]:opacity-100">
          <button type="button" className="dev-side-fold focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1 [.dev_&]:rounded-sm [.dev_&]:text-ink-subtle [.dev_&]:[transition:color_150ms_ease-in-out] [&&.dev-side-fold]:hover:text-foreground [&>svg]:[transition:transform_150ms_cubic-bezier(0.4,0,0.2,1)] [&[aria-expanded='true']>svg]:[transform:rotate(90deg)] motion-reduce:[&>svg]:[transition:none]!" aria-expanded={drafts} onClick={() => setDrafts(!drafts)}>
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
          <div key={a.id} className="dev-side-item relative flex">
            <Link to={`/dev/${a.id}`} className="dev-side-row [.dev_&]:flex-1 [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_.dev-side-nav>&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" aria-current={a.id === id ? "page" : undefined} onClick={closeSheet}>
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
      <div className="dev-side-nav flex-none flex flex-col gap-0.5 last:my-0 last:-mx-2 last:p-2 last:border-t last:border-t-border">
        <a className="dev-side-row [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" href={EXAMPLES_APP} target="_blank" rel="noopener noreferrer" onClick={closeSheet}>
          <Icon name="book-open-01" />
          Resources
        </a>
        <button type="button" className="dev-side-row [.dev_&]:min-w-0 [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-1.5 [.dev_&]:text-ink [.dev_&]:no-underline [.dev_&]:h-7.5 [.dev_&]:py-0 [.dev_&]:px-2 [.dev_&]:rounded-md [.dev_&]:[transition:background-color_150ms_ease-in-out] [.dev_&]:flex-none [&>span]:min-w-0 [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>svg]:flex-none [&>svg]:text-ink-secondary [&:is(:hover,_[aria-expanded='true'])]:bg-hover [&[aria-current]]:bg-fill-selected [&&.dev-side-row]:[&[aria-current]]:text-ink focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [&_.icon-tile]:[--icon:18px] [&_.icon-tile]:rounded-xs [.dev-side-item:is(:hover,_:focus-within)_&]:pr-8" onClick={pick(onTrash)}>
          <Icon name="delete-02" />
          Trash
        </button>
      </div>
    </div>
  );
}

/** Developer's cards as a grid or as list rows: kept on this device, as Home keeps its own. */
type View = "grid" | "list";
const VIEW_KEY = "alto:dev-view";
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
const NO_SIDES: Sides = new Set();

/**
 * A page's top in Developer: its title over a line about it, with a search over what it lists, Filter (whose menu
 * also has the grid and list choice), and its own buttons beside them.
 */
function DevHead({ title, count, lede, search, query, onQuery, sides, on = NO_SIDES, onSides, view, onView, children }: {
  title: string;
  /** How many the page lists, small beside the title. */
  count?: number;
  lede: string;
  /** What the search field is called. */
  search: string;
  query: string;
  onQuery: (query: string) => void;
  /** What Filter calls the things that are, and the things that aren't; without them its menu has the view alone. */
  sides?: readonly [is: string, not: string];
  on?: Sides;
  onSides?: (on: Sides) => void;
  view: View;
  onView: (view: View) => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<HTMLElement | null>(null);
  const chosen = sides ? [true, false].filter((side) => on.has(side)).map((side) => sides[side ? 0 : 1]) : [];
  const views = (
    <>
      <MenuItem icon="grid-view" checked={view === "grid"} onClick={() => onView("grid")}>Grid</MenuItem>
      <MenuItem icon="left-to-right-list-bullet" checked={view === "list"} onClick={() => onView("list")}>List</MenuItem>
    </>
  );
  return (
    // The title over its description, with search and Add beside them where the column has room, and under them where
    // it hasn't.
    <header className="dev-head flex items-center justify-between gap-6 [&_h2]:m-0 [&_h2]:text-title-lg [&_h2]:leading-[32px] [&_h2]:font-normal [&_h2]:tracking-[-0.01em] [&_p]:m-0 [&_p]:text-body [&_p]:leading-body [&_p]:text-muted-foreground @max-[576px]:flex-col @max-[576px]:items-stretch @max-[576px]:gap-3">
      <div className="dev-head-text flex-1 min-w-0 flex flex-col gap-0.5">
        <h2>
          {title}
          {count !== undefined && <span className="dev-count [:is(.dev-head_h2,_.dev-group_h3)>&]:ml-1.5 [:is(.dev-head_h2,_.dev-group_h3)>&]:font-normal [:is(.dev-head_h2,_.dev-group_h3)>&]:tracking-[0] text-muted-foreground text-ui tabular-nums">{count}</span>}
        </h2>
        <p>{lede}</p>
      </div>
      <div className="dev-head-tools flex-none min-w-0 flex items-center gap-2 [&>button.icon-button]:w-8 [&>button.icon-button]:h-8">
        {/* Search: a pill with a magnifier. Focus is a slightly darker border, with no ring. Clear, at its end: it
           fades and grows in once there is text. */}
        <label className="home-search [.dev-home_&]:flex-none [.dev-home_&]:w-55 @max-[576px]:[.dev-home_&]:flex-1 @max-[576px]:[.dev-home_&]:w-auto [flex:0_1_240px] min-w-0 h-8 flex items-center gap-2 py-0 px-3 border border-border rounded-full text-ink-subtle cursor-text [transition:border-color_150ms_ease-in-out] pr-1.5 focus-within:border-focus-line [&_svg]:flex-none [&_input]:flex-1 [&_input]:min-w-0 [&_input]:h-auto [&_input]:p-0 [&_input]:[border:none] [&_input]:rounded-none [&_input]:[outline:none] [&_input]:[background:none] [&.home-search]:[&_input]:text-ui [&.home-search]:[&_input]:leading-ui [&.home-search]:[&_input]:font-normal [&_input::placeholder]:text-placeholder [&_input::placeholder]:font-normal [&_input::placeholder]:opacity-100 motion-reduce:[transition:none]!">
          <Icon name="search-01" />
          <input ref={input} type="text" placeholder={search} aria-label={search} value={query} onChange={(e) => onQuery(e.target.value)} />
          <IconButton
            size="sm"
            icon="cancel-01"
            className="home-search-clear [button&]:opacity-0 [transform:scale(0.6)] pointer-events-none [button&[data-shown]]:opacity-100 data-shown:[transform:none] data-shown:pointer-events-auto"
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
          icon={sides ? "filter-horizontal" : view === "grid" ? "grid-view" : "left-to-right-list-bullet"}
          data-badge={on.size > 0 ? "on" : "off"}
          label={!sides ? "View" : chosen.length === 0 ? "Filter" : `Filter: ${chosen.join(", ")}`}
          tip={sides ? "Filter" : "View"}
          aria-haspopup="menu"
          aria-expanded={filter !== null}
          onClick={(e) => setFilter(filter ? null : e.currentTarget)}
        />
        {children}
      </div>
      {filter && (
        <Menu label={sides ? "Filter" : "View"} anchor={filter} align="end" onClose={() => setFilter(null)}>
          {sides && onSides && (
            <>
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
              <MenuSeparator />
            </>
          )}
          {/* Beside Filter's choices, View is a submenu; alone, the menu is View. */}
          {sides ? (
            <MenuSub label="View" icon={view === "grid" ? "grid-view" : "left-to-right-list-bullet"}>
              {views}
            </MenuSub>
          ) : (
            views
          )}
        </Menu>
      )}
    </header>
  );
}

/** A store app's card. Without `open` there is nothing of it to open: it only shows. */
type StoreCard = Omit<StoreItem, "open"> & { open?: () => void };

/** Store apps as cards: one opens its copy here, and is added first when there is none. */
function StoreCards({ items, view, opening, onMenu, menuOpen }: {
  items: StoreCard[];
  view: View;
  /** The store apps being added now. */
  opening: string[];
  onMenu: (app: CatalogApp, anchor: HTMLElement) => void;
  /** The store app whose menu is open. */
  menuOpen: string | undefined;
}) {
  return (
    // As list rows: one to a line, with no edge until hovered.
    <ul className="dev-cards data-[view=list]:grid-cols-[1fr] data-[view=list]:gap-0.5 list-none mt-2 mx-0 mb-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-2" data-view={view}>
      {items.map(({ app: c, added, description, open }) => (
        <li key={c.id} className="dev-card relative min-w-0 [.dev_&>.icon-button]:right-3">
          <button type="button" className="dev-card-open focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [.dev_.dev-cards[data-view='list']_&]:[--icon:28px] [.dev_.dev-cards[data-view='list']_&]:py-2 [.dev_.dev-cards[data-view='list']_&]:pr-11 [.dev_.dev-cards[data-view='list']_&]:pl-2.5 [.dev_.dev-cards[data-view='list']_&]:border-transparent [.dev-cards[data-view='list']_&_.icon-tile]:rounded-sm [.dev_&]:[--icon:36px] [.dev_&]:w-full [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-3 [.dev_&]:py-3 [.dev_&]:pr-11 [.dev_&]:pl-3.5 [.dev_&]:border [.dev_&]:border-border [.dev_&]:rounded-lg [.dev_&]:text-foreground [.dev_&]:[transition:border-color_150ms_ease-in-out,background-color_150ms_ease-in-out] [.dev_&:hover]:border-[color-mix(in_srgb,var(--fg)_20%,transparent)] [.dev_&:hover]:bg-muted [&_.icon-tile]:rounded-md [&&.dev-card-open]:[.dev_&[aria-current='true']]:bg-muted" disabled={!open || opening.includes(c.id)} onClick={open}>
            <AppIcon name={c.name} icon={c.icon} appKey={c.id} />
            <span className="dev-card-text min-w-0 flex flex-col [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap">
              <span className="dev-card-title text-body leading-body font-book">{c.name}</span>
              <span className="dev-card-desc text-ui leading-ui text-muted-foreground">
                {opening.includes(c.id) ? "Opening…" : `${added ? "Added · " : ""}${description ?? ""}`}
              </span>
            </span>
          </button>
          {open && (
            <IconButton
              size="sm"
              icon="more-horizontal"
              label={`More for ${c.name}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen === c.id}
              onClick={(e) => onMenu(c, e.currentTarget)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/** A skill's text in parts: a heading, a paragraph, a list, a table, a picture (a line that is one SVG) or fenced code. */
type SkillPart =
  | { kind: "heading" | "text" | "image"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; rows: string[][] }
  | { kind: "code"; lang: string; text: string };

function skillParts(body: string): SkillPart[] {
  const parts: SkillPart[] = [];
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const last = parts[parts.length - 1];
    const item = /^(?:(-)|\d+\.) (?:\[ \] )?(.*)$/.exec(line);
    if (line.startsWith("```")) {
      const end = lines.indexOf("```", i + 1);
      parts.push({ kind: "code", lang: line.slice(3).trim(), text: lines.slice(i + 1, end < 0 ? undefined : end).join("\n") });
      i = end < 0 ? lines.length : end;
    } else if (line.startsWith("## ")) parts.push({ kind: "heading", text: line.slice(3) });
    else if (item) {
      const ordered = !item[1];
      if (last?.kind === "list" && last.ordered === ordered) last.items.push(item[2]);
      else parts.push({ kind: "list", ordered, items: [item[2]] });
    } else if (line.startsWith("|")) {
      // The rule under a table's head (|---|---|) is not a row.
      if (/^[|\s:-]+$/.test(line)) continue;
      const cells = line.slice(1, line.endsWith("|") ? -1 : undefined).split("|").map((c) => c.trim());
      if (last?.kind === "table") last.rows.push(cells);
      else parts.push({ kind: "table", rows: [cells] });
    } else if (line.startsWith("<svg")) parts.push({ kind: "image", text: line });
    else if (line.trim()) parts.push({ kind: "text", text: line });
  }
  return parts;
}

/** A line's words, with what it marks: **strong** and `code`. */
function words(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((t, i) =>
    t.startsWith("**") ? <strong key={i}>{t.slice(2, -2)}</strong> : t.startsWith("`") && t.length > 1 ? <code key={i}>{t.slice(1, -1)}</code> : t,
  );
}

/** Code in the editor's colours (lib/highlight.ts), once its grammar is in; plain until then, and for a kind with none. */
function SkillCode({ lang, text }: { lang: string; text: string }) {
  const [html, setHtml] = useState<string>();
  useEffect(() => {
    let stale = false;
    void import("../lib/highlight").then((m) => m.highlighterFor(`a.${lang}`)).then((paint) => !stale && paint && setHtml(paint(text)), () => {});
    return () => {
      stale = true;
    };
  }, [lang, text]);
  return html === undefined ? <pre tabIndex={0}>{text}</pre> : <pre tabIndex={0} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A skill as it reads, in the shell's type: headings, paragraphs, lists and tables, code in colour, and an SVG as the picture over its code. */
function DevSkill({ skill }: { skill: Skill }) {
  return (
    <div className="dev-skill flex-1 min-h-0 overflow-auto p-4 text-body leading-body text-ink [&_p]:mt-0 [&_p]:mx-0 [&_p]:mb-3 [&_ul]:mt-0 [&_ul]:mx-0 [&_ul]:mb-3 [&_ol]:mt-0 [&_ol]:mx-0 [&_ol]:mb-3 [&_figure]:mt-0 [&_figure]:mx-0 [&_figure]:mb-3 [&>pre]:mt-0 [&>pre]:mx-0 [&>pre]:mb-3 [&_h3]:mt-5 [&_h3]:mx-0 [&_h3]:mb-2 [&_h3]:text-heading [&_h3]:leading-heading [&_h3]:font-medium [&_figure]:flex [&_figure]:flex-col [&_figure]:items-start [&_figure]:gap-2 [&_figure_pre]:self-stretch [&_figure_pre]:m-0 [&_:is(ul,_ol)]:pl-5 [&_strong]:font-medium [&_:is(p,_li,_td,_th)_code]:py-px [&_:is(p,_li,_td,_th)_code]:px-1 [&_:is(p,_li,_td,_th)_code]:rounded-xs [&_:is(p,_li,_td,_th)_code]:bg-muted [&_:is(p,_li,_td,_th)_code]:not-italic [&_:is(p,_li,_td,_th)_code]:font-normal [&_:is(p,_li,_td,_th)_code]:text-caption [&_:is(p,_li,_td,_th)_code]:leading-caption [&_:is(p,_li,_td,_th)_code]:font-mono [&_table]:w-full [&_table]:border-collapse [&_table]:text-ui [&_table]:leading-ui [&&_:is(th,_td)]:py-1.5 [&&_:is(th,_td)]:pr-3 [&&_:is(th,_td)]:pl-0 [&_:is(th,_td)]:border-b [&_:is(th,_td)]:border-b-line [&_:is(th,_td)]:text-left [&_:is(th,_td)]:align-top [&_:is(th,_td)]:whitespace-nowrap [&_th]:text-muted-foreground [&_th]:font-normal [&_li+li]:mt-1.5 [&_pre]:max-h-80 [&_pre]:p-3 [&_pre]:overflow-auto [&_pre]:border [&_pre]:border-line [&_pre]:rounded-md [&_pre]:not-italic [&_pre]:font-normal [&_pre]:text-caption [&_pre]:leading-ui [&_pre]:font-mono [&_pre]:whitespace-pre [&_figure_pre]:whitespace-pre-wrap [&_figure_pre]:wrap-anywhere [&_pre:focus-visible]:[outline:2px_solid_var(--ring)] [&_pre:focus-visible]:-outline-offset-2">
      <p className="dev-skill-lede [.dev-skill_&]:mb-4 [.dev-skill_&]:text-muted-foreground">{skill.description}</p>
      {skillParts(skill.body).map((part, i) =>
        part.kind === "heading" ? (
          <h3 key={i}>{part.text}</h3>
        ) : part.kind === "text" ? (
          <p key={i}>{words(part.text)}</p>
        ) : part.kind === "list" ? (
          createElement(part.ordered ? "ol" : "ul", { key: i }, part.items.map((item) => <li key={item}>{words(item)}</li>))
        ) : part.kind === "table" ? (
          // A table scrolls sideways in a narrow panel.
          <div key={i} className="dev-skill-table mt-0 mx-0 mb-3 overflow-x-auto">
            <table>
              <thead>
                <tr>
                  {part.rows[0].map((cell) => (
                    <th key={cell}>{words(cell)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {part.rows.slice(1).map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell, n) => (
                      <td key={n}>{words(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : part.kind === "code" ? (
          <SkillCode key={i} lang={part.lang} text={part.text} />
        ) : (
          <figure key={i}>
            <img src={`data:image/svg+xml,${encodeURIComponent(part.text)}`} alt="" width={64} height={64} />
            <SkillCode lang="svg" text={part.text} />
          </figure>
        ),
      )}
    </div>
  );
}

/**
 * /dev/connectors: what Developer's assistant works with beyond its tools, as cards. Its skills (lib/dev-skills.ts)
 * are here: each is how to do one kind of work, which the assistant reads when that work comes up.
 */
function DevConnectors({ open, onOpen }: { open: string | undefined; onOpen: (skill: string) => void }) {
  const { isOpen, toggle } = usePanels();
  // A press on a skill shows it: the right panel opens once it has the skill to show.
  const [pressed, setPressed] = useState(0);
  useEffect(() => {
    if (pressed && !isOpen("right")) toggle("right");
  }, [pressed]);
  const [query, setQuery] = useState("");
  const [view, setView] = useView();
  const wanted = query.trim().toLowerCase();
  const shown = SKILLS.filter((s) => `${s.title} ${s.description}`.toLowerCase().includes(wanted));
  return (
    // /dev: a column of cards under the title's line.
    <div className="dev-home flex-1 min-w-0 flex justify-center pt-4 px-6 pb-6 overflow-y-auto [&_.apps-empty]:mt-6 max-desk:pt-2 max-desk:px-4 max-desk:pb-4">
      <div className="dev-home-column w-full max-w-180 h-max min-h-full flex flex-col [container-type:inline-size]">
        <DevHead title="Connectors" lede="What the assistant brings to its work." search="Search connectors" query={query} onQuery={setQuery} view={view} onView={setView} />
        {shown.length > 0 && (
          <section className="dev-group [&_h3]:m-0 [&_h3]:text-body [&_h3]:leading-body [&_h3]:font-book [&_h3]:text-ink [.dev-tabs+[role='tabpanel']>&]:mt-2 mt-6" aria-label="Skills">
            <h3>
              Skills
              <span className="dev-count [:is(.dev-head_h2,_.dev-group_h3)>&]:ml-1.5 [:is(.dev-head_h2,_.dev-group_h3)>&]:font-normal [:is(.dev-head_h2,_.dev-group_h3)>&]:tracking-[0] text-muted-foreground text-ui tabular-nums">{shown.length}</span>
            </h3>
            <ul className="dev-cards data-[view=list]:grid-cols-[1fr] data-[view=list]:gap-0.5 list-none mt-2 mx-0 mb-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-2" data-view={view}>
              {shown.map((s) => (
                <li key={s.name} className="dev-card relative min-w-0 [.dev_&>.icon-button]:right-3">
                  <button
                    type="button"
                    className="dev-card-open focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [.dev_.dev-cards[data-view='list']_&]:[--icon:28px] [.dev_.dev-cards[data-view='list']_&]:py-2 [.dev_.dev-cards[data-view='list']_&]:pr-11 [.dev_.dev-cards[data-view='list']_&]:pl-2.5 [.dev_.dev-cards[data-view='list']_&]:border-transparent [.dev-cards[data-view='list']_&_.icon-tile]:rounded-sm [.dev_&]:[--icon:36px] [.dev_&]:w-full [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-3 [.dev_&]:py-3 [.dev_&]:pr-11 [.dev_&]:pl-3.5 [.dev_&]:border [.dev_&]:border-border [.dev_&]:rounded-lg [.dev_&]:text-foreground [.dev_&]:[transition:border-color_150ms_ease-in-out,background-color_150ms_ease-in-out] [.dev_&:hover]:border-[color-mix(in_srgb,var(--fg)_20%,transparent)] [.dev_&:hover]:bg-muted [&_.icon-tile]:rounded-md [&&.dev-card-open]:[.dev_&[aria-current='true']]:bg-muted"
                    aria-current={open === s.name ? "true" : undefined}
                    onClick={() => {
                      onOpen(s.name);
                      setPressed((n) => n + 1);
                    }}
                  >
                    <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover dev-skill-tile bg-muted [.dev-card-open_&.icon-tile]:text-muted-foreground">
                      <Icon name="sparkles" size={18} />
                    </span>
                    <span className="dev-card-text min-w-0 flex flex-col [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap">
                      <span className="dev-card-title text-body leading-body font-book">{s.title}</span>
                      <span className="dev-card-desc text-ui leading-ui text-muted-foreground">{s.description}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {shown.length === 0 && <p className="dev-home-none mt-6 mx-0 mb-0 text-muted-foreground">No connectors match.</p>}
      </div>
    </div>
  );
}

/**
 * /dev: every dev app as a card, under its title, with a search over them and Add beside it. Under them, for members,
 * the repository's apps the store doesn't list yet.
 */
function DevHome({ apps, installed, status, onAdd, addAnchor, onMenu, menuOpen, unpublished, opening, onStoreMenu, storeMenuOpen }: {
  apps: DevAppSummary[] | null;
  installed: Set<string>;
  status: string | null;
  onAdd: (anchor: HTMLElement) => void;
  /** The Add button here that has its menu open. */
  addAnchor: HTMLElement | undefined;
  onMenu: (id: string, anchor: HTMLElement) => void;
  /** The app whose menu is open from its card. */
  menuOpen: string | undefined;
  /** The unpublished apps matching a search, as the store lists its own. */
  unpublished: (query: string) => StoreCard[];
  /** The unpublished apps being added now. */
  opening: string[];
  onStoreMenu: (app: CatalogApp, anchor: HTMLElement) => void;
  /** The unpublished app whose menu is open. */
  storeMenuOpen: string | undefined;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [on, setOn] = useState<Sides>(new Set());
  const [view, setView] = useView();
  const wanted = query.trim().toLowerCase();
  const repo = unpublished(query).filter((s) => passes(on, s.added));
  // The newest work first.
  const shown = apps?.filter((a) => a.name.toLowerCase().includes(wanted) && passes(on, Boolean(promotedApp(a, installed)))).sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="dev-home flex-1 min-w-0 flex justify-center pt-4 px-6 pb-6 overflow-y-auto [&_.apps-empty]:mt-6 max-desk:pt-2 max-desk:px-4 max-desk:pb-4">
      <div className="dev-home-column w-full max-w-180 h-max min-h-full flex flex-col [container-type:inline-size]">
        <DevHead title="Developer" lede="Make apps and run them, each in its own sandbox." search="Search apps" query={query} onQuery={setQuery} sides={["On the home screen", "Not on the home screen"]} on={on} onSides={setOn} view={view} onView={setView}>
          <Button icon="add-01" className="dev-add [.dev_&]:py-0 [.dev_&]:pr-2.5 [.dev_&]:pl-3 [.dev_.dev-head_&]:min-h-8 [.dev_.dev-head_&]:gap-1 [.dev_.dev-head_&]:py-0 [.dev_.dev-head_&]:pr-2 [.dev_.dev-head_&]:pl-2.5 [&>svg:last-child]:opacity-70" aria-haspopup="menu" aria-expanded={addAnchor !== undefined} onClick={(e) => onAdd(e.currentTarget)}>
            Add
            <Icon name="arrow-down-01" size={12} />
          </Button>
        </DevHead>
        {status && <p className="dev-home-status mt-6 mx-0 mb-0 text-muted-foreground" role="status">{status}</p>}

        {shown && shown.length > 0 && (
          <section className="dev-group [&_h3]:m-0 [&_h3]:text-body [&_h3]:leading-body [&_h3]:font-book [&_h3]:text-ink [.dev-tabs+[role='tabpanel']>&]:mt-2 mt-6" aria-label="Drafts">
            <h3>Drafts</h3>
            <ul className="dev-cards data-[view=list]:grid-cols-[1fr] data-[view=list]:gap-0.5 list-none mt-2 mx-0 mb-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-2" data-view={view}>
              {shown.map((a) => (
                <li key={a.id} className="dev-card relative min-w-0 [.dev_&>.icon-button]:right-3">
                  <button type="button" className="dev-card-open focus-visible:[outline:2px_solid_var(--ring)] focus-visible:-outline-offset-2 [.dev_.dev-cards[data-view='list']_&]:[--icon:28px] [.dev_.dev-cards[data-view='list']_&]:py-2 [.dev_.dev-cards[data-view='list']_&]:pr-11 [.dev_.dev-cards[data-view='list']_&]:pl-2.5 [.dev_.dev-cards[data-view='list']_&]:border-transparent [.dev-cards[data-view='list']_&_.icon-tile]:rounded-sm [.dev_&]:[--icon:36px] [.dev_&]:w-full [.dev_&]:flex [.dev_&]:items-center [.dev_&]:gap-3 [.dev_&]:py-3 [.dev_&]:pr-11 [.dev_&]:pl-3.5 [.dev_&]:border [.dev_&]:border-border [.dev_&]:rounded-lg [.dev_&]:text-foreground [.dev_&]:[transition:border-color_150ms_ease-in-out,background-color_150ms_ease-in-out] [.dev_&:hover]:border-[color-mix(in_srgb,var(--fg)_20%,transparent)] [.dev_&:hover]:bg-muted [&_.icon-tile]:rounded-md [&&.dev-card-open]:[.dev_&[aria-current='true']]:bg-muted" onClick={() => navigate(`/dev/${a.id}`)}>
                    <AppIcon name={a.name} icon={a.icon} appKey={a.id} />
                    <span className="dev-card-text min-w-0 flex flex-col [&>span]:overflow-hidden [&>span]:text-ellipsis [&>span]:whitespace-nowrap">
                      <span className="dev-card-title text-body leading-body font-book">{a.name}</span>
                      <span className="dev-card-desc text-ui leading-ui text-muted-foreground">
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
          <AppsEmpty title="No apps yet">Create one, drop an app file here, or have an agent build one.</AppsEmpty>
        ) : (
          shown?.length === 0 && repo.length === 0 && <p className="dev-home-none mt-6 mx-0 mb-0 text-muted-foreground">No apps match.</p>
        )}
        {repo.length > 0 && (
          <section className="dev-group [&_h3]:m-0 [&_h3]:text-body [&_h3]:leading-body [&_h3]:font-book [&_h3]:text-ink [.dev-tabs+[role='tabpanel']>&]:mt-2 mt-6" aria-label="Unpublished">
            <h3>Unpublished</h3>
            <StoreCards items={repo} view={view} opening={opening} onMenu={onStoreMenu} menuOpen={storeMenuOpen} />
          </section>
        )}
      </div>
    </div>
  );
}
