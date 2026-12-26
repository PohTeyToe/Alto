// Where the shell's pages are named. Alto, at the header's start, is Home (HeaderNav). The others, Agents, Explore and
// Library, each open as a tab (lib/tab-ids.ts PAGE_TABS), so the strip is where an open one shows; they are picked
// from a new tab's page (start/NewTabPane.tsx), and from a phone's menu (NavSidebar.tsx NavMenu). They are named in
// one place only at a time: never as a link beside their own tab. Chat is not one of them: it opens in a tab too, and
// the assistant's face has it.
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { useStorePlace } from "../lib/store-role";
import { STORE_PATH } from "../lib/tab-ids";
import { useTabInfo } from "../lib/tabs";
import { useGoHome } from "../lib/use-go-home";
import { PRODUCT_NAME } from "../name";
import { activeAppId } from "../pages/AppView";
import { AltoFace } from "./AltoFace";
import { AppIcon } from "./AppIcon";
import { Icon } from "./Icon";

type Page = { href: string; name: string; media: ReactNode; selected: boolean; badge?: string };

/** The shell's pages, in their order. */
export function usePages(): Page[] {
  const { pathname } = useLocation();
  const store = useStorePlace();
  const front = useTabInfo(activeAppId(pathname) ?? "");
  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  /** Whether the tab in front is this app itself, not a file of it. */
  const inFront = (did: string | undefined) => !!did && front?.app?.did === did && !front.file;
  return [
    { href: "/agents", name: "Agents", media: <Icon name="robot-01" />, selected: at("/agents"), badge: "Beta" },
    // An app that is the store is this page, with its own icon.
    { href: STORE_PATH, name: store.name, media: store.did ? <AppIcon name={store.name} icon={store.icon} appKey={store.appKey} /> : <Icon name="discover-circle" />, selected: pathname === STORE_PATH || inFront(store.did) },
    { href: "/library", name: "Library", media: <Icon name="library" />, selected: at("/library") },
  ];
}

// One of them: 32px, the sidebar's row in a line (alto-ui/kit/sidebar.css .sidebar-item), quiet until it is where the person is or the pointer or the keyboard is on it.
const item =
  "flex-none flex items-center gap-1.5 h-8 px-2.5 rounded-[14px] text-kit-ink-2 text-ui leading-ui no-underline outline-none select-none [--icon:16px] [&>svg]:flex-none [&_.icon-tile]:rounded-xs [transition:background-color_120ms_ease-out,color_120ms_ease-out] [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,var(--kit-hover)_70%,transparent)] [&:is(:hover,:focus-visible)]:text-kit-ink aria-[current=page]:bg-kit-hover! aria-[current=page]:text-kit-ink";

/** Alto, at the header's start, which is Home. On a phone as high as the buttons beside it; `face`: its face alone, which leaves the row to the bar (AddressBar.tsx). */
export function HeaderNav({ onHome, face }: { onHome: boolean; face?: boolean }) {
  const goHome = useGoHome();
  return (
    <a href="/" className={`header-nav ${item} max-desk:h-9 pl-1.5 ${face ? "pr-1.5" : ""} [&&]:text-kit-ink`} aria-label={`${PRODUCT_NAME}: Home`} aria-current={onHome ? "page" : undefined} onClick={goHome} draggable={false}>
      <AltoFace size={20} />
      {!face && <span>{PRODUCT_NAME}</span>}
    </a>
  );
}
