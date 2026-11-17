// Home's menus and sheets: an app's launcher (its files, and New), a
// folder, the folder picker and a confirm dialog. Native <dialog>s, styled
// like App info.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AppIcon } from "./AppIcon";
import { useTabInfo } from "../lib/tabs";
import { useReorder } from "./useReorder";
import { publisherLabel, type AppSummary } from "../lib/apps";
import { grainTitle, moveOutOfFolder, renameFolder, setFolderApps, type Grain, type HomeEntry } from "../lib/grains";

/** Asks Home to show "Open by URL" (appOS's menu sends it). */
export const OPEN_URL = "appos:open-url";

export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
  /** A rule above this item. */
  separator?: boolean;
}

/** A context menu at (x, y), kept on screen. */
export function Menu({ label, items, x, y, onClose }: { label: string; items: MenuItem[]; x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useEffect(() => {
    const el = ref.current!;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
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

  // In <body>: on the canvas layout Home sits in a transformed window, which
  // would make position: fixed relative to that window.
  return createPortal(
    <div ref={ref} className="menu" role="menu" aria-label={label} style={{ left: pos.left, top: pos.top }}>
      {items.map((item) => (
        <div key={item.label} role="none">
          {item.separator && <hr />}
          <button
            role="menuitem"
            className={item.danger ? "danger" : undefined}
            onClick={() => {
              onClose();
              item.run();
            }}
          >
            {item.label}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** A modal sheet: opens on mount, closes on Escape or a click outside. */
function useSheet(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return {
    ref,
    onClose,
    onClick: (e: React.MouseEvent<HTMLDialogElement>) => {
      if (e.target === e.currentTarget) ref.current?.close();
    },
  };
}

/** An app's launcher: its files, newest first, and New. */
export function LauncherSheet({
  app,
  grains,
  onClose,
  onOpen,
  onNew,
  onDelete,
}: {
  app: AppSummary;
  grains: Grain[];
  onClose: () => void;
  onOpen: (g: Grain) => void;
  onNew: () => void;
  onDelete: (g: Grain) => void;
}) {
  const sheet = useSheet(onClose);
  const publisher = publisherLabel(app);
  return (
    <dialog {...sheet} className="app-info sheet launcher" aria-labelledby="launcher-title">
      <div className="app-info-head">
        <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
        <div>
          <h2 id="launcher-title">{app.name}</h2>
          <p className={`app-publisher${publisher.verified ? " verified" : ""}`}>{publisher.text}</p>
        </div>
      </div>
      {grains.length === 0 ? (
        <p className="sheet-empty">No files yet.</p>
      ) : (
        <ul className="file-list" aria-label={`${app.name} files`}>
          {grains.map((g) => (
            <li key={g.id}>
              <button className="file-open" onClick={() => onOpen(g)}>
                <span className="file-title">{grainTitle(g, app)}</span>
                <span className="file-meta">
                  {g.kind === "cloud" || g.live ? "Shared" : "On this device"}
                  {!g.kept && " · Recent"}
                </span>
              </button>
              <button className="ghost file-delete" aria-label={`Delete ${grainTitle(g, app)}`} onClick={() => onDelete(g)}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                  <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form method="dialog" className="app-info-actions">
        <button className="ghost">Done</button>
        <button type="button" onClick={onNew}>
          New
        </button>
      </form>
    </dialog>
  );
}

/** A built-in desktop app's launcher (Terminal, Browser): its open tabs, with New. */
export function BuiltinSheet({
  name,
  icon,
  subtitle,
  ids,
  numbered,
  onClose,
  onOpen,
  onNew,
}: {
  name: string;
  icon: string;
  subtitle: string;
  ids: string[];
  /** Rows are "Name 1", "Name 2"; otherwise each tab's own name. */
  numbered?: boolean;
  onClose: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const sheet = useSheet(onClose);
  return (
    <dialog {...sheet} className="app-info sheet launcher" aria-labelledby="builtin-title">
      <div className="app-info-head">
        <AppIcon name={name} icon={icon} appKey={name.toLowerCase()} />
        <div>
          <h2 id="builtin-title">{name}</h2>
          <p className="app-publisher">{subtitle}</p>
        </div>
      </div>
      {ids.length === 0 ? (
        <p className="sheet-empty">None open.</p>
      ) : (
        <ul className="file-list" aria-label={`Open ${name} windows`}>
          {ids.map((id, i) => (
            <BuiltinRow key={id} id={id} label={numbered ? `${name} ${i + 1}` : undefined} fallback={name} onOpen={onOpen} />
          ))}
        </ul>
      )}
      <form method="dialog" className="app-info-actions">
        <button className="ghost">Done</button>
        <button type="button" onClick={onNew}>
          New
        </button>
      </form>
    </dialog>
  );
}

function BuiltinRow({ id, label, fallback, onOpen }: { id: string; label?: string; fallback: string; onOpen: (id: string) => void }) {
  const info = useTabInfo(id);
  return (
    <li>
      <button className="file-open" onClick={() => onOpen(id)}>
        <span className="file-title">{label ?? info?.name ?? fallback}</span>
        <span className="file-meta">Open</span>
      </button>
    </li>
  );
}

type Folder = Extract<HomeEntry, { type: "folder" }>;

/**
 * A folder: its apps, a name to edit, drag to reorder, drag out of the
 * sheet to put an app back on Home.
 */
export function FolderSheet({
  folder,
  apps,
  rename = false,
  onClose,
  onOpenApp,
  onMenu,
  onError,
}: {
  folder: Folder;
  apps: AppSummary[];
  rename?: boolean;
  onClose: () => void;
  onOpenApp: (appId: string) => void;
  onMenu: (app: AppSummary, x: number, y: number) => void;
  onError: (e: unknown) => void;
}) {
  const sheet = useSheet(onClose);
  const [name, setName] = useState(folder.name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (rename) input.current?.select();
  }, [rename]);
  const save = () => {
    if (name.trim() !== folder.name) void renameFolder(folder.id, name).catch(onError);
  };
  const reorder = useReorder<AppSummary>({
    items: apps,
    getId: (a) => a.id,
    onLift: (a, x, y) => onMenu(a, x, y),
    onDragStart: () => {},
    onReorder: (next) => void setFolderApps(folder.id, next.map((a) => a.id)).catch(onError),
    outside: () => sheet.ref.current,
    onDropOutside: (a) => {
      // The last app out closes the folder (it's gone).
      if (apps.length <= 1) sheet.ref.current?.close();
      void moveOutOfFolder(a.id).catch(onError);
    },
  });
  return (
    <dialog {...sheet} className="app-info sheet folder" aria-label={folder.name}>
      <input
        ref={input}
        className="folder-name"
        aria-label="Folder name"
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
            input.current?.blur();
          }
        }}
      />
      <ul className="app-grid folder-grid" ref={reorder.gridRef}>
        {apps.map((app) => (
          <li key={app.id} data-id={app.id}>
            <a
              href={`/apps/${app.id}`}
              className="app-icon"
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              onPointerDown={(e) => reorder.onPointerDown(app.id, e)}
              onClick={(e) => {
                e.preventDefault();
                if (reorder.consumeClick()) return;
                onOpenApp(app.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (reorder.touchActive()) return;
                const r = e.currentTarget.getBoundingClientRect();
                onMenu(app, e.clientX || r.left + r.width / 2, e.clientY || r.bottom);
              }}
            >
              <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
              <span className="app-label">{app.name}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="sheet-hint">Drag an app out to put it back on Home.</p>
    </dialog>
  );
}

/** Where to move an app: one of the folders, or a new one. */
export function FolderPicker({
  folders,
  onClose,
  onPick,
}: {
  folders: Folder[];
  onClose: () => void;
  onPick: (folderId: string | undefined, name?: string) => void;
}) {
  const sheet = useSheet(onClose);
  const [name, setName] = useState("");
  return (
    <dialog {...sheet} className="app-info sheet picker" aria-labelledby="picker-title">
      <h2 id="picker-title">Move to folder</h2>
      {folders.length > 0 && (
        <ul className="file-list">
          {folders.map((f) => (
            <li key={f.id}>
              <button className="file-open" onClick={() => onPick(f.id)}>
                <span className="file-title">{f.name}</span>
                <span className="file-meta">{f.apps.length === 1 ? "1 app" : `${f.apps.length} apps`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="picker-new"
        onSubmit={(e) => {
          e.preventDefault();
          onPick(undefined, name.trim() || "Folder");
        }}
      >
        <input aria-label="New folder name" placeholder="New folder" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button>Create</button>
      </form>
    </dialog>
  );
}

/** Are you sure? For deleting data. */
export function ConfirmDialog({
  title,
  text,
  action,
  onClose,
  onConfirm,
}: {
  title: string;
  text: string;
  action: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const sheet = useSheet(onClose);
  return (
    <dialog {...sheet} className="app-info sheet confirm" role="alertdialog" aria-labelledby="confirm-title">
      <h2 id="confirm-title">{title}</h2>
      <p className="sheet-text">{text}</p>
      <form method="dialog" className="app-info-actions">
        <button className="ghost" autoFocus>
          Cancel
        </button>
        <button type="button" className="danger" onClick={onConfirm}>
          {action}
        </button>
      </form>
    </dialog>
  );
}

/** "Open by URL": an app a server hosts, with a Web App Manifest (decision 17). */
export function OpenUrlSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (url: string) => Promise<void> }) {
  const sheet = useSheet(onClose);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <dialog {...sheet} className="app-info sheet open-url" aria-labelledby="open-url-title">
      <h2 id="open-url-title">Open by URL</h2>
      <p className="sheet-text">An app its server hosts, with a web app manifest. It runs in its own sandbox, like any app.</p>
      <form
        className="picker-new"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          onOpen(url).then(
            () => sheet.ref.current?.close(),
            (err: unknown) => {
              setError(err instanceof Error ? err.message : String(err));
              setBusy(false);
            },
          );
        }}
      >
        <input
          type="text"
          inputMode="url"
          autoFocus
          aria-label="App URL"
          placeholder="https://example.com/app/"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="url"
        />
        <button disabled={busy || !url.trim()}>{busy ? "Opening…" : "Open"}</button>
      </form>
      {error && (
        <p className="error sheet-error" role="alert">
          {error}
        </p>
      )}
    </dialog>
  );
}
