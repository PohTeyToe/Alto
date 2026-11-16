import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { useReorder } from "../components/useReorder";
import {
  installFromUrl,
  listApps,
  onAppsChanged,
  publisherLabel,
  removeApp,
  setAppOrder,
  sourceLabel,
  type AppSummary,
  appFileName,
  downloadApp,
} from "../lib/apps";
import { markOpenStart, sandboxOrigin } from "../lib/sandbox";
import { releaseLabel } from "../lib/swbn/release";
import type { UpdateMode } from "../lib/swbn/updates";
import {
  channelOptions,
  checkForUpdate,
  currentChannel,
  feedUrl,
  installUpdate,
  setChannel,
  setUpdateMode,
  takesUpdates,
  updateMode,
  updateStatus,
} from "../lib/updates";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface MenuState {
  app: AppSummary;
  x: number;
  y: number;
}

/** Keyboard move mode, started from the menu's Move item. */
interface MovingState {
  id: string;
  /** The order before the move, for Escape. */
  original: AppSummary[];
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

export function Dashboard() {
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [infoId, setInfoId] = useState<string | null>(null);
  // App info follows the live record, so update status changes show.
  const info = apps?.find((a) => a.id === infoId) ?? null;
  const [moving, setMoving] = useState<MovingState | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [params, setParams] = useSearchParams();
  const closeMenu = useCallback(() => setMenu(null), []);

  const saveOrder = useCallback((next: AppSummary[]) => {
    setApps(next);
    setAppOrder(next.map((a) => a.id)).catch((e: Error) =>
      setError(`Could not save the order: ${e.message}`),
    );
  }, []);

  const reorder = useReorder({
    items: apps ?? [],
    getId: (app) => app.id,
    onLift: (app, x, y) => setMenu({ app, x, y }),
    onDragStart: closeMenu,
    onReorder: saveOrder,
  });

  useEffect(() => {
    let stale = false;
    const refresh = () => {
      // An install mid-drag waits for the drop.
      if (reorder.busy()) {
        window.setTimeout(refresh, 250);
        return;
      }
      listApps().then(
        // Apps open only from a share link are not on the home screen.
        (list) => !stale && setApps(list.filter((a) => !a.temporary)),
        (e: Error) => setError(e.message),
      );
    };
    void refresh();
    const off = onAppsChanged(refresh);
    return () => {
      stale = true;
      off();
    };
  }, [reorder]);

  // /?install=<url> installs a bundle, for demos until the App Store exists.
  const installUrl = params.get("install");
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!installUrl) return;
    setParams({}, { replace: true });
    if (handled.current.has(installUrl)) return;
    handled.current.add(installUrl);
    installFromUrl(installUrl).catch((e: Error) =>
      setError(`Could not install ${installUrl}: ${e.message}`),
    );
  }, [installUrl, setParams]);

  // Keyboard move: arrows move the icon, Enter saves, Escape puts it back.
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const stepping = useRef(false);
  useLayoutEffect(() => {
    if (moving) links.current.get(moving.id)?.focus();
  }, [moving, apps]);

  function startMove(app: AppSummary) {
    if (!apps) return;
    setMoving({ id: app.id, original: apps });
    const i = apps.indexOf(app) + 1;
    setAnnouncement(
      `Moving ${app.name}, position ${i} of ${apps.length}. Use the arrow keys, Enter to save, Escape to cancel.`,
    );
  }

  function finishMove(save: boolean) {
    if (!moving || !apps) return;
    const app = apps.find((a) => a.id === moving.id);
    if (save) saveOrder(apps);
    else setApps(moving.original);
    setMoving(null);
    setAnnouncement(app ? `${app.name} ${save ? "moved" : "not moved"}.` : "");
  }

  function onMoveKey(app: AppSummary, e: ReactKeyboardEvent) {
    if (!apps || moving?.id !== app.id) return;
    const from = apps.indexOf(app);
    const cols = columnCount(reorder.gridRef.current);
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -cols,
      ArrowDown: cols,
    };
    if (e.key in step) {
      e.preventDefault();
      const to = Math.min(apps.length - 1, Math.max(0, from + step[e.key]));
      if (to === from) return;
      // React may move the focused node; don't treat that blur as leaving.
      stepping.current = true;
      flushSync(() => setApps(moveTo(apps, from, to)));
      links.current.get(app.id)?.focus();
      stepping.current = false;
      setAnnouncement(`${app.name}, position ${to + 1} of ${apps.length}.`);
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

  return (
    <div className="home">
      {error && (
        <p className="error home-error" role="alert">
          {error}
        </p>
      )}
      {apps && apps.length === 0 && (
        <p className="home-empty">Drag an app file here.</p>
      )}
      {apps && apps.length > 0 && (
        <ul className="app-grid" ref={reorder.gridRef}>
          {apps.map((app) => (
            <li key={app.id} data-id={app.id}>
              <Link
                ref={(el) => {
                  if (el) links.current.set(app.id, el);
                  else links.current.delete(app.id);
                }}
                to={`/apps/${app.id}`}
                className={`app-icon${moving?.id === app.id ? " is-moving" : ""}`}
                draggable={false}
                aria-describedby={moving?.id === app.id ? "move-hint" : undefined}
                aria-description={app.updates?.available ? "Update available" : undefined}
                onDragStart={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (reorder.consumeClick() || moving) {
                    e.preventDefault();
                    return;
                  }
                  markOpenStart();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  // A touch hold shows the menu itself, at the finger.
                  if (reorder.touchActive()) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  // Keyboard-opened menus have no pointer position.
                  const x = e.clientX || rect.left + rect.width / 2;
                  const y = e.clientY || rect.bottom;
                  setMenu({ app, x, y });
                }}
                onPointerDown={(e) => {
                  if (moving) finishMove(true);
                  reorder.onPointerDown(app.id, e);
                }}
                onKeyDown={(e) => onMoveKey(app, e)}
                onBlur={() => {
                  if (moving?.id === app.id && !stepping.current) finishMove(true);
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
          ))}
        </ul>
      )}
      <p id="move-hint" className="visually-hidden">
        Arrow keys move the app. Enter saves, Escape cancels.
      </p>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {menu && (
        <AppMenu
          {...menu}
          onClose={closeMenu}
          onInfo={() => setInfoId(menu.app.id)}
          onDownload={() =>
            void downloadApp(menu.app.id).catch((e: Error) => setError(`Could not save ${menu.app.name}: ${e.message}`))
          }
          onMove={() => startMove(menu.app)}
          onRemove={() => void removeApp(menu.app.id)}
        />
      )}
      {info && <AppInfo app={info} onClose={() => setInfoId(null)} />}
    </div>
  );
}

function AppMenu({
  app,
  x,
  y,
  onClose,
  onInfo,
  onDownload,
  onMove,
  onRemove,
}: MenuState & {
  onClose: () => void;
  onInfo: () => void;
  onDownload: () => void;
  onMove: () => void;
  onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useEffect(() => {
    const el = ref.current!;
    // Keep the menu on screen.
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.min(x, window.innerWidth - width - 8),
      top: Math.min(y, window.innerHeight - height - 8),
    });
    el.querySelector("button")?.focus();
    const onDown = (e: Event) => {
      if (!el.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
    };
  }, [x, y, onClose]);

  const item = (label: string, action: () => void, danger = false) => (
    <button
      role="menuitem"
      className={danger ? "danger" : undefined}
      onClick={() => {
        onClose();
        action();
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={app.name}
      style={{ left: pos.left, top: pos.top }}
    >
      {item("App info", onInfo)}
      {item("Download", onDownload)}
      {item("Move", onMove)}
      <hr />
      {item("Remove", onRemove, true)}
    </div>
  );
}

function AppInfo({ app, onClose }: { app: AppSummary; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const origin = sandboxOrigin(app.key);
  const publisher = publisherLabel(app);
  const identity = app.sandbox?.identity;
  return (
    <dialog
      ref={ref}
      className="app-info"
      aria-labelledby="app-info-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="app-info-head">
        <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
        <div>
          <h2 id="app-info-title">{app.name}</h2>
          <p className={`app-publisher${publisher.verified ? " verified" : ""}`}>{publisher.text}</p>
        </div>
      </div>
      {publisher.unsigned && (
        <p className="notice" data-testid="unsigned-note">
          No publisher signature. appOS signed it on this device so it can run in its own sandbox.
        </p>
      )}
      {app.problem && (
        <p className="error app-info-problem" role="alert">
          {app.problem}
        </p>
      )}
      {identity?.keysChanged && (
        <p className="notice" role="status">
          Keys changed: {app.bundleId} now lists different signing keys than when you installed it.
        </p>
      )}
      <dl>
        <dt>Source</dt>
        <dd>
          <code>{sourceLabel(app)}</code>
        </dd>
        <dt>Size</dt>
        <dd>{formatSize(app.size)}</dd>
        <dt>Installed</dt>
        <dd>{new Date(app.addedAt).toLocaleString()}</dd>
        {(app.version || app.build !== undefined) && (
          <>
            <dt>Version</dt>
            <dd data-testid="app-version">{releaseLabel(app)}</dd>
          </>
        )}
        <dt>DID</dt>
        <dd>
          <code title={`Origin: ${origin}`} data-origin={origin}>
            {app.bundleId}
          </code>
        </dd>
      </dl>
      {takesUpdates(app) && <AppUpdates app={app} />}
      <form method="dialog" className="app-info-actions">
        <button
          type="button"
          className="ghost"
          title={appFileName(app)}
          onClick={() => void downloadApp(app.id)}
        >
          Download
        </button>
        <button className="ghost">Done</button>
      </form>
    </dialog>
  );
}

const MODE_LABELS: Record<UpdateMode, string> = {
  auto: "Automatic",
  ask: "Ask first",
  off: "Off",
};

/** App info's Updates section, for apps that name an update manifest. */
function AppUpdates({ app }: { app: AppSummary }) {
  const [busy, setBusy] = useState(false);
  const u = app.updates;
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    void fn().finally(() => setBusy(false));
  };
  return (
    <section className="app-updates" aria-label="Updates">
      <h3>Updates</h3>
      <label className="app-updates-mode">
        Install updates
        <select
          value={updateMode(app)}
          onChange={(e) => void setUpdateMode(app.id, e.target.value as UpdateMode)}
        >
          {(Object.keys(MODE_LABELS) as UpdateMode[]).map((m) => (
            <option key={m} value={m}>
              {MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </label>
      <ChannelPicker app={app} run={run} busy={busy} />
      <p
        className={`app-updates-status${u?.lastError && !u.available && !u.pending ? " error" : ""}`}
        role="status"
        data-testid="update-status"
      >
        {updateStatus(app)}
      </p>
      {u?.updated && (
        <p className="app-updates-last" data-testid="update-last">
          Updated to {releaseLabel(u.updated)}
          {u.updated.from || u.updated.fromBuild !== undefined
            ? ` from ${releaseLabel({ version: u.updated.from, build: u.updated.fromBuild })}`
            : ""}{" "}
          on {new Date(u.updated.at).toLocaleString()}.
        </p>
      )}
      <div className="app-updates-actions">
        {u?.available && (
          <button disabled={busy} onClick={() => run(() => installUpdate(app.id))}>
            Update to {releaseLabel(u.available)}
          </button>
        )}
        <button
          className="ghost"
          disabled={busy}
          onClick={() => run(() => checkForUpdate(app.id, { manual: true }))}
        >
          {busy ? "Checking…" : "Check for updates"}
        </button>
      </div>
      <p className="app-updates-url">
        From <code>{feedUrl(app)}</code>
      </p>
    </section>
  );
}

const CUSTOM = "custom";

/**
 * The channel picker: the channels the manifest declares (stable is
 * appos.update), plus "Custom feed URL…" for development. Every feed goes
 * through the same URL rules and install checks.
 */
function ChannelPicker({ app, run, busy }: { app: AppSummary; run: (fn: () => Promise<unknown>) => void; busy: boolean }) {
  const options = channelOptions(app);
  const selected = currentChannel(app);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(app.updates?.customFeed ?? "");
  const showUrl = editing || selected === CUSTOM;
  return (
    <>
      <label className="app-updates-mode">
        Channel
        <select
          value={editing ? CUSTOM : selected}
          disabled={busy}
          onChange={(e) => {
            const value = e.target.value;
            if (value === CUSTOM) {
              setEditing(true);
              return;
            }
            setEditing(false);
            run(() => setChannel(app.id, { channel: value }));
          }}
        >
          {options.map((o) => (
            <option key={o.name} value={o.name}>
              {o.name[0].toUpperCase() + o.name.slice(1)}
            </option>
          ))}
          <option value={CUSTOM}>Custom feed URL…</option>
        </select>
      </label>
      {showUrl && (
        <form
          className="app-updates-feed"
          onSubmit={(e) => {
            e.preventDefault();
            setEditing(false);
            run(() => setChannel(app.id, { customFeed: url }));
          }}
        >
          <input
            type="url"
            aria-label="Feed URL"
            placeholder="https://example.com/app/updates.json"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
          />
          <button className="ghost" disabled={busy}>
            Use feed
          </button>
        </form>
      )}
    </>
  );
}
