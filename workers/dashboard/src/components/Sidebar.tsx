import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { PanelSheet, Split, useIsMobile } from "./Panels";

const AltoChat = lazy(() => import("./AltoChat"));

const KEY = "alto:sidebar";
const TOGGLE = "alto:toggle-chat";
/** As wide as a right panel when it opens, and its smallest and largest. */
const SIZE = ["24rem", "16rem", "42rem"] as const;

/** Opens the sidebar, or closes it, from anywhere in the shell: Alto's face on Home. */
export const toggleChat = () => void window.dispatchEvent(new Event(TOGGLE));

/**
 * Where the chat is. It opens over the page (`popup`: a floating panel in the bottom right corner, or on a phone a
 * sheet from the right), and from there a wide screen can put it in the sidebar instead (`dock`), where it stays, kept
 * for this device, until it is closed.
 */
export function useSidebar() {
  const phone = useIsMobile();
  const [kept, setKept] = useState(() => localStorage.getItem(KEY) === "open");
  const [popup, setPopup] = useState(false);
  const panel = kept && !phone;
  const open = panel || popup;
  /** The sidebar itself: `dock` opens it, a drag past its smallest closes it. */
  const set = (next: boolean) => {
    localStorage.setItem(KEY, next ? "open" : "closed");
    setKept(next);
  };
  const close = () => {
    setPopup(false);
    if (panel) set(false);
  };
  const toggle = () => (open ? close() : setPopup(true));
  useEffect(() => {
    window.addEventListener(TOGGLE, toggle);
    return () => window.removeEventListener(TOGGLE, toggle);
  });
  const dock = () => {
    setPopup(false);
    set(true);
  };
  return { open, panel, popup, phone, set, close, dock, toggle };
}

/**
 * The shell in panels (Panels.tsx): the header and the page (`children`), and the sidebar along their end, which is
 * the chat with Alto (AltoChat.tsx) once it is docked there. A drag of the line between them sizes it, and one past
 * its smallest closes it. Until then the chat floats over the page's bottom right corner, in a panel whose header has
 * the button that docks it; Escape closes that. On a phone it is a sheet. The chat is loaded when it first opens, and stays from then on.
 */
export function WithSidebar({ sidebar, children }: { sidebar: ReturnType<typeof useSidebar>; children: ReactNode }) {
  const { open, panel, popup, phone, set, close, dock } = sidebar;
  const [ever, setEver] = useState(open);
  if (open && !ever) setEver(true);
  /** The pane the chat is in: the sidebar, the floating panel or the sheet. */
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <>
      <Split id="shell" at="right" size={SIZE} open={panel} onOpenChange={(next) => !phone && set(next)} side={<aside className="sidebar" aria-label="Chat" ref={panel ? setSlot : undefined} />}>
        {children}
      </Split>
      {phone && (
        <PanelSheet side="right" label="Chat" open={popup} onClose={close}>
          <div className="sidebar" ref={setSlot} />
        </PanelSheet>
      )}
      {popup && !phone && !panel && (
        <div
          className="chat-float"
          role="dialog"
          aria-label="Chat"
          ref={setSlot}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || e.defaultPrevented) return;
            e.preventDefault();
            close();
          }}
        />
      )}
      {ever && (
        <Suspense fallback={null}>
          <AltoChat slot={slot} open={open} onClose={close} closeIcon={panel ? "sidebar-right" : "cancel-01"} onDock={popup && !phone ? dock : undefined} />
        </Suspense>
      )}
    </>
  );
}
