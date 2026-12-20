// Home's app grid, the App Store's list (src/store) and Home's sheets. Shared dialogs live in Dialog.tsx.
import { useEffect, useRef, useState } from "react";
import { IconButton, ghostButton } from "./Button";
import { Dialog, dialogActions } from "./Dialog";
import { Menu, MenuItem } from "./Menu";
import { AltoFace } from "./AltoFace";
import { AppIcon } from "./AppIcon";
import { Icon } from "./Icon";
import { Skeleton } from "./SkeletonReveal";
import { Tooltip } from "./Tooltip";
import { WIDGET_SLOT } from "./FileWidgets";
import type { HomeDrag } from "./useHomeDrag";
import { chooses } from "./useMarquee";
import { listApps } from "../lib/apps";
import { listAllLiveWorkers, purgeFile, restoreFile, trashFiles, type TrashFile } from "../lib/files";
import { daysLeft, TRASH_DAYS } from "../lib/live-workers/model";

/** One app on Home: its icon and name, opened by a click; its menu by a right-click or a long press. */
export interface AppsItem {
  key: string;
  /** One of the person's apps: its id, which a shell icon's key isn't ("files" is the Files app's). */
  appId?: string;
  name: string;
  icon?: string;
  appKey: string;
  /** Its state in a word, as a badge on its icon and before its line in the list: "Opening…". */
  status?: string;
  /** A store app: in your apps already (a check) or not yet (a plus). */
  added?: boolean;
  /** "Update available", with a badge. */
  update?: string;
  /** Picked on Home (a drag over the ground): ringed. */
  selected?: boolean;
  /** Home's apps: a press with Shift or ⌘ takes it in among the picked ones, or lets it go (useMarquee.ts), and opens nothing. */
  choose?: () => void;
  /** Open in a tab: a dot under it in the dock. */
  running?: boolean;
  /** One line under the name, in the App Store's list (AppList). */
  description?: string;
  open: () => void;
  /** In the App Store's list: a press on the card shows the app's details, and its button opens it. */
  details?: () => void;
  /** A press that may become a click: starts what opening takes (src/lib/opening.ts). */
  press?: () => void;
  /** The press ended without a click. */
  unpress?: () => void;
  /** Mouse hover intent over the tile. */
  hover?: () => void;
  /** Mouse left the tile without pressing. */
  unhover?: () => void;
  /** The app's menu at (x, y). */
  menu?: (x: number, y: number) => void;
  /** A folder on Home: its picture is a folder on a tile, where an app's is its icon. */
  folder?: true;
  /** A file on Home: its picture is its app's icon, small on a sheet, so it isn't taken for the app. */
  file?: true;
  /** Ask Alto, at the dock's end: its picture is Alto's face. */
  face?: true;
  /**
   * A file or a folder shown as a widget (lib/apps.ts HomePin), as a phone's home screen has one: in Home's grid, a
   * card over several cells (`size`) with its name under it. A file's card is the file itself: its frame is laid over
   * the card (components/FileWidgets.tsx finds it by its key), and until that shows the card is its skeleton, or says
   * it can't be shown (`state`). A folder's card lists what it holds (`rows`, the first few). The dock and the list
   * show it as any icon.
   */
  widget?: { size: "small" | "medium" | "large"; state?: "shown" | "failed"; rows?: Pick<AppsItem, "key" | "name" | "icon" | "appKey" | "folder" | "file">[] };
}

/** An item's picture: its app's icon; a folder's tile; or for a file, its app's icon on a sheet. */
function Tile({ a }: { a: Pick<AppsItem, "name" | "icon" | "appKey" | "folder" | "file" | "face"> }) {
  if (a.face)
    return (
      <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover face-tile" aria-hidden>
        <AltoFace size={52} />
      </span>
    );
  if (a.folder)
    return (
      <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover folder-tile" aria-hidden>
        <Icon name="folder-01" size={24} />
      </span>
    );
  const icon = <AppIcon name={a.name} icon={a.icon} appKey={a.appKey} />;
  return a.file ? (
    <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover file-tile" aria-hidden>
      {icon}
    </span>
  ) : (
    icon
  );
}

/** What a screen reader hears after an app's name: its waiting update, or whether a store app is in your apps. */
const note = (a: AppsItem) => (a.update ? "Update available" : a.added === undefined ? undefined : a.added ? "Added" : "Not added");

/** A store app's mark: a check once it is in your apps, a plus until then. */
function AddedMark({ added, size }: { added?: boolean; size: number }) {
  if (added === undefined) return null;
  return (
    <span className="added-mark" aria-hidden>
      <Icon name={added ? "tick-02" : "add-01"} size={size} />
    </span>
  );
}

/**
 * A long press on a phone opens a menu, like a right-click: a touch held 500 ms without moving calls `open`, and the
 * click that ends it opens nothing (`swallowClick`, true once).
 */
export function useLongPress() {
  const pressed = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  return {
    swallowClick() {
      const was = pressed.current;
      pressed.current = false;
      return was;
    },
    handlers(open?: (x: number, y: number) => void) {
      const stop = () => window.clearTimeout(timer.current);
      return {
        onPointerDown: (e: React.PointerEvent) => {
          pressed.current = false;
          if (e.pointerType !== "touch" || !open) return;
          const { clientX: x, clientY: y } = e;
          stop();
          timer.current = window.setTimeout(() => {
            pressed.current = true;
            open(x, y);
          }, 500);
        },
        onPointerUp: stop,
        onPointerCancel: stop,
        onPointerMove: (e: React.PointerEvent) => {
          if (e.pointerType === "touch" && (Math.abs(e.movementX) > 4 || Math.abs(e.movementY) > 4)) stop();
        },
      };
    },
  };
}

/**
 * Home's apps, and its dock (`label` "Dock"). Opening an app goes into it, or to its start page for a file-based
 * app (src/lib/files.ts, openApp). With `drag` (useHomeDrag), a drag moves an icon, and a touch held still opens
 * its menu through it (its onLift) in place of the long press here. `listRef`: the list, which the drag measures.
 * `end`: icons that stay at the list's end, past a line (the dock's Trash): no drag takes them, or lands after them.
 * `skeleton`: the same grid as its skeleton, each icon, widget card and name a placeholder where it is, while the page
 * loads again (pages/Dashboard.tsx): nothing in it can be pressed.
 */
export function AppGrid({ items, end = [], className = "", label = "Apps", drag: listDrag, listRef, skeleton }: {
  items: AppsItem[];
  end?: AppsItem[];
  className?: string;
  label?: string;
  drag?: HomeDrag;
  listRef?: React.Ref<HTMLUListElement>;
  skeleton?: boolean;
}) {
  const longPress = useLongPress();
  // In the dock, an icon's name is its Tooltip, at once, 32px above the icon: clear of it as it is grown under the
  // pointer (19px, styles.css .dock).
  const dock = className === "dock";
  return (
    <ul className={`app-grid ${className}`.trim()} aria-label={skeleton ? undefined : label} ref={skeleton ? undefined : listRef} inert={skeleton || undefined} aria-hidden={skeleton || undefined}>
      {[...items, ...end].map((a, at) => {
        // One at the end is not the drag's: it has no data-id, which is how useHomeDrag knows its cells.
        const fixed = at >= items.length;
        const drag = fixed || skeleton ? undefined : listDrag;
        const handlers = openHandlers(drag ? { ...a, menu: undefined } : a, longPress);
        // The dock holds icons only.
        const widget = dock ? undefined : a.widget;
        const button = (
          <button
            type="button"
            className={widget ? "app-icon app-widget" : "app-icon"}
            aria-label={dock ? a.name : undefined}
            aria-description={[note(a), a.running && "Open"].filter(Boolean).join(", ") || undefined}
            aria-pressed={a.selected || undefined}
            {...handlers}
            onClick={(e) => {
              if (a.choose && chooses(e)) {
                e.preventDefault();
                a.choose();
              } else if (drag?.consumeClick(e.detail)) e.preventDefault();
              else handlers.onClick(e);
            }}
            onPointerDown={(e) => {
              // A press that picks neither warms the app up nor starts a drag.
              if (a.choose && chooses(e)) return;
              handlers.onPointerDown(e);
              drag?.onPointerDown(a.key, e);
            }}
            onContextMenu={openHandlers(a, longPress).onContextMenu}
          >
            {skeleton ? (
              <>
                {widget ? (
                  <span className="widget-card">
                    <Skeleton width="100%" height="100%" radius={0} />
                  </span>
                ) : (
                  // Home's grid and dock as their skeleton (HomeSheets.tsx AppGrid skeleton): an icon's tile its size,
                  // a name's line under its middle.
                  <span className="icon-tile w-[var(--icon,72px)] place-items-center overflow-hidden relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover skeleton block flex-none bg-accent [animation:skeleton-pulse_900ms_ease-in-out_infinite_alternate] h-[var(--icon,72px)] rounded-[22.5%] motion-reduce:[animation:none]!" />
                )}
                {!dock && (
                  <span className="app-label">
                    <Skeleton width={Math.min(64, 12 + a.name.length * 5)} />
                  </span>
                )}
              </>
            ) : widget ? (
              // A widget: its card, and its name under it. Its own picture is the drag's, for what is in hand.
              <>
                <Tile a={a} />
                <span className={widget.rows ? "widget-card widget-list" : "widget-card"} {...{ [WIDGET_SLOT]: a.key }}>
                  {widget.rows ? (
                    widget.rows.length ? (
                      widget.rows.map((row) => (
                        <span key={row.key} className="widget-row">
                          <Tile a={row} />
                          <span>{row.name}</span>
                        </span>
                      ))
                    ) : (
                      <span className="widget-says">Nothing in it</span>
                    )
                  ) : widget.state === "failed" ? (
                    <span className="widget-says">Can't show this file</span>
                  ) : (
                    widget.state !== "shown" && <Skeleton width="100%" height="100%" radius={0} />
                  )}
                </span>
                <span className="app-label">{a.name}</span>
              </>
            ) : (
              <>
                <Tile a={a} />
                <AddedMark added={a.added} size={12} />
                {a.update && <span className="update-badge" aria-hidden="true" title={`Update available: ${a.update}`} />}
                {!dock && <span className="app-label">{a.name}</span>}
                {a.status && <span className="status-badge">{a.status}</span>}
              </>
            )}
          </button>
        );
        return (
          <li key={a.key} data-id={fixed ? undefined : a.key} data-widget={widget?.size} className={[fixed && "dock-end", a.face && "dock-chat", a.selected && "is-selected", a.running && "is-running", widget && "is-widget"].filter(Boolean).join(" ") || undefined}>
            {dock ? <Tooltip trigger={button} offset={32} delay={0}>{a.name}</Tooltip> : button}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Apps as cards, in the App Store, each drawn as a chat's Settings item is (SettingsCard.tsx) with a border for its
 * ground: the 36px icon, the name, one line under it, and a button: Open once it is added, Add until then. The card
 * itself shows the app's details where an item has them. Two columns where there is room. Home's own list is the same
 * rows in one card (styles.css .home-column): the icon, the name over what the app is, and at the row's end its menu.
 */
export function AppList({ items, label = "Apps" }: { items: AppsItem[]; label?: string }) {
  const longPress = useLongPress();
  return (
    <ul className="app-list" aria-label={label}>
      {items.map((a) => (
        <li key={a.key} className={a.selected ? "app-row is-selected" : "app-row"}>
          <button type="button" className="app-row-open" aria-description={note(a)} aria-pressed={a.details ? Boolean(a.selected) : undefined} {...openHandlers(a.details ? { ...a, open: a.details } : a, longPress)}>
            <span className="app-row-media">
              <Tile a={a} />
            </span>
            <span className="app-row-text">
              <span className="app-row-title">{a.name}</span>
              {(a.update || a.status || a.description) && (
                <span className={a.update ? "app-row-desc update" : "app-row-desc"}>
                  {a.update ? `Update available: ${a.update}` : [a.status, a.description].filter(Boolean).join(" · ")}
                </span>
              )}
            </span>
          </button>
          {a.added !== undefined && (
            <button type="button" className="button inline-flex items-center justify-center gap-1.5 h-auto py-1.5 px-4 border-0 rounded-full text-ui leading-ui font-book flex-none min-h-8 whitespace-nowrap [transition:background-color_150ms_ease-in-out] [&:is(:hover,_[aria-expanded='true']):not(:disabled)]:bg-foreground bg-muted text-inherit [&:hover:not(:disabled)]:bg-muted [&:hover:not(:disabled)]:[box-shadow:inset_0_0_0_100vmax_var(--hover)] focus-visible:[outline:2px_solid_var(--fg)] focus-visible:outline-offset-2 motion-reduce:[transition:none]! secondary" aria-label={`${a.added ? "Open" : "Add"} ${a.name}`} onClick={a.open}>
              {a.added ? "Open" : "Add"}
            </button>
          )}
          {/* Home's rows: what a right-click opens, for a finger and for who doesn't know to right-click. */}
          {a.menu && (
            <IconButton
              size="sm"
              icon="more-horizontal"
              className="app-row-more"
              label={`${a.name}: more`}
              aria-haspopup="menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                a.menu!(r.left, r.bottom + 4);
              }}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Apps while they load: placeholders in the shape of the list's rows (the App Store), or of the grid's icons and names (Home). */
export function AppsSkeleton({ view }: { view: "list" | "grid" }) {
  const widths = [72, 96, 64, 88, 80, 104];
  return view === "grid" ? (
    <ul className="app-grid home-grid">
      {[...widths, 72, 88].map((w, i) => (
        <li key={i} className="app-icon">
          <Skeleton width="var(--icon)" height="var(--icon)" radius="22.5%" />
          <Skeleton width={w * 0.6} />
        </li>
      ))}
    </ul>
  ) : (
    <ul className="app-list">
      {widths.map((w, i) => (
        <li key={i} className="app-row">
          <Skeleton width={36} height={36} radius={10} />
          <span className="app-row-text skeleton-lines">
            <Skeleton width={w} />
            <Skeleton width={w + 80} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** An app's open, menu (right-click, long press) and warm-up (press, hover) on whatever opens it. */
function openHandlers(a: AppsItem, longPress: ReturnType<typeof useLongPress>) {
  const lp = longPress.handlers(a.menu);
  return {
    onClick: (e: React.MouseEvent) => {
      if (longPress.swallowClick()) return e.preventDefault();
      a.open();
    },
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      if (!a.menu) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      a.menu(e.clientX || r.left + r.width / 2, e.clientY || r.bottom);
    },
    onPointerMove: (e: React.PointerEvent) => {
      lp.onPointerMove(e);
      if (e.pointerType === "mouse" && e.buttons === 0) a.hover?.();
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && e.buttons === 0) a.unhover?.();
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button === 0) a.press?.();
      lp.onPointerDown(e);
    },
    onPointerUp: lp.onPointerUp,
    onPointerCancel: () => {
      lp.onPointerCancel();
      a.unhover?.();
      a.unpress?.();
    },
  };
}

/**
 * Trash: the files the person deleted, after aiellie.apps' Apps (apps/apps/src/system.tsx Trash), in the dialog New app
 * has here (StartDialog.tsx): a card each, with its app and its days left. A press puts it back; at its corner, a menu
 * with that and Delete now.
 */
export function TrashSheet({
  files,
  onClose,
  onRestore,
  onPurge,
}: {
  files: TrashFile[];
  onClose: () => void;
  onRestore: (t: TrashFile) => Promise<void>;
  onPurge: (t: TrashFile) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const now = Date.now();
  const restore = (t: TrashFile) => void onRestore(t).then(() => setError(null), (e: Error) => setError(e.message));
  return (
    <Dialog className="new-app app-info" dismissOnBackdrop onClose={onClose} aria-labelledby="trash-title">
      <div className="new-app-scroll">
        <IconButton icon="cancel-01" label="Close" className="new-app-close" onClick={onClose} />
        <header className="new-app-head">
          <img src="/icons/trash.svg" alt="" width={20} height={20} draggable={false} />
          <h2 id="trash-title">Trash</h2>
        </header>
        <p className="trash-note">
          {files.length === 0 ? "The Trash is empty. A file you delete can be put back from here." : `Files here are deleted for good after ${TRASH_DAYS} days. A press puts one back.`}
        </p>
        {error && (
          <p className="new-app-problem" role="alert">
            {error}
          </p>
        )}
        {files.length > 0 && (
          <ul className="new-app-cards" aria-label="Deleted files">
            {files.map((t) => {
              const left = daysLeft(t.deleted, now);
              return (
                <li key={t.key} data-file={t.key}>
                  <button type="button" aria-label={`Put back ${t.title}`} onClick={() => restore(t)}>
                    <span className="new-app-card" aria-hidden>
                      <AppIcon name={t.app.name} icon={t.app.icon} appKey={t.app.key} />
                    </span>
                    {t.title}
                    <small>{`${t.app.name}, ${left === 1 ? "1 day left" : `${left} days left`}`}</small>
                  </button>
                  <TrashMore file={t} onRestore={() => restore(t)} onPurge={() => onPurge(t)} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** At a deleted file's card's corner: put it back, or delete it now. */
function TrashMore({ file, onRestore, onPurge }: { file: TrashFile; onRestore: () => void; onPurge: () => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={trigger} type="button" className="app-info-more" aria-label={`More for ${file.title}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more-horizontal" />
      </button>
      {open && (
        <Menu label={file.title} anchor={trigger.current} align="end" onClose={() => setOpen(false)}>
          <MenuItem icon="arrow-left-01" onClick={onRestore}>
            Put back
          </MenuItem>
          <MenuItem icon="delete-02" danger onClick={onPurge}>
            Delete now
          </MenuItem>
        </Menu>
      )}
    </>
  );
}

/**
 * Are you sure? For deleting data. An onConfirm that answers a promise keeps the dialog up while it runs, its action
 * saying `busy` (else its own name) and nothing else to press, so a slow delete never reads as one that did nothing;
 * the caller closes it when that settles.
 */
export function ConfirmDialog({
  title,
  text,
  action,
  busy,
  onClose,
  onConfirm,
}: {
  title: string;
  text: string;
  action: string;
  busy?: string;
  onClose: () => void;
  onConfirm: () => void | Promise<unknown>;
}) {
  const [running, setRunning] = useState(false);
  return (
    <Dialog
      className="sheet [--dialog-width:420px] [&>form:not(.dialog-actions)]:mt-5"
      role="alertdialog"
      dismissOnBackdrop={!running}
      onCancel={(e) => running && e.preventDefault()}
      onClose={onClose}
      heading={title}
      description={<p>{text}</p>}
      actions={
        <>
          <button className={ghostButton} autoFocus disabled={running}>
            Cancel
          </button>
          <button
            type="button"
            className="danger"
            disabled={running}
            aria-busy={running}
            onClick={() => {
              const run = onConfirm();
              if (!run) return;
              setRunning(true);
              void run.finally(() => setRunning(false));
            }}
          >
            {running ? (busy ?? action) : action}
          </button>
        </>
      }
    />
  );
}

/** Open by URL, in Home's Add menu. */
export function AddAppSheet({ onClose, onSubmit }: { onClose: () => void; onSubmit: (value: string) => Promise<void> }) {
  const copy = OPEN_BY_URL;
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The design system's TextField: a failed try shakes the field once, turns its edge red and slides the message in
  // under it. The next keystroke clears it.
  const field = useRef<HTMLLabelElement>(null);
  const fail = (message: string) => {
    setError(message);
    setBusy(false);
    const el = field.current;
    if (!el) return;
    el.classList.remove("shaking");
    void el.offsetWidth;
    el.classList.add("shaking");
    el.querySelector("input")?.focus();
  };
  return (
    <Dialog
      ref={dialog}
      className="sheet [--dialog-width:420px] [&>form:not(.dialog-actions)]:mt-5"
      dismissOnBackdrop
      onClose={onClose}
      heading={copy.heading}
      description={<p>{copy.description}</p>}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !value.trim()) return;
          setBusy(true);
          setError(null);
          onSubmit(value.trim()).then(
            () => dialog.current?.close(),
            (err: unknown) => fail(err instanceof Error ? err.message : String(err)),
          );
        }}
      >
        <label ref={field} className="app-field" data-invalid={error ? "" : undefined}>
          <Icon name="link-01" />
          <input
            type="text"
            inputMode="url"
            autoFocus
            aria-label={copy.label}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "app-field-error" : undefined}
            placeholder={copy.placeholder}
            value={value}
            readOnly={busy}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="url"
          />
        </label>
        {error && (
          <p id="app-field-error" className="app-field-error" role="alert">
            {error}
          </p>
        )}
        <div className={dialogActions}>
          <button type="button" className="ghost h-7 inline-flex items-center py-0 px-2.5 border border-transparent font-normal no-underline rounded-full hover:text-foreground hover:bg-hover bg-muted text-inherit [&:hover:not(:disabled)]:bg-muted [&:hover:not(:disabled)]:[box-shadow:inset_0_0_0_100vmax_var(--hover)]" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button disabled={busy || !value.trim()}>{busy ? "Opening…" : "Open"}</button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Home's Trash, wherever it opens (Home's dock, Developer's sidebar): the sheet, Restore, and Delete now after its
 * question. `files`: the page's own list of them, read again after each change through `onChanged`; without it, Trash
 * lists them itself while it shows.
 */
export function Trash({ files, onClose, onChanged, onError }: { files?: TrashFile[]; onClose: () => void; onChanged?: () => void; onError: (e: unknown) => void }) {
  const [listed, setListed] = useState<TrashFile[]>([]);
  const [purging, setPurging] = useState<TrashFile | null>(null);
  const [relist, setRelist] = useState(0);
  useEffect(() => {
    if (files) return;
    let stale = false;
    void Promise.all([listApps(), listAllLiveWorkers()]).then(
      ([apps, m]) => !stale && setListed(trashFiles(apps, m.trash, m.trashElsewhere)),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [files, relist]);
  const changed = () => {
    setRelist((n) => n + 1);
    onChanged?.();
  };
  return purging ? (
    <ConfirmDialog
      key={purging.key}
      title={`Delete ${purging.title} now?`}
      text="It's deleted for good, for everyone who had access. This can't be undone."
      action="Delete now"
      onClose={() => setPurging(null)}
      onConfirm={() => {
        setPurging(null);
        void purgeFile(purging).then(changed, onError);
      }}
    />
  ) : (
    <TrashSheet files={files ?? listed} onClose={onClose} onRestore={(t) => restoreFile(t).then(changed)} onPurge={setPurging} />
  );
}

interface SheetCopy {
  heading: string;
  description: string;
  label: string;
  placeholder: string;
}

const OPEN_BY_URL: SheetCopy = {
  heading: "Open by URL",
  description: "A web app hosted on its own server, with a web app manifest. It runs in its own sandbox, like any app.",
  label: "App URL",
  placeholder: "https://example.com/app/",
};
