import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import {
  installFromUrl,
  listApps,
  onAppsChanged,
  removeApp,
  sourceLabel,
  type AppSummary,
} from "../lib/apps";
import { markOpenStart, sandboxOrigin } from "../lib/sandbox";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const LONG_PRESS_MS = 500;

interface MenuState {
  app: AppSummary;
  x: number;
  y: number;
}

export function Dashboard() {
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [info, setInfo] = useState<AppSummary | null>(null);
  const [params, setParams] = useSearchParams();
  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    const refresh = () =>
      listApps().then(setApps, (e: Error) => setError(e.message));
    void refresh();
    return onAppsChanged(refresh);
  }, []);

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

  // Long-press opens the menu on touch screens.
  const press = useRef<{ timer: number; fired: boolean } | null>(null);
  function onPointerDown(app: AppSummary, e: PointerEvent) {
    if (e.pointerType === "mouse") return;
    const { clientX: x, clientY: y } = e;
    press.current = {
      fired: false,
      timer: window.setTimeout(() => {
        if (press.current) press.current.fired = true;
        setMenu({ app, x, y });
      }, LONG_PRESS_MS),
    };
  }
  function cancelPress() {
    if (press.current && !press.current.fired) clearTimeout(press.current.timer);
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
        <ul className="app-grid">
          {apps.map((app) => (
            <li key={app.id}>
              <Link
                to={`/apps/${app.id}`}
                className="app-icon"
                onClick={(e) => {
                  if (press.current?.fired) {
                    e.preventDefault();
                    press.current = null;
                    return;
                  }
                  markOpenStart();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  cancelPress();
                  const rect = e.currentTarget.getBoundingClientRect();
                  // Keyboard-opened menus have no pointer position.
                  const x = e.clientX || rect.left + rect.width / 2;
                  const y = e.clientY || rect.bottom;
                  setMenu({ app, x, y });
                }}
                onPointerDown={(e) => onPointerDown(app, e)}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
              >
                <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
                <span className="app-label">{app.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {menu && (
        <AppMenu
          {...menu}
          onClose={closeMenu}
          onInfo={() => setInfo(menu.app)}
          onRemove={() => void removeApp(menu.app.id)}
        />
      )}
      {info && <AppInfo app={info} onClose={() => setInfo(null)} />}
    </div>
  );
}

function AppMenu({
  app,
  x,
  y,
  onClose,
  onInfo,
  onRemove,
}: MenuState & {
  onClose: () => void;
  onInfo: () => void;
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
        <h2 id="app-info-title">{app.name}</h2>
      </div>
      <dl>
        <dt>Source</dt>
        <dd>
          <code>{sourceLabel(app)}</code>
        </dd>
        <dt>Size</dt>
        <dd>{formatSize(app.size)}</dd>
        <dt>Installed</dt>
        <dd>{new Date(app.addedAt).toLocaleString()}</dd>
        <dt>Sandbox</dt>
        <dd>
          <code>{origin}</code>
        </dd>
      </dl>
      <form method="dialog">
        <button className="ghost">Done</button>
      </form>
    </dialog>
  );
}
