// A small browser: tabs, a bar and the page under them. After Base's WebPreview.
import { Add01Icon, ArrowLeft02Icon, ArrowRight02Icon, CursorRectangleSelection01Icon, Globe02Icon, ReloadIcon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { composing } from "../keys";
import { cx, IconButton, selectAll } from "./index";
import { Icon } from "./icons";
import { TabStrip, type StripTab } from "./tabs";

/**
 * It draws the browser, and the app has the pages: `children` is the one that is open, an iframe or the app's own, and each
 * `on` is asked for by its button. Without `onBack` or `onForward` there is nowhere to go, and that button is gray. `address`:
 * where it is, which can be typed over. A tab's `icon` is the mark of a
 * brand's site, or its `media` the site's own icon in an `img`; with neither it has a globe. `onPick`: Annotate is there, and hears the part of the page that was pressed while it
 * is on. That is for a page drawn here: what is in an iframe is its own. `actions`: what else is in the bar, each an `IconButton` in a `.pill`.
 * Without an `address` there is no bar, as for a tab that isn't a page. `add`: a plus of the app's own after the tabs, such as
 * one with a menu, for `onNewTab`. `end`: what is across from the tabs, each an `IconButton`.
 */
export function WebPreview({ tabs, tab, address, onTab, onCloseTab, onNewTab, onGo, onBack, onForward, onReload, onPick, actions, add, end, className, children }: {
  tabs: StripTab[];
  tab: string;
  address?: string;
  onTab: (id: string) => void;
  onCloseTab?: (id: string) => void;
  onNewTab?: () => void;
  onGo: (address: string) => void;
  onBack?: () => void;
  onForward?: () => void;
  onReload: () => void;
  onPick?: (element: Element) => void;
  actions?: ReactNode;
  add?: ReactNode;
  end?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div className={cx("web", className)} onKeyDown={(e) => e.key === "Escape" && picking && (e.stopPropagation(), setPicking(false))}>
      <div className="web-tabs">
        <TabStrip label="Tabs" tabs={tabs.map((t) => (t.icon || t.media || t.waiting ? t : { ...t, icon: Globe02Icon }))} value={tab} onChange={onTab} onClose={onCloseTab} add={add ?? (onNewTab && <IconButton icon={Add01Icon} label="New tab" onClick={onNewTab} />)} />
        {end}
      </div>
      {address !== undefined && <div className="web-bar">
        <div className="pill">
          <IconButton icon={ArrowLeft02Icon} label="Go back" disabled={!onBack} onClick={onBack} />
          <IconButton icon={ArrowRight02Icon} label="Go forward" disabled={!onForward} onClick={onForward} />
          <span className="pill-line" />
          <IconButton icon={ReloadIcon} label="Reload" onClick={onReload} />
        </div>
        {onPick && (
          <button type="button" className="pill is-words web-pick" aria-label="Annotate" aria-pressed={picking} onClick={() => setPicking(!picking)}>
            <Icon name={CursorRectangleSelection01Icon} size={16} />
            <span>Annotate</span>
          </button>
        )}
        <Address key={`${tab} ${address}`} address={address} onGo={onGo} />
        {actions}
      </div>}
      <div className="web-page" role="tabpanel" aria-label={tabs.find((t) => t.id === tab)?.label}>
        {picking && onPick ? <Picking onPick={onPick}>{children}</Picking> : <div className="web-view">{children}</div>}
      </div>
    </div>
  );
}

function Address({ address, onGo }: { address: string; onGo: (address: string) => void }) {
  const [text, setText] = useState(address);
  return (
    <form
      className="pill web-address"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onGo(text.trim());
      }}
    >
      <input
        aria-label="Address"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onMouseDown={selectAll}
        onFocus={(e) => e.target.select()}
        onBlur={() => setText(address)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || composing(e) || text === address) return;
          e.stopPropagation();
          setText(address);
        }}
      />
    </form>
  );
}

/** The page while a part of it is being picked: what is under the pointer, or has the focus, has a frame, and a press takes it and does nothing else. */
function Picking({ onPick, children }: { onPick: (element: Element) => void; children: ReactNode }) {
  const view = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState<Element>();
  const [box, setBox] = useState<CSSProperties>();
  useEffect(() => {
    if (!on) return setBox(undefined);
    const self = view.current!;
    const measure = () => {
      const [from, at] = [self.getBoundingClientRect(), on.getBoundingClientRect()];
      setBox({ left: at.left - from.left + self.scrollLeft, top: at.top - from.top + self.scrollTop, width: at.width, height: at.height });
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(on);
    return () => sizes.disconnect();
  }, [on]);
  const over = (target: EventTarget) => setOn(target === view.current ? undefined : (target as Element));
  const stop = (e: MouseEvent) => (e.preventDefault(), e.stopPropagation());
  return (
    <div
      ref={view}
      className="web-view is-picking"
      onPointerOver={(e) => over(e.target)}
      onPointerLeave={() => setOn(undefined)}
      onFocus={(e) => over(e.target)}
      onMouseDownCapture={stop}
      onClickCapture={(e) => {
        stop(e);
        if (e.target !== view.current) onPick(e.target as Element);
      }}
    >
      {children}
      {box && <span className="web-frame" style={box} aria-hidden />}
    </div>
  );
}
