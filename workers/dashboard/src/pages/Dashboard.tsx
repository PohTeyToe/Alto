import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { useAppFilePicker } from "../components/DropToInstall";
import { openRemoteApp } from "../lib/remote-apps";
import { Invited } from "../components/Invited";
import { useNavigate, useSearchParams } from "react-router";
import {
  AddAppSheet,
  AppGrid,
  AppsSkeleton,
  ConfirmDialog,
  StoreSheet,
  Trash,
  useLongPress,
  type AppsItem,
} from "../components/HomeSheets";
import { Icon } from "../components/Icon";
import { Menu, MenuItem, MenuSeparator } from "../components/Menu";
import { SkeletonReveal } from "../components/SkeletonReveal";
import { downloadApp, getApp, listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { filesForkConfirm, forkApp, forkConfirm, forkFiles, forkRefusal, ownedFiles } from "../lib/fork";
import { loadCatalog, useStoreAccess, type CatalogApp } from "../lib/catalog";
import { storeFilesApp, useOpenApp } from "../lib/use-open-app";
import { FILES_APP_DID } from "../lib/files-app";
import { AGENTS_DOCS } from "../name";
import { useAccount, type CloudTrashed } from "../lib/cloud";
import { onHostsChanged } from "../lib/live-workers/saved-hosts";
import type { LiveWorkerEntry, HostFile } from "../lib/live-workers/hosts";
import type { TrashEntry } from "../lib/backend";
import {
  homeFiles,
  listAllLiveWorkers,
  newFile,
  findOpen,
  openHomeFile,
  trashFiles,
  type HostName,
} from "../lib/files";
import { hiddenLiveWorkers, listLiveFiles, onLiveFilesChanged, removeAppConfirm, type LiveFile } from "../lib/live-files";
import { removeAppTimed } from "../lib/remove-app";
import { getSalt } from "../lib/origins";
import { openQuickOpen } from "../lib/sandbox";
import { hover, press, unhover, unpress } from "../lib/opening";
import { releaseLabel } from "../lib/swbn/release";

/** A menu at a point: Add's, from the ground; an app's, from its icon. */
type HomeMenu = { kind: "add"; x: number; y: number } | { kind: "app"; appId: string; x: number; y: number };

type Sheet =
  | { kind: "info"; appId: string }
  | { kind: "url" | "create" }
  | { kind: "trash" }
  | { kind: "confirm"; title: string; text: string; action: string; busy?: string; run: () => Promise<void> };

const sheetKeys = new WeakMap<object, number>();
let sheetCount = 0;
const sheetKey = (s: object) => sheetKeys.get(s) ?? (sheetKeys.set(s, ++sheetCount), sheetCount);

const AppInfo = lazy(() => import("../components/AppInfo").then((m) => ({ default: m.AppInfo })));
const CreateAppDialog = lazy(() => import("../components/CreateAppDialog"));

/**
 * Home, as a phone's home screen: the person's apps, an icon and a name each, and nothing over them. At the bottom,
 * Search (quick open, Layout.tsx) and the dock: the Files app, the App Store for its members
 * (workers/dashboard/store.ts; a sheet, which /?tab=store opens too), Developer (where drafts are until they are added
 * here) and Trash. A right-click or a long press on the ground opens Add's menu; on an app, the app's. Settings is in
 * the avatar's menu.
 */
export function Dashboard() {
  const [apps, setApps] = useState<Map<string, AppSummary> | null>(null);
  /** The store's catalog, or why it didn't load; a count that reads the catalog again. */
  const [catalog, setCatalog] = useState<CatalogApp[] | Error>();
  const [reread, setReread] = useState(0);
  const [liveFiles, setLiveFiles] = useState<LiveFile[]>([]);
  const [liveWorkers, setLiveWorkers] = useState<Map<string, LiveWorkerEntry[]>>(new Map());
  const [trash, setTrash] = useState<Map<string, TrashEntry[]>>(new Map());
  const [trashElsewhere, setTrashElsewhere] = useState<CloudTrashed[]>([]);
  const [others, setOthers] = useState<HostFile[]>([]);
  const [named, setNamed] = useState<Map<string, HostName>>(new Map());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [relist, setRelist] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<HomeMenu | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const appFile = useAppFilePicker();
  const navigate = useNavigate();
  const closeMenu = useCallback(() => setMenu(null), []);
  // The App Store: only for its members (workers/dashboard/store.ts). The address says when its sheet is up.
  const store = useStoreAccess();
  const [params, setParams] = useSearchParams();
  const inStore = store && params.get("tab") === "store";
  const showStore = (shown: boolean) => setParams((p) => (shown ? p.set("tab", "store") : p.delete("tab"), p), { replace: true });
  const account = useAccount().status;

  // This device's apps and files.
  useEffect(() => {
    let stale = false;
    const refresh = () =>
      void Promise.all([listApps(), listLiveFiles(), hiddenLiveWorkers()]).then(
        ([list, all, hide]) => {
          if (stale) return;
          setApps(new Map(list.map((a) => [a.id, a])));
          setLiveFiles(all);
          setHidden(hide);
        },
        (e: Error) => setError(e.message),
      );
    refresh();
    const offApps = onAppsChanged(refresh);
    const offLiveFiles = onLiveFilesChanged(refresh);
    return () => {
      stale = true;
      offApps();
      offLiveFiles();
    };
  }, []);

  const needsLiveWorkersNow = sheet?.kind === "info" || sheet?.kind === "trash";
  const [idleReady, setIdleReady] = useState(needsLiveWorkersNow);
  useEffect(() => {
    if (idleReady) return;
    if (needsLiveWorkersNow) {
      setIdleReady(true);
      return;
    }
    if (!apps) return;
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    let idleId: number | undefined;
    const timer = window.setTimeout(() => {
      if (ric) idleId = ric(() => setIdleReady(true), { timeout: 1000 });
      else setIdleReady(true);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      if (idleId !== undefined) {
        (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(idleId);
      }
    };
  }, [idleReady, needsLiveWorkersNow, apps]);

  const liveWorkersActive = idleReady || needsLiveWorkersNow;

  // Every host's LiveWorkers: after the local Apps grid paints (or immediately when Trash or App info shows),
  // and again when apps, hosts or the sign-in change.
  useEffect(() => {
    if (!liveWorkersActive) return;
    let run = 0;
    const refresh = () => {
      const mine = ++run;
      void listAllLiveWorkers().then((m) => {
        if (mine !== run) return;
        setLiveWorkers(m.actors);
        setTrash(m.trash);
        setTrashElsewhere(m.trashElsewhere);
        setOthers(m.others);
        setNamed(m.named);
      }, () => {});
    };
    refresh();
    const offApps = onAppsChanged(refresh);
    const offHosts = onHostsChanged(refresh);
    return () => {
      run++;
      offApps();
      offHosts();
    };
  }, [account, relist, liveWorkersActive]);

  const trashed = useMemo(() => trashFiles([...(apps?.values() ?? [])], trash, trashElsewhere), [apps, trash, trashElsewhere]);
  const files = useMemo(
    () => homeFiles([...(apps?.values() ?? [])], liveFiles, liveWorkers, new Set([...hidden, ...trashed.map((t) => t.key)]), others, named),
    [apps, liveFiles, liveWorkers, hidden, trashed, others, named],
  );

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const { go, goFromHere, launch, openFromStore, opening, storeList } = useOpenApp(fail);

  async function makeNew(appId: string) {
    // Made either way; opened only when the person is still where they asked.
    const open = goFromHere();
    const app = await getApp(appId);
    if (app) open(await newFile(app));
  }

  async function confirmRemoveApp(app: AppSummary) {
    const { local, ...ask } = await removeAppConfirm(app);
    // Removing erases the app's origin in a hidden sandbox frame first, which can take many seconds: the dialog stays
    // up meanwhile, saying so, and closes once the app is gone.
    setSheet({ kind: "confirm", ...ask, busy: "Removing…", run: () => removeAppTimed(app.id, local, "an app from Home") });
  }

  /** Fork: the app first, then its owner is asked about the original's files they own. */
  async function runFork(app: AppSummary) {
    const fork = await forkApp(app.id);
    const original = await getApp(app.id);
    const files = original ? await ownedFiles(original) : [];
    if (!files.length) return;
    setSheet({
      kind: "confirm",
      ...filesForkConfirm(files.length, fork),
      run: async () => {
        await forkFiles(app.id, files, fork.id);
        setRelist((n) => n + 1);
      },
    });
  }

  const appItem = (a: AppSummary): AppsItem => ({
    key: a.id,
    name: a.name,
    icon: a.icon,
    appKey: a.key,
    update: a.updates?.available && releaseLabel(a.updates.available),
    open: () => void launch(a.id),
    press: () => press(a.id, () => findOpen(a.id)),
    unpress: () => unpress(a.id),
    hover: () => hover(a.id, () => findOpen(a.id)),
    unhover: () => unhover(a.id),
    menu: (x, y) => setMenu({ kind: "app", appId: a.id, x, y }),
  });

  // The Files app is in the dock, not the grid: the one here, or for the App Store's members the store's, which the
  // first click adds.
  const filesApp = [...(apps?.values() ?? [])].find((a) => a.bundleId === FILES_APP_DID);
  const noFiles = Boolean(apps) && !filesApp;
  // The store's catalog: read each time the App Store shows, and for the dock's Files while none is here.
  useEffect(() => {
    if (!store || !(inStore || noFiles)) return;
    let stale = false;
    void loadCatalog().then(
      (list) => !stale && setCatalog(list),
      (e: Error) => !stale && setCatalog(e),
    );
    // Recover this install's salt while the person browses. Only an open contacts an app's origin.
    if (inStore && navigator.onLine) void getSalt().catch(() => {});
    return () => {
      stale = true;
    };
  }, [store, inStore, noFiles, reread]);
  const listed = Array.isArray(catalog) ? catalog : [];
  const storeFiles = storeFilesApp(listed);

  const items = [...(apps?.values() ?? [])].filter((a) => a !== filesApp).map(appItem);
  const inStoreList = storeList(inStore ? listed : [], apps?.values() ?? [], "");
  const storeItems: AppsItem[] = inStoreList.items.map(({ app: c, added, description, open }) => ({
    key: c.id,
    appKey: c.id,
    name: c.name,
    icon: c.icon,
    status: opening.includes(c.id) ? "Opening…" : undefined,
    added,
    description,
    open,
  }));

  const menuApp = menu?.kind === "app" ? apps?.get(menu.appId) : undefined;
  // The ground: Home but for what is on it. A right-click there, or a long press, opens Add's menu.
  const ground = useLongPress();
  const onGround = (e: { target: EventTarget }) => !(e.target as Element).closest("button, a, .dock, .home-invited");
  const held = ground.handlers((x, y) => setMenu({ kind: "add", x, y }));
  // From the keyboard, the menu key or Shift+F10 opens Add's menu too, wherever focus is on Home but an app (an app's
  // own icon opens its menu): under the focused element, or the dock's Search pill when nothing is focused. Never from
  // the header or a dialog over Home.
  useEffect(() => {
    if (sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
      const at = e.target instanceof Element ? e.target : document.body;
      // Only on Home itself (or with nothing focused): not the header, Settings or any other dialog over it.
      if ((at !== document.body && !at.closest(".home")) || document.querySelector("dialog[open]")) return;
      if (at.closest(".home-grid, .dock, [role=menu], [role=dialog], dialog, input, textarea, [contenteditable]")) return;
      e.preventDefault();
      const r = (at === document.body ? document.querySelector(".home-find") ?? at : at).getBoundingClientRect();
      setMenu({ kind: "add", x: r.left, y: r.top });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet]);

  const dockItems: AppsItem[] = [
    ...(filesApp
      ? [appItem(filesApp)]
      : store && storeFiles
        ? [{ key: "files", name: storeFiles.name, icon: storeFiles.icon, appKey: storeFiles.id, open: () => openFromStore(storeFiles) }]
        : []),
    ...(store ? [{ key: "store", name: "App Store", icon: "/icons/store.svg", appKey: "store", open: () => showStore(true) }] : []),
    { key: "developer", name: "Developer", icon: "/icons/developer.svg", appKey: "developer", open: () => navigate("/dev") },
    { key: "trash", name: "Trash", icon: "/icons/trash.svg", appKey: "trash", open: () => setSheet({ kind: "trash" }) },
  ];

  const infoApp = sheet?.kind === "info" ? apps?.get(sheet.appId) : undefined;

  return (
    <div
      className="home"
      onContextMenu={(e) => {
        if (!onGround(e)) return;
        e.preventDefault();
        setMenu({ kind: "add", x: e.clientX, y: e.clientY });
      }}
      onPointerDown={(e) => onGround(e) && held.onPointerDown(e)}
      onPointerUp={held.onPointerUp}
      onPointerCancel={held.onPointerCancel}
      onPointerMove={held.onPointerMove}
    >
      {error && (
        <p className="error home-error" role="alert">
          {error}
        </p>
      )}
      <Invited account={account} onAccepted={() => setRelist((n) => n + 1)} />
      <SkeletonReveal loading={!apps && !error} skeleton={<AppsSkeleton view="grid" />}>
        {items.length > 0 && <AppGrid items={items} className="home-grid" />}
        {apps && !items.length && <p className="home-empty">No apps yet. Drag an app file here, or make one in Developer.</p>}
      </SkeletonReveal>

      <div className="dock-area">
        <button type="button" className="home-find" onClick={openQuickOpen}>
          <Icon name="search-01" size={12} />
          Search
        </button>
        <AppGrid items={dockItems} className="dock" label="Dock" />
      </div>
      {appFile.input}

      {menu?.kind === "add" && (
        <Menu label="Add" x={menu.x} y={menu.y} onClose={closeMenu}>
          <MenuItem icon="add-01" onClick={() => setSheet({ kind: "create" })}>Create…</MenuItem>
          <MenuItem icon="git-branch" onClick={() => window.open(AGENTS_DOCS, "_blank", "noopener,noreferrer")}>Build with agents</MenuItem>
          <MenuSeparator />
          <MenuItem icon="file-01" onClick={appFile.pick}>App file…</MenuItem>
          <MenuItem icon="link-01" onClick={() => setSheet({ kind: "url" })}>Open by URL…</MenuItem>
        </Menu>
      )}
      {menuApp && (
        <Menu label={menuApp.name} x={menu!.x} y={menu!.y} onClose={closeMenu}>
          <MenuItem icon="add-01" onClick={() => void makeNew(menuApp.id).catch(fail)}>New</MenuItem>
          <MenuItem icon="information-circle" onClick={() => setSheet({ kind: "info", appId: menuApp.id })}>App info</MenuItem>
          {!menuApp.remote && (
            <MenuItem
              icon="download-01"
              onClick={() => void downloadApp(menuApp.id).catch((e: Error) => setError(`Could not save ${menuApp.name}: ${e.message}`))}
            >
              Download
            </MenuItem>
          )}
          {!forkRefusal(menuApp) && (
            <MenuItem icon="git-fork" onClick={() => setSheet({ kind: "confirm", ...forkConfirm(menuApp), run: () => runFork(menuApp) })}>
              Fork…
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuItem icon="delete-02" danger onClick={() => void confirmRemoveApp(menuApp).catch(fail)}>Remove</MenuItem>
        </Menu>
      )}
      {infoApp && (
        <Suspense fallback={null}>
          <AppInfo
            app={infoApp}
            onClose={() => setSheet(null)}
            files={{
              files: files.filter((f) => f.app.id === infoApp.id),
              onOpen: (f) => {
                setSheet(null);
                void openHomeFile(f).then(go, fail);
              },
              onNew: () => {
                setSheet(null);
                void makeNew(infoApp.id).catch(fail);
              },
            }}
          />
        </Suspense>
      )}
      {sheet?.kind === "create" && (
        <Suspense>
          {/* A new app is a draft: it opens in Developer, and is on Home once it is added from there. */}
          <CreateAppDialog
            onClose={() => setSheet(null)}
            onSubmit={async (name, made) => {
              const { createDevApp } = await import("../lib/dev-apps");
              navigate(`/dev/${(await createDevApp(name, "html", made)).id}`);
            }}
          />
        </Suspense>
      )}
      {sheet?.kind === "url" && <AddAppSheet onClose={() => setSheet(null)} onSubmit={async (url) => go((await openRemoteApp(url)).id)} />}
      {inStore && (
        <StoreSheet
          items={catalog instanceof Error ? catalog : catalog && storeItems}
          empty={inStoreList.empty}
          onRetry={() => (setCatalog(undefined), setReread((n) => n + 1))}
          onClose={() => showStore(false)}
        />
      )}
      {sheet?.kind === "trash" && (
        <Trash files={trashed} onClose={() => setSheet(null)} onChanged={() => setRelist((n) => n + 1)} onError={fail} />
      )}
      {sheet?.kind === "confirm" && (
        <ConfirmDialog
          // Each confirm is its own dialog: a closing one's late close event never closes the next.
          key={sheetKey(sheet)}
          title={sheet.title}
          text={sheet.text}
          action={sheet.action}
          onClose={() => {
            const mine = sheet;
            setSheet((s) => (s === mine ? null : s));
          }}
          busy={sheet.busy}
          // Up until it's done; a run that asks something next (Fork's files) has put its own sheet up by then.
          onConfirm={() => {
            const mine = sheet;
            const done = () => setSheet((s) => (s === mine ? null : s));
            return mine.run().then(done, (e: unknown) => {
              done();
              fail(e);
            });
          }}
        />
      )}
    </div>
  );
}
