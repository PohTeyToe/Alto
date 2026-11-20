import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { AppInfo } from "../components/AppInfo";
import {
  AppsSheet,
  BuiltinSheet,
  ConfirmDialog,
  LauncherSheet,
  Menu,
  OPEN_URL,
  OpenUrlSheet,
  type AppsItem,
  type MenuItem,
} from "../components/HomeSheets";
import { openRemoteApp } from "../lib/remote-apps";
import { downloadApp, getApp, installFromUrl, listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { useStoreAccess } from "../lib/catalog";
import { useAccount } from "../lib/cloud";
import { onHostsChanged } from "../lib/actors/saved-hosts";
import type { ActorEntry } from "../lib/actors/hosts";
import { DEVICE, homeFiles, hostLabel, listAllActors, newFile, openApp, openHomeFile, type HomeFile } from "../lib/files";
import { deleteGrain, listGrains, onGrainsChanged, removeAppWithFiles, type Grain } from "../lib/grains";
import { eraseAppData, markOpenStart } from "../lib/sandbox";
import { releaseLabel } from "../lib/swbn/release";
import { useTabs } from "../lib/tabs";
import { desktop, isBrowserId, isTerminalId, newBrowserId, newTerminalId, STORE_ID } from "../terminal/bridge";

/** How long ago, tersely: "now", "5m", "3h", "2d", or a date. */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type Sheet =
  | { kind: "apps" }
  | { kind: "launcher"; appId: string }
  | { kind: "info"; appId: string }
  | { kind: "open-url" }
  | { kind: "builtin"; app: Builtin["key"] }
  | { kind: "confirm"; title: string; text: string; action: string; run: () => Promise<void> };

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
  { key: "browser", name: "Browser", icon: "/icons/browser.svg", subtitle: "The web, in appOS", numbered: false, isOwn: isBrowserId, newId: newBrowserId },
  { key: "terminal", name: "Terminal", icon: "/icons/terminal.svg", subtitle: "A shell on this Mac", numbered: true, isOwn: isTerminalId, newId: newTerminalId },
];

/** The built-in apps this desktop build has. */
function builtinApps(): Builtin[] {
  const bridge = desktop();
  if (!bridge) return [];
  return BUILTINS.filter((b) => b.key === "terminal" || (b.key === "browser" && !!bridge.browser));
}

/**
 * Home: the user's files, from every host the shell is signed in to and this
 * device, newest first (src/lib/files.ts). Apps are behind Apps. `query`
 * filters by name (the canvas launcher's search, src/canvas/Launcher.tsx).
 */
export function Dashboard({ query = "" }: { query?: string } = {}) {
  const [apps, setApps] = useState<Map<string, AppSummary> | null>(null);
  const [grains, setGrains] = useState<Grain[]>([]);
  const [actors, setActors] = useState<Map<string, ActorEntry[]>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ items: MenuItem[]; label: string; x: number; y: number } | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const closeMenu = useCallback(() => setMenu(null), []);
  const builtins = builtinApps();
  const tabs = useTabs();
  // The App Store: only for members of the assistant-ui organization.
  const store = useStoreAccess();
  const account = useAccount().status;

  // This device's apps and files.
  useEffect(() => {
    let stale = false;
    const refresh = () =>
      void Promise.all([listApps(), listGrains()]).then(
        ([list, all]) => {
          if (stale) return;
          setApps(new Map(list.map((a) => [a.id, a])));
          setGrains(all);
        },
        (e: Error) => setError(e.message),
      );
    refresh();
    const offApps = onAppsChanged(refresh);
    const offGrains = onGrainsChanged(refresh);
    return () => {
      stale = true;
      offApps();
      offGrains();
    };
  }, []);

  // Every host's actors: again when apps, hosts or the sign-in change.
  useEffect(() => {
    let run = 0;
    const refresh = () => {
      const mine = ++run;
      void listAllActors().then((m) => mine === run && setActors(m), () => {});
    };
    refresh();
    const offApps = onAppsChanged(refresh);
    const offHosts = onHostsChanged(refresh);
    return () => {
      run++;
      offApps();
      offHosts();
    };
  }, [account]);

  const files = useMemo(() => homeFiles([...(apps?.values() ?? [])], grains, actors), [apps, grains, actors]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const go = (grainId: string) => {
    markOpenStart();
    navigate(`/apps/${grainId}`);
  };

  /** An app opened without a file: the home rule, else its only file, a new one, or its list. */
  const launch = (appId: string) =>
    openApp(appId).then((id) => (id ? go(id) : setSheet({ kind: "launcher", appId })), fail);

  // appOS's menu: Open by URL.
  useEffect(() => {
    const show = () => setSheet({ kind: "open-url" });
    window.addEventListener(OPEN_URL, show);
    return () => window.removeEventListener(OPEN_URL, show);
  }, []);

  // /?install=<url> gets an app and opens it (install links; the App Store uses the same path).
  const installUrl = params.get("install");
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!installUrl) return;
    setParams({}, { replace: true });
    if (handled.current.has(installUrl)) return;
    handled.current.add(installUrl);
    installFromUrl(installUrl).then(
      (app) => void openApp(app.id).then((id) => (id ? go(id) : setSheet({ kind: "launcher", appId: app.id })), fail),
      (e: Error) => setError(`Could not install ${installUrl}: ${e.message}`),
    );
  }, [installUrl, setParams]);

  function openBuiltin(b: Builtin) {
    if (!tabs.some(b.isOwn)) navigate(`/apps/${b.newId()}`);
    else setSheet({ kind: "builtin", app: b.key });
  }

  async function makeNew(appId: string) {
    const app = await getApp(appId);
    if (app) go(await newFile(app));
  }

  function confirmDelete(f: HomeFile) {
    const g = f.grain;
    if (!g) return;
    setSheet({
      kind: "confirm",
      title: `Delete ${f.title}?`,
      text: g.live ? "It leaves this device. Anyone with its link can still open it." : "Its data on this device is deleted. This can't be undone.",
      action: "Delete",
      run: () => deleteGrain(g.id, eraseAppData),
    });
  }

  function confirmRemoveApp(app: AppSummary) {
    setSheet({
      kind: "confirm",
      title: `Remove ${app.name}?`,
      text: "Its files on this device and their data are deleted. Files on your hosts stay there.",
      action: "Remove",
      run: () => removeAppWithFiles(app.id, eraseAppData),
    });
  }

  function appMenuItems(app: AppSummary): MenuItem[] {
    return [
      { label: "New", run: () => void makeNew(app.id).catch(fail) },
      { label: "Files", run: () => setSheet({ kind: "launcher", appId: app.id }) },
      { label: "App info", run: () => setSheet({ kind: "info", appId: app.id }) },
      ...(app.remote
        ? []
        : [{ label: "Download", run: () => void downloadApp(app.id).catch((e: Error) => setError(`Could not save ${app.name}: ${e.message}`)) }]),
      { separator: true, label: "Remove", danger: true, run: () => confirmRemoveApp(app) },
    ];
  }

  const q = query.trim().toLowerCase();
  const matches = (...names: (string | undefined)[]) => !q || names.some((n) => n?.toLowerCase().includes(q));
  const shownFiles = files.filter((f) => matches(f.title, f.app.name));

  const appItems: AppsItem[] = [
    ...[...(apps?.values() ?? [])].map(
      (a): AppsItem => ({
        key: a.id,
        name: a.name,
        icon: a.icon,
        appKey: a.key,
        update: a.updates?.available && releaseLabel(a.updates.available),
        open: () => {
          setSheet(null);
          void launch(a.id);
        },
        // Apps is modal (the page under it is inert): the menu replaces it.
        menu: (x, y) => {
          setSheet(null);
          setMenu({ label: a.name, x, y, items: appMenuItems(a) });
        },
      }),
    ),
    ...builtins.map(
      (b): AppsItem => ({
        key: `builtin:${b.key}`,
        name: b.name,
        icon: b.icon,
        appKey: b.key,
        open: () => {
          setSheet(null);
          openBuiltin(b);
        },
      }),
    ),
    ...(store
      ? [
          {
            key: "store",
            name: "App Store",
            icon: "/icons/store.svg",
            appKey: "store",
            open: () => {
              setSheet(null);
              navigate(`/apps/${STORE_ID}`);
            },
          },
        ]
      : []),
  ].filter((a) => matches(a.name));

  const infoApp = sheet?.kind === "info" ? apps?.get(sheet.appId) : undefined;
  const launcherApp = sheet?.kind === "launcher" ? apps?.get(sheet.appId) : undefined;

  return (
    <div className="home">
      {error && (
        <p className="error home-error" role="alert">
          {error}
        </p>
      )}
      <div className="home-head">
        <h2 id="files-title">Files</h2>
        <button type="button" className="ghost home-apps" aria-haspopup="dialog" onClick={() => setSheet({ kind: "apps" })}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            {[3, 8, 13].flatMap((x) => [3, 8, 13].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="currentColor" />))}
          </svg>
          Apps
        </button>
      </div>
      {/* A search finds apps too (the canvas launcher's "Search apps and files"). */}
      {q && appItems.length > 0 && (
        <ul className="app-grid home-found" aria-label="Apps">
          {appItems.map((a) => (
            <li key={a.key} data-id={a.key}>
              <button type="button" className="app-icon" onClick={a.open}>
                <AppIcon name={a.name} icon={a.icon} appKey={a.appKey} />
                <span className="app-label">{a.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {apps && shownFiles.length === 0 && !(q && appItems.length) && (
        <p className="home-empty">
          {q ? "Nothing matches." : apps.size === 0 ? "No files yet. Drag an app file here." : "No files yet. Open an app in Apps."}
        </p>
      )}
      {shownFiles.length > 0 && (
        <ul className="files" aria-labelledby="files-title">
          {shownFiles.map((f) => (
            <li key={f.key} className="file-row" data-file={f.key} data-host={f.host}>
              <button className="file-row-open" onClick={() => void openHomeFile(f).then(go, fail)}>
                <AppIcon name={f.app.name} icon={f.app.icon} appKey={f.app.key} />
                <span className="file-row-text">
                  <span className="file-row-title">{f.title}</span>
                  <span className="file-row-meta">
                    {[f.title !== f.app.name && f.app.name, f.workspace ? `${f.workspace.length} files` : hostLabel(f.host), f.at !== undefined && ago(f.at)].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
              <button
                className="ghost file-row-more"
                aria-label={`More for ${f.title}`}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({
                    label: f.title,
                    x: r.right - 160,
                    y: r.bottom + 4,
                    items: [
                      { label: "App info", run: () => setSheet({ kind: "info", appId: f.app.id }) },
                      ...(f.grain && (f.host === DEVICE || f.grain.live)
                        ? [{ separator: true, label: "Delete", danger: true, run: () => confirmDelete(f) }]
                        : []),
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
          ))}
        </ul>
      )}

      {menu && <Menu {...menu} onClose={closeMenu} />}
      {sheet?.kind === "apps" && <AppsSheet items={appItems} onClose={() => setSheet(null)} />}
      {infoApp && <AppInfo app={infoApp} onClose={() => setSheet(null)} />}
      {launcherApp && (
        <LauncherSheet
          app={launcherApp}
          files={files.filter((f) => f.app.id === launcherApp.id)}
          onClose={() => setSheet(null)}
          onOpen={(f) => {
            setSheet(null);
            void openHomeFile(f).then(go, fail);
          }}
          onNew={() => {
            setSheet(null);
            void makeNew(launcherApp.id).catch(fail);
          }}
          onDelete={(f) => confirmDelete(f)}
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
            go(g.id);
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
