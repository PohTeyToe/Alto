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

/** Home's grid of apps: as many cells across as fit, an icon over its name in each; a widget spans more. */
export const homeGrid = "home-grid [&.home-grid]:[--icon:64px] [&.home-grid]:grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] [&.home-grid]:gap-1 w-full max-w-180 [&.home-grid]:mx-auto [.home-grid>&]:contents [&&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] [&.home-grid.home-grid]:max-sm:[--icon:60px] [&.home-grid.home-grid]:max-sm:grid-cols-4";
/** The dock: the apps' icons on glass at the page's foot, growing under the pointer. */
export const dockGrid = "dock [&.app-grid]:[--icon:46px] [--dock-pad:7px] [--dock-gap:4px] [--glass:#7878801a] [--glass-low:#78788033] [--glass-light:#fffffff2] [--glass-rim:#ffffff8c] [--glass-shade:#00000024] [--dock-line:#00000012] [&.app-grid]:flex items-end [&.app-grid]:gap-0 max-w-full h-[calc(var(--icon)_+_2_*_var(--dock-pad))] [&.app-grid]:py-[var(--dock-pad)] [&.app-grid]:px-[calc(var(--dock-pad)_-_var(--dock-gap)_/_2)] rounded-[21px] [background:linear-gradient(var(--glass),var(--glass-low))] [box-shadow:inset_0_1.5px_0.5px_var(--glass-light),inset_0_0_0_1px_var(--glass-rim),inset_0_-14px_16px_-12px_var(--glass-light),inset_0_14px_20px_-16px_var(--glass-light),inset_0_0_22px_#ffffff40,0_0_0_0.5px_var(--glass-shade),0_2px_5px_#0000000f,0_16px_40px_var(--glass-shade)] [-webkit-backdrop-filter:blur(22px)_saturate(2.4)_brightness(1.06)] [backdrop-filter:blur(22px)_saturate(2.4)_brightness(1.06)] pointer-events-auto [&.app-grid]:[transition:padding_140ms_cubic-bezier(0.22,1,0.36,1)] dark:[&.app-grid]:[--glass:#ffffff29] dark:[&.app-grid]:[--glass-low:#ffffff0f] dark:[&.app-grid]:[--glass-light:#ffffff59] dark:[&.app-grid]:[--glass-rim:#ffffff24] dark:[&.app-grid]:[--glass-shade:#00000073] dark:[&.app-grid]:[--dock-line:#ffffff21] data-over:[--glass:#78788033] data-over:[--glass-low:#7878804d] dark:[&.app-grid[data-over]]:[--glass:#ffffff3d] dark:[&.app-grid[data-over]]:[--glass-low:#ffffff1f] [&_li]:[--grow:1] [&_li]:[--shift:0px] [&_li]:relative [&_li]:[flex:0_1_calc(var(--icon)_+_var(--dock-gap))] [&_li]:w-[calc(var(--icon)_+_var(--dock-gap))] [&_li]:min-w-0 [&_li]:py-0 [&_li]:px-[calc(var(--dock-gap)_/_2)] [&_li_.icon-tile]:w-full [&_li_.icon-tile]:h-auto [&_li_.icon-tile]:aspect-square [&_li_.icon-tile]:[scale:var(--grow)] [&_li_.icon-tile]:[translate:var(--shift)_0] [&_li_.icon-tile]:[transform-origin:50%_100%] [&_li_.icon-tile]:[transition:scale_140ms_cubic-bezier(0.22,1,0.36,1),translate_140ms_cubic-bezier(0.22,1,0.36,1),transform_0.16s_ease,filter_0.16s_ease,box-shadow_0.16s_ease] [&_li::after]:[translate:var(--shift)_0] [&_li::after]:[transition:translate_140ms_cubic-bezier(0.22,1,0.36,1)] [&_:is(.update-badge,_.status-badge)]:[translate:var(--shift)_0] [&.dock]:[&_:is(.update-badge,_.status-badge)]:[transition:translate_140ms_cubic-bezier(0.22,1,0.36,1)] [&_li:has(:focus-visible)]:[--grow:1.08] can-hover:[:root:not(.app-reordering)_&:has(li:hover)]:px-[calc(var(--dock-pad)_-_var(--dock-gap)_/_2_+_19px)] can-hover:[:root:not(.app-reordering)_&_li:hover]:[--grow:1.36] can-hover:[:root:not(.app-reordering)_&_li:hover~li]:[--shift:19px] can-hover:[&&.dock]:[:root:not(.app-reordering)_&_li:has(~_li:hover)]:[--shift:-19px] can-hover:[:root:not(.app-reordering)_&_li:hover+li+li]:[--grow:1.05] can-hover:[&.dock]:[:root:not(.app-reordering)_&_li:hover+li+li]:[--shift:18px] can-hover:[&&.dock]:[:root:not(.app-reordering)_&_li:has(+_li_+_li:hover)]:[--grow:1.05] can-hover:[&&.dock.dock]:[:root:not(.app-reordering)_&_li:has(+_li_+_li:hover)]:[--shift:-18px] can-hover:[:root:not(.app-reordering)_&_li:hover+li]:[--grow:1.16] can-hover:[&&.dock.dock]:[:root:not(.app-reordering)_&_li:hover+li]:[--shift:13px] can-hover:[&&.dock]:[:root:not(.app-reordering)_&_li:has(+_li:hover)]:[--grow:1.16] can-hover:[&&.dock.dock.dock]:[:root:not(.app-reordering)_&_li:has(+_li:hover)]:[--shift:-13px] motion-reduce:[transition:none]! [&.dock]:motion-reduce:[&_li_.icon-tile]:[transition:none]! [&.dock.dock]:motion-reduce:[&_li::after]:[transition:none]! [&.dock.dock.dock]:motion-reduce:[&_:is(.update-badge,_.status-badge)]:[transition:none]! empty:min-w-[calc(var(--icon)_+_2_*_var(--dock-pad))] empty:invisible [.app-reordering_&:empty]:visible";
/** An app's cell: its icon over its name; picked, it takes the blue of what is selected. */
const appIcon = "app-icon [.home-grid>li.is-selected_&]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] [.home-grid>li.is-selected_&]:[box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--kit-blue)_30%,transparent)] [.dock>li.is-selected_&]:relative [.dock>li.is-selected_&::after]:content-[''] [.dock>li.is-selected_&::after]:absolute [.dock>li.is-selected_&::after]:-inset-[1px] [.dock>li.is-selected_&::after]:rounded-[23%] [.dock>li.is-selected_&::after]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] [.dock>li.is-selected_&::after]:[box-shadow:inset_0_0_0_2px_var(--kit-blue)] [.dock>li.is-selected_&::after]:pointer-events-none [.dock>li.is-selected_&::after]:[scale:var(--grow)] [.dock>li.is-selected_&::after]:[translate:var(--shift)_0] [.dock>li.is-selected_&::after]:[transform-origin:50%_100%] [.dock>li.is-selected_&::after]:[transition:scale_140ms_cubic-bezier(0.22,1,0.36,1),translate_140ms_cubic-bezier(0.22,1,0.36,1)] [.dock_&]:w-full [.dock_button&]:gap-0 [.dock_button&]:p-0 flex flex-col items-center gap-2 p-1 rounded-md text-foreground no-underline outline-none [-webkit-touch-callout:none] select-none [-webkit-tap-highlight-color:transparent] [&_.icon-tile]:[transition:transform_0.16s_ease,filter_0.16s_ease,box-shadow_0.16s_ease] [&:hover_.icon-tile]:[filter:brightness(1.04)] [&:active_.icon-tile]:[transform:scale(0.96)] [&:focus-visible_.icon-tile]:[box-shadow:0_0_0_2px_var(--bg),0_0_0_4px_var(--muted)] h-auto w-full border-none [background:none] [font-family:inherit] text-[length:inherit] [font-style:inherit] leading-[inherit] font-normal cursor-pointer [.home-grid_&]:relative [.home-grid_&]:grid [.home-grid_&]:justify-items-center [.home-grid_&]:[align-content:start] [.home-grid_&]:gap-2.5 [.home-grid_&]:h-full [.home-grid_&]:pt-4 [.home-grid_&]:px-2 [.home-grid_&]:pb-3 [.home-grid_&]:rounded-[16px] [&&.app-icon]:[.home-grid_&]:[transition:background-color_80ms_ease-out] [.home-grid_&:is(:hover,_:focus-visible)]:bg-kit-hover [&&.app-icon]:[.home-grid_&:active]:bg-kit-press max-sm:[.home-grid_&]:px-0";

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
      <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover face-tile [&>svg]:block [&>svg]:w-[78%] [&>svg]:h-[78%]" aria-hidden>
        <AltoFace size={52} />
      </span>
    );
  if (a.folder)
    return (
      // A folder on Home (lib/apps.ts HomePin): a folder on a quiet tile, where an app has its icon.
      <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover folder-tile bg-muted [box-shadow:inset_0_0_0_1px_var(--tile-edge)] text-muted-foreground [&_svg]:w-1/2 [&_svg]:h-1/2" aria-hidden>
        <Icon name="folder-01" size={24} />
      </span>
    );
  const icon = <AppIcon name={a.name} icon={a.icon} appKey={a.appKey} />;
  return a.file ? (
    // A file on Home: its app's icon, small on a sheet, so it isn't taken for the app beside it.
    <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover file-tile [--sheet:var(--icon,72px)] bg-popover [box-shadow:inset_0_0_0_1px_var(--tile-edge)] [&>.icon-tile]:[--icon:calc(var(--sheet)_*_0.56)] [.dock_li_&>.icon-tile]:w-[56%] [.dock_li_&>.icon-tile]:[scale:none] [.dock_li_&>.icon-tile]:[translate:none]" aria-hidden>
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
    // A store app's mark: a check once it is in your apps, a plus until then. At the end of its list row; on its
    // icon's corner in a grid.
    <span className="added-mark flex-none inline-flex items-center justify-center w-7 h-7 text-muted-foreground [.home-grid_&]:absolute [.home-grid_&]:top-3 [.home-grid_&]:left-[calc(50%_+_var(--icon)_/_2_-_12px)] [.home-grid_&]:w-4.5 [.home-grid_&]:h-4.5 [.home-grid_&]:rounded-[50%] [.home-grid_&]:bg-background [.home-grid_&]:[box-shadow:0_0_0_1px_var(--tile-edge)] [.home-grid_&]:text-foreground" aria-hidden>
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
  // pointer (19px, the dock's own).
  const dock = className.split(/\s+/).includes("dock");
  return (
    <ul className={`app-grid [&>li:is([data-id='files'],_[data-id='store'],_[data-id='developer'],_[data-id='settings'],_[data-id='trash'],_[data-id='agents'],_.dock-end)_.icon-tile:not(.monogram)]:rounded-none [&>li:is([data-id='files'],_[data-id='store'],_[data-id='developer'],_[data-id='settings'],_[data-id='trash'],_[data-id='agents'],_.dock-end)_.icon-tile_img]:object-contain [--icon:72px] list-none m-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-[28px_8px] [&>li.is-dragging]:opacity-35 [&>li.is-lifted_.icon-tile]:[transform:scale(1.08)] max-sm:[--icon:60px] max-sm:grid-cols-[repeat(4,1fr)] max-sm:gap-[24px_4px] ${className}`.trim()} aria-label={skeleton ? undefined : label} ref={skeleton ? undefined : listRef} inert={skeleton || undefined} aria-hidden={skeleton || undefined}>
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
            className={widget ? `${appIcon} app-widget [.home-grid_&.app-icon]:w-full [.home-grid_&.app-icon]:grid-rows-[minmax(0,1fr)_auto] [.home-grid_&.app-icon]:justify-items-stretch [.home-grid_&.app-icon]:items-stretch [.home-grid_&.app-icon]:[align-content:stretch] [.home-grid_&.app-icon]:pt-2 [.home-grid_&.app-icon]:px-2 [.home-grid_&.app-icon]:pb-3 [&&.app-widget]:[&>.icon-tile]:absolute [&>.icon-tile]:inset-0 [&>.icon-tile]:m-auto [&>.icon-tile]:invisible` : appIcon}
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
                  // The card: a file's is the file itself, whose frame is laid over it (.widget-frame); a folder's
                  // lists what it holds.
                  <span className="widget-card overflow-hidden rounded-[22px] bg-popover grid min-h-0 shadow-menu text-left [&>.skeleton]:block">
                    <Skeleton width="100%" height="100%" radius={0} />
                  </span>
                ) : (
                  // Home's grid and dock as their skeleton (HomeSheets.tsx AppGrid skeleton): an icon's tile its size,
                  // a name's line under its middle.
                  <span className="icon-tile w-[var(--icon,72px)] place-items-center overflow-hidden relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover skeleton block flex-none bg-accent [animation:skeleton-pulse_900ms_ease-in-out_infinite_alternate] h-[var(--icon,72px)] rounded-[22.5%] motion-reduce:[animation:none]!" />
                )}
                {!dock && (
                  <span className="app-label max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-caption leading-caption [&>.skeleton]:my-[3px] [&>.skeleton]:mx-auto [.home-grid_&]:max-w-full [.home-grid_&]:text-[length:13px] [.home-grid_&]:font-normal [.home-grid_&]:leading-[18px] [.home-grid_.app-widget_&]:justify-self-center">
                    <Skeleton width={Math.min(64, 12 + a.name.length * 5)} />
                  </span>
                )}
              </>
            ) : widget ? (
              // A widget: its card, and its name under it. Its own picture is the drag's, for what is in hand.
              <>
                <Tile a={a} />
                <span className={widget.rows ? "widget-card overflow-hidden rounded-[22px] bg-popover grid min-h-0 shadow-menu text-left [&>.skeleton]:block widget-list [--icon:18px] grid-flow-col grid-rows-[repeat(5,auto)] [grid-auto-columns:minmax(0,1fr)] [align-content:start] gap-[10px_16px] p-4 [.home-grid>li[data-widget='large']_&]:grid-rows-[repeat(12,auto)]" : "widget-card overflow-hidden rounded-[22px] bg-popover grid min-h-0 shadow-menu text-left [&>.skeleton]:block"} {...{ [WIDGET_SLOT]: a.key }}>
                  {widget.rows ? (
                    widget.rows.length ? (
                      widget.rows.map((row) => (
                        <span key={row.key} className="widget-row flex items-center gap-2 min-w-0 text-[length:12px] leading-[16px] [&>span:last-child]:overflow-hidden [&>span:last-child]:text-ellipsis [&>span:last-child]:whitespace-nowrap">
                          <Tile a={row} />
                          <span>{row.name}</span>
                        </span>
                      ))
                    ) : (
                      <span className="widget-says place-self-center text-muted-foreground text-[length:12px] leading-[16px]">Nothing in it</span>
                    )
                  ) : widget.state === "failed" ? (
                    <span className="widget-says place-self-center text-muted-foreground text-[length:12px] leading-[16px]">Can't show this file</span>
                  ) : (
                    widget.state !== "shown" && <Skeleton width="100%" height="100%" radius={0} />
                  )}
                </span>
                <span className="app-label max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-caption leading-caption [&>.skeleton]:my-[3px] [&>.skeleton]:mx-auto [.home-grid_&]:max-w-full [.home-grid_&]:text-[length:13px] [.home-grid_&]:font-normal [.home-grid_&]:leading-[18px] [.home-grid_.app-widget_&]:justify-self-center">{a.name}</span>
              </>
            ) : (
              <>
                <Tile a={a} />
                <AddedMark added={a.added} size={12} />
                {a.update && <span className="update-badge absolute top-0 left-[calc(50%_+_var(--icon,72px)_/_2_-_10px)] w-3.5 h-3.5 border-2 border-background rounded-[50%] bg-badge [.home-grid_&]:top-3" aria-hidden="true" title={`Update available: ${a.update}`} />}
                {!dock && <span className="app-label max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-caption leading-caption [&>.skeleton]:my-[3px] [&>.skeleton]:mx-auto [.home-grid_&]:max-w-full [.home-grid_&]:text-[length:13px] [.home-grid_&]:font-normal [.home-grid_&]:leading-[18px] [.home-grid_.app-widget_&]:justify-self-center">{a.name}</span>}
                {a.status && <span className="status-badge absolute top-[calc(var(--icon)_-_13px)] py-px px-1.5 rounded-full bg-background [box-shadow:0_0_0_1px_var(--tile-edge)] text-foreground text-[length:11px] leading-[14px] font-book [.home-grid_&]:top-[calc(var(--icon)_+_3px)]">{a.status}</span>}
              </>
            )}
          </button>
        );
        return (
          <li key={a.key} data-id={fixed ? undefined : a.key} data-widget={widget?.size} className={[fixed && "dock-end [.dock_li+&]:ml-2.5 [.dock_li+&::before]:content-[''] [.dock_li+&::before]:absolute [.dock_li+&::before]:-left-1.5 [.dock_li+&::before]:bottom-[5px] [.dock_li+&::before]:w-px [.dock_li+&::before]:h-9 [.dock_li+&::before]:bg-(color:--dock-line) [.dock_li.dock-end+&]:ml-0 [.dock_li.dock-end+&::before]:content-[none]", a.face && "dock-chat [&_.icon-tile.skeleton]:rounded-[50%]", a.selected && "is-selected [.home-column_.app-list>&.app-row]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] [.home-column_.app-list>&.app-row]:[box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--kit-blue)_30%,transparent)] [.app-list>&.app-row]:bg-selected", a.running && "is-running [.dock_&::after]:content-[''] [.dock_&::after]:absolute [.dock_&::after]:left-[calc(50%_-_2px)] [.dock_&::after]:bottom-[calc(var(--dock-pad)_/_-2_-_2px)] [.dock_&::after]:w-1 [.dock_&::after]:h-1 [.dock_li&::after]:rounded-[50%] [.dock_&::after]:bg-ink-secondary", widget && "is-widget"].filter(Boolean).join(" ") || undefined}>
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
 * rows in one card: the icon, the name over what the app is, and at the row's end its menu.
 */
export function AppList({ items, label = "Apps" }: { items: AppsItem[]; label?: string }) {
  const longPress = useLongPress();
  return (
    // The App Store's apps as cards, each as the chat's Settings item (.settings-card) with a border for its ground: a
    // 36px icon, the name and one muted line, then Open or Add.
    <ul className="app-list [.home-column_&]:grid-cols-[1fr] [.home-column_&]:gap-0.5 [.home-column_&]:m-0 [.home-column_&]:p-1.5 [.home-column_&]:rounded-[16px] [.home-column_&]:bg-popover [.home-column_&]:shadow-menu [.home-column_&:empty]:hidden list-none mt-4 mx-0 mb-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-2" aria-label={label}>
      {items.map((a) => (
        <li key={a.key} className={a.selected ? "app-row [.home-column_&]:gap-0 [.home-column_&]:min-h-0 [.home-column_&]:py-0 [.home-column_&]:pr-1.5 [.home-column_&]:pl-0 [.home-column_&]:border-none [.home-column_&]:rounded-[10px] [.home-column_&:is(:hover,_:focus-within)]:bg-kit-hover min-h-0 border border-[color-mix(in_srgb,var(--fg)_7%,transparent)] rounded-lg gap-3 pr-3 [transition:background-color_80ms_ease-out] [.app-list>&:not(:has(>_.app-row-open))]:py-2.5 [.app-list>&:not(:has(>_.app-row-open))]:pr-3 [.app-list>&:not(:has(>_.app-row-open))]:pl-2.5 [.app-list>&:has(>_.app-row-open:hover)]:bg-muted flex items-center min-w-0 is-selected [.home-column_.app-list>&.app-row]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] [.home-column_&.app-row]:[box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--kit-blue)_30%,transparent)] [&.app-row]:bg-selected" : "app-row [.home-column_&]:gap-0 [.home-column_&]:min-h-0 [.home-column_&]:py-0 [.home-column_&]:pr-1.5 [.home-column_&]:pl-0 [.home-column_&]:border-none [.home-column_&]:rounded-[10px] [.home-column_&:is(:hover,_:focus-within)]:bg-kit-hover min-h-0 border border-[color-mix(in_srgb,var(--fg)_7%,transparent)] rounded-lg gap-3 pr-3 [transition:background-color_80ms_ease-out] [.app-list>&:not(:has(>_.app-row-open))]:py-2.5 [.app-list>&:not(:has(>_.app-row-open))]:pr-3 [.app-list>&:not(:has(>_.app-row-open))]:pl-2.5 [.app-list>&:has(>_.app-row-open:hover)]:bg-muted flex items-center min-w-0"}>
          <button type="button" className="app-row-open [.home-column_&]:[--icon:var(--row)] [.home-column_&]:gap-3 [.home-column_&]:py-1.5 [.home-column_&]:pr-2 [.home-column_&]:pl-1.5 [.home-column_&:focus-visible]:outline-none gap-3 py-2.5 pr-0 pl-2.5 rounded-[inherit] focus-visible:[outline-offset:0] focus-visible:rounded-[inherit] [--icon:36px] flex-1 min-w-0 h-auto flex items-center border-none [background:none] text-foreground [font-family:inherit] text-[length:inherit] [font-style:inherit] leading-[inherit] font-normal text-left cursor-pointer [-webkit-touch-callout:none] select-none focus-visible:[outline:2px_solid_var(--ring)]" aria-description={note(a)} aria-pressed={a.details ? Boolean(a.selected) : undefined} {...openHandlers(a.details ? { ...a, open: a.details } : a, longPress)}>
            <span className="app-row-media flex-none inline-flex">
              <Tile a={a} />
            </span>
            <span className="app-row-text flex-1 min-w-0 flex flex-col">
              <span className="app-row-title [.home-column_&]:text-[length:13px] [.home-column_&]:leading-[18px] overflow-hidden text-ellipsis whitespace-nowrap text-body leading-body font-normal">{a.name}</span>
              {(a.update || a.status || a.description) && (
                // What the app is, on one line: an app's description leads with a sentence short enough to fit
                // (Dashboard's snippet).
                <span className={a.update ? "app-row-desc [.home-column_&]:text-[length:12px] [.home-column_&]:leading-[16px] overflow-hidden text-ellipsis whitespace-nowrap text-ui leading-ui text-muted-foreground update [&.app-row-desc]:text-foreground" : "app-row-desc [.home-column_&]:text-[length:12px] [.home-column_&]:leading-[16px] overflow-hidden text-ellipsis whitespace-nowrap text-ui leading-ui text-muted-foreground"}>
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
            // Home's rows' menu button, the shell's IconButton: shown while the row is pointed at or has the focus,
            // and always where nothing points.
            <IconButton
              size="sm"
              icon="more-horizontal"
              className="app-row-more opacity-0 [&.app-row-more]:[transition:opacity_80ms_ease-out,background-color_150ms_ease-in-out,color_150ms_ease-in-out] [.app-row:is(:hover,_:focus-within)>&]:opacity-100 no-hover:opacity-100"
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
    // Home's apps, and the library's (the View menu's Library, in the same grid), laid out as aiellie.apps' Apps lays
    // its own (apps/apps/src/app.css .apps-grid): as many cells across as fit, each as wide as the room lets it be and
    // 4px from the next, an icon over its name. The whole cell is the app: it lights under the pointer, and a press
    // anywhere on it opens it or drags it; a band starts between the cells. In a column down the middle of Home, as
    // aiellie.apps' Apps has its own (apps/apps/src/app.css .column): six across at most, never off at the left of a
    // wide window. With no icons it takes no room, so what Home says instead is in the middle.
    <ul className="app-grid [&>li:is([data-id='files'],_[data-id='store'],_[data-id='developer'],_[data-id='settings'],_[data-id='trash'],_[data-id='agents'],_.dock-end)_.icon-tile:not(.monogram)]:rounded-none [&>li:is([data-id='files'],_[data-id='store'],_[data-id='developer'],_[data-id='settings'],_[data-id='trash'],_[data-id='agents'],_.dock-end)_.icon-tile_img]:object-contain list-none m-0 p-0 grid [&>li.is-dragging]:opacity-35 [&>li.is-lifted_.icon-tile]:[transform:scale(1.08)] max-sm:gap-[24px_4px] home-grid [--icon:64px] grid-cols-[repeat(auto-fill,minmax(calc(var(--icon)_+_40px),1fr))] [grid-auto-rows:calc(var(--icon)_+_62px)] gap-1 w-full max-w-180 mx-auto [.home-grid>&]:contents [&&.home-grid]:empty:hidden [&>li[data-widget]]:col-[span_2] [&>li[data-widget]]:row-[span_2] [&&.home-grid]:[&>li[data-widget='medium']]:col-[span_4] [&&.home-grid.home-grid]:[&>li[data-widget='large']]:col-[span_4] [&&.home-grid]:[&>li[data-widget='large']]:row-[span_4] max-sm:[--icon:60px] max-sm:grid-cols-4">
      {[...widths, 72, 88].map((w, i) => (
        <li key={i} className="app-icon [.home-grid>li.is-selected_&]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] [.home-grid>li.is-selected_&]:[box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--kit-blue)_30%,transparent)] [.dock>li.is-selected_&]:relative [.dock>li.is-selected_&::after]:content-[''] [.dock>li.is-selected_&::after]:absolute [.dock>li.is-selected_&::after]:-inset-[1px] [.dock>li.is-selected_&::after]:rounded-[23%] [.dock>li.is-selected_&::after]:bg-[color-mix(in_srgb,var(--kit-blue)_14%,transparent)] [.dock>li.is-selected_&::after]:[box-shadow:inset_0_0_0_2px_var(--kit-blue)] [.dock>li.is-selected_&::after]:pointer-events-none [.dock>li.is-selected_&::after]:[scale:var(--grow)] [.dock>li.is-selected_&::after]:[translate:var(--shift)_0] [.dock>li.is-selected_&::after]:[transform-origin:50%_100%] [.dock>li.is-selected_&::after]:[transition:scale_140ms_cubic-bezier(0.22,1,0.36,1),translate_140ms_cubic-bezier(0.22,1,0.36,1)] flex-col items-center rounded-md text-foreground no-underline outline-none [-webkit-touch-callout:none] select-none [-webkit-tap-highlight-color:transparent] [&_.icon-tile]:[transition:transform_0.16s_ease,filter_0.16s_ease,box-shadow_0.16s_ease] [&:hover_.icon-tile]:[filter:brightness(1.04)] [&:active_.icon-tile]:[transform:scale(0.96)] [&:focus-visible_.icon-tile]:[box-shadow:0_0_0_2px_var(--bg),0_0_0_4px_var(--muted)] relative grid justify-items-center [align-content:start] gap-2.5 h-full pt-4 px-2 pb-3 [.home-grid_&]:rounded-[16px] [&.app-icon.app-icon]:[transition:background-color_80ms_ease-out] [&:is(:hover,_:focus-visible)]:bg-kit-hover [.home-grid_&:active]:bg-kit-press max-sm:px-0">
          <Skeleton width="var(--icon)" height="var(--icon)" radius="22.5%" />
          <Skeleton width={w * 0.6} />
        </li>
      ))}
    </ul>
  ) : (
    <ul className="app-list [.home-column_&]:grid-cols-[1fr] [.home-column_&]:gap-0.5 [.home-column_&]:m-0 [.home-column_&]:p-1.5 [.home-column_&]:rounded-[16px] [.home-column_&]:bg-popover [.home-column_&]:shadow-menu [.home-column_&:empty]:hidden list-none mt-4 mx-0 mb-0 p-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-2">
      {widths.map((w, i) => (
        <li key={i} className="app-row [.home-column_&]:gap-0 [.home-column_&]:min-h-0 [.home-column_&]:py-0 [.home-column_&]:pr-1.5 [.home-column_&]:pl-0 [.home-column_&]:border-none [.home-column_&]:rounded-[10px] [.home-column_&:is(:hover,_:focus-within)]:bg-kit-hover min-h-0 border border-[color-mix(in_srgb,var(--fg)_7%,transparent)] rounded-lg gap-3 pr-3 [transition:background-color_80ms_ease-out] [.app-list>&:not(:has(>_.app-row-open))]:py-2.5 [.app-list>&:not(:has(>_.app-row-open))]:pr-3 [.app-list>&:not(:has(>_.app-row-open))]:pl-2.5 [.app-list>&:has(>_.app-row-open:hover)]:bg-muted flex items-center min-w-0">
          <Skeleton width={36} height={36} radius={10} />
          <span className="app-row-text flex-1 min-w-0 flex flex-col skeleton-lines">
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
    <Dialog className="new-app [--start-ground:#e9e7e8] [--start-edge:#ebebeb] [--start-tile:#0000000b] [--start-tile-2:#00000014] [--start-tile-3:#0000001f] [--start-card:#f3f3f3] [--start-card-edge:#0000000c] [--start-close:#7f7d7e] [&.dialog]:w-[min(800px,100vw_-_32px)] h-[min(560px,var(--vv-height,100dvh)_-_32px)] [&.dialog]:max-h-none m-auto [&.dialog]:p-0 overflow-hidden [&.dialog]:bg-(color:--start-ground) [&.dialog]:[box-shadow:inset_0_0_0_1px_var(--start-edge),0_0_0_0.5px_#0000001a,0_4px_4px_#0000000a,0_8px_12px_#00000003] dark:[&.dialog]:[--start-ground:#2b2b2c] dark:[&.dialog]:[--start-edge:#ffffff14] dark:[&.dialog]:[--start-tile:#ffffff12] dark:[&.dialog]:[--start-tile-2:#ffffff1c] dark:[&.dialog]:[--start-tile-3:#ffffff29] dark:[&.dialog]:[--start-card:#353536] dark:[&.dialog]:[--start-card-edge:#ffffff0f] dark:[&.dialog]:[--start-close:#9c9c9c] [&.dialog::backdrop]:bg-[#0000004d] max-xs:top-auto max-xs:right-0 max-xs:bottom-0 max-xs:left-0 [&.new-app.new-app]:max-xs:w-full max-xs:h-[calc(var(--vv-height,100dvh)_-_44px)] max-xs:m-0 max-xs:rounded-[20px_20px_0_0] max-xs:open:[animation:new-app-sheet-in_320ms_cubic-bezier(0.22,1,0.36,1)_backwards] app-info [&_small]:block [&_small]:text-muted-foreground [&_small]:text-[length:12.5px] [&_small]:leading-[17px] [&_button.ghost]:flex-none [&_button.ghost]:min-h-7 [&_button.ghost]:py-1 [&_button.ghost]:px-3 [&_button.ghost]:rounded-[999px] [&_button.ghost]:bg-(color:--start-tile) [&_button.ghost]:text-ink [&_button.ghost]:text-[length:13px] [&_button.ghost]:leading-[18px] [&_button.ghost]:whitespace-nowrap [&_button.ghost]:[transition:background-color_80ms_ease-out] [&_button.ghost:is(:hover,_:focus-visible):not(:disabled)]:bg-(color:--start-tile-2) [&_button.ghost:disabled]:text-ink-subtle" dismissOnBackdrop onClose={onClose} aria-labelledby="trash-title">
      <div className="new-app-scroll [&_button]:h-auto [&_button]:p-0 [&_button]:border-0 [&_button]:rounded-none [&_button]:[background:none] [&_button]:text-inherit [&_button]:[font-family:inherit] [&_button]:text-[length:inherit] [&_button]:[font-weight:inherit] [&_button]:[font-style:inherit] [&_button]:leading-[inherit] h-full pt-0 px-4 pb-6 [overflow:hidden_auto] [overscroll-behavior:contain] [scroll-padding:64px_0_24px] [scrollbar-color:var(--start-tile-2)_transparent] [scrollbar-width:thin] [container-type:inline-size] max-xs:pb-[calc(24px_+_env(safe-area-inset-bottom))]">
        <IconButton icon="cancel-01" label="Close" className="new-app-close [.new-app_&]:sticky z-2 top-3.5 float-right [.new-app_&]:w-8 [.new-app_&]:h-8 mt-3.5 -mr-0.5 -mb-10.5 ml-0 [.new-app_&]:rounded-[50%] [.new-app_&]:text-(color:--start-close) [.new-app_&:is(:hover,_:focus-visible)]:bg-(color:--start-tile) [&&.new-app-close]:[.new-app_&:active]:bg-(color:--start-tile-3)" onClick={onClose} />
        <header className="new-app-head flex items-center gap-2 m-0 text-[length:14px] [font-weight:inherit] leading-[20px] h-18 [&.new-app-head]:-ml-1 pb-4 [&.new-app-head]:[&_h2]:m-0 [&_h2]:[font-family:inherit] [&_h2]:text-[length:inherit] [&_h2]:[font-weight:inherit] [&_h2]:[font-style:inherit] [&_h2]:leading-[inherit] [&_svg]:w-4 [&_svg]:h-4">
          <img src="/icons/trash.svg" alt="" width={20} height={20} draggable={false} />
          <h2 id="trash-title">Trash</h2>
        </header>
        {/* Trash, in New app's dialog: what it is for, over its cards. */}
        <p className="trash-note m-0 pt-1 px-2 pb-5 text-muted-foreground">
          {files.length === 0 ? "The Trash is empty. A file you delete can be put back from here." : `Files here are deleted for good after ${TRASH_DAYS} days. A press puts one back.`}
        </p>
        {error && (
          <p className="new-app-problem mt-0 mx-0 mb-2 text-danger" role="alert">
            {error}
          </p>
        )}
        {files.length > 0 && (
          <ul className="new-app-cards grid m-0 pt-3 px-0 pb-0 list-none [&_button]:w-full [&_button]:text-inherit [&_button]:leading-[20px] [&_button]:text-center [&_button:disabled:not([aria-busy])]:opacity-50 @max-[640px]:gap-[20px_12px] grid-cols-[repeat(4,1fr)] gap-[20px_12px] [.app-info_&]:pt-3.5 @max-[640px]:grid-cols-[repeat(3,1fr)] @max-[430px]:grid-cols-[repeat(2,1fr)] [&>li]:relative" aria-label="Deleted files">
            {files.map((t) => {
              const left = daysLeft(t.deleted, now);
              return (
                <li key={t.key} data-file={t.key}>
                  <button type="button" aria-label={`Put back ${t.title}`} onClick={() => restore(t)}>
                    <span className="new-app-card grid place-items-center aspect-[7/5] border border-(color:--start-card-edge) rounded-[10px] [background:var(--start-card)_padding-box] [transition:background-color_80ms_ease-out] [.new-app-cards_button:is(:hover,_:active):not(:disabled)>&]:bg-(color:--start-tile-2) [.new-app-cards_button[aria-busy]>&]:bg-(color:--start-tile-2) [&.new-app-card]:[.new-app-cards_button:focus-visible>&]:bg-(color:--start-tile-3) @max-[430px]:[--icon:56px] [--icon:56px] mb-2.5" aria-hidden>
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
      <button ref={trigger} type="button" className="app-info-more [.app-info_&]:absolute [.app-info_&]:top-1.5 [.app-info_&]:right-1.5 [.app-info_&]:grid [.app-info_&]:place-items-center [.app-info_&]:w-7 [.app-info_&]:h-7 [.app-info_&]:rounded-[50%] [.app-info_&]:text-muted-foreground [.app-info_&]:[transition:background-color_80ms_ease-out] [.app-info_&:is(:hover,_:focus-visible,_[aria-expanded='true'])]:bg-(color:--start-tile-2) can-hover:[.app-info_.new-app-cards>li:not(:hover)>&:not(:focus-visible,_[aria-expanded='true'])]:opacity-0" aria-label={`More for ${file.title}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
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
        <label ref={field} className="app-field [&.shaking]:[animation:field-shake_400ms_ease-in-out] [&_input]:[border:none] [&_input]:[outline:none] [&.app-field]:[&_input]:text-body motion-reduce:[&.shaking]:[animation:none]! [.create-app-name_&]:flex-1 [.create-app-name_&]:min-w-0 flex items-center gap-2 h-9 py-0 px-3.5 border border-border rounded-full bg-background text-muted-foreground cursor-text [transition:border-color_150ms_ease-in-out,box-shadow_150ms_ease-in-out] focus-within:border-focus-line [&.app-field]:data-invalid:border-danger data-invalid:[box-shadow:inset_0_0_0_0.5px_var(--danger)] [&_svg]:flex-none [&_input]:flex-1 [&_input]:min-w-0 [&_input]:h-full [&_input]:p-0 [&_input]:border-none [&_input]:outline-none [&_input]:[background:none] [&_input]:text-foreground [&_input]:[font-family:inherit] [&_input]:[font-style:inherit] [&_input]:leading-[inherit] [&_input]:text-body [&_input]:font-normal [&_input::placeholder]:text-placeholder [&_input::placeholder]:font-normal" data-invalid={error ? "" : undefined}>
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
          <p id="app-field-error" className="app-field-error [.create-app-name+&]:ml-15 mt-1.5 mx-3.5 mb-0 text-ui leading-ui text-danger [animation:field-error-in_150ms_ease-out] motion-reduce:[animation:none]!" role="alert">
            {error}
          </p>
        )}
        <div className={dialogActions}>
          <button type="button" className="ghost" onClick={() => dialog.current?.close()}>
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
