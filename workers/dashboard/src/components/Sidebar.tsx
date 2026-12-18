import { useState, type ReactNode } from "react";
import { IconButton } from "./Button";
import { PanelBody, PanelHeader, PanelSheet, Split, useIsMobile } from "./Panels";
import { PRODUCT_NAME } from "../name";

const KEY = "appos:sidebar"; // stored under its name from before the Alto rename, so it stays
/** As wide as the design system's sidebar when it opens, and a panel's smallest and largest. */
const SIZE = ["16rem", "12rem", "24rem"] as const;

/**
 * Whether the sidebar is open, kept for this device. On a phone it is a sheet, which is apart from that and starts
 * away, so it is never up by itself on the way down from a wide screen.
 */
export function useSidebar() {
  const phone = useIsMobile();
  const [kept, setKept] = useState(() => localStorage.getItem(KEY) === "open");
  const [sheet, setSheet] = useState(false);
  if (!phone && sheet) setSheet(false);
  const open = phone ? sheet : kept;
  const set = (next: boolean) => {
    if (phone) return setSheet(next);
    localStorage.setItem(KEY, next ? "open" : "closed");
    setKept(next);
  };
  return { open, phone, set, toggle: () => set(!open) };
}

/** The header's first bar while the sidebar is away: opens it. Open, the sidebar's own header has the button that closes it. */
export function SidebarToggle({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="float-bar sidebar-toggle">
      <IconButton label="Open sidebar" tip="Open sidebar" icon="sidebar-left" aria-expanded={false} onClick={onOpen} />
    </div>
  );
}

/**
 * The shell in panels (Panels.tsx): the sidebar along its start, and the header and the page (`children`) beside it. A
 * drag of the line between them sizes it, and one past its smallest closes it. On a phone it is a sheet over the page.
 * Its header is a panel's: its title, and the button that closes it at the end.
 */
export function WithSidebar({ sidebar, children }: { sidebar: ReturnType<typeof useSidebar>; children: ReactNode }) {
  const { open, phone, set } = sidebar;
  const close = (icon: "sidebar-left" | "cancel-01") => (
    <IconButton label="Close sidebar" tip="Close sidebar" icon={icon} className="panel-toggle" onClick={() => set(false)} />
  );
  return (
    <>
      <Split
        id="shell"
        size={SIZE}
        open={open && !phone}
        onOpenChange={(next) => !phone && set(next)}
        side={
          <aside className="sidebar" aria-label="Sidebar">
            <PanelHeader title={PRODUCT_NAME} end={close("sidebar-left")} />
            <PanelBody />
          </aside>
        }
      >
        {children}
      </Split>
      {phone && <PanelSheet side="left" label="Sidebar" header={PRODUCT_NAME} close={close("cancel-01")} open={open} onClose={() => set(false)} />}
    </>
  );
}
