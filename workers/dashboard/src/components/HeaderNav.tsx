// Where the shell's pages are named: where one goes places. Alto, at the header's start, is Home, and on a wide screen
// the four others, Agents, Explore, Chat and Library, are beside it in the header's top row (HeaderNav), on every page
// and over an open app. A phone, whose top row has no room for them, has them in a bar at the page's foot (PagesBar),
// and as rows of its menu (NavSidebar.tsx NavMenu), which is there over an open app, where the bar isn't.
import type { MouseEvent, ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { pickedApp, useAssistant } from "../lib/assistant";
import { CHAT_ENTRY } from "../lib/public-apps";
import { useStorePlace } from "../lib/store-role";
import { STORE_PATH } from "../lib/tab-ids";
import { useTabInfo } from "../lib/tabs";
import { useGoHome } from "../lib/use-go-home";
import { PRODUCT_NAME } from "../name";
import { activeAppId } from "../pages/AppView";
import { AgentDots } from "./AgentDots";
import { AltoFace } from "./AltoFace";
import { AppIcon } from "./AppIcon";
import { Icon } from "./Icon";

type Page = { href: string; name: string; media: ReactNode; selected: boolean; badge?: string };

/** The shell's pages, in their order. */
export function usePages(): Page[] {
  const { pathname } = useLocation();
  const assistant = useAssistant();
  const store = useStorePlace();
  const front = useTabInfo(activeAppId(pathname) ?? "");
  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  /** Whether the tab in front is this app itself, not a file of it. */
  const inFront = (did: string | undefined) => !!did && front?.app?.did === did && !front.file;
  return [
    { href: "/agents", name: "Agents", media: <Icon name="robot-01" />, selected: at("/agents"), badge: "Beta" },
    // An app that is the store is this page, with its own icon.
    { href: STORE_PATH, name: store.name, media: store.did ? <AppIcon name={store.name} icon={store.icon} appKey={store.appKey} /> : <Icon name="discover-circle" />, selected: pathname === STORE_PATH || inFront(store.did) },
    // A new conversation with the assistant, which makes apps: the agent's two dots. While /chat is Alto's own chat, that is what it opens, whatever app is picked.
    { href: "/chat", name: CHAT_ENTRY && pickedApp(assistant) ? assistant!.name : "Chat", media: <AgentDots />, selected: at("/chat") || inFront(assistant?.did) },
    { href: "/library", name: "Library", media: <Icon name="library" />, selected: at("/library") },
  ];
}

// One of them: 32px, the sidebar's row in a line (alto-ui/kit/sidebar.css .sidebar-item), quiet until it is where the person is or the pointer or the keyboard is on it.
const item =
  "flex-none flex items-center gap-1.5 h-8 px-2.5 rounded-[14px] text-kit-ink-2 text-ui leading-ui no-underline outline-none select-none [--icon:16px] [&>svg]:flex-none [&_.icon-tile]:rounded-xs [transition:background-color_120ms_ease-out,color_120ms_ease-out] [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,var(--kit-hover)_70%,transparent)] [&:is(:hover,:focus-visible)]:text-kit-ink aria-[current=page]:bg-kit-hover! aria-[current=page]:text-kit-ink";

/** A link, so it opens in a new browser tab as one does. */
function useGo() {
  const navigate = useNavigate();
  return (href: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };
}

/**
 * Alto, at the header's start, which is Home, and after it on a wide screen the shell's pages, each a picture and its
 * name. On a phone Alto is as high as the buttons beside it, and in the narrowest its face alone; the pages are in the
 * bar at the page's foot there (PagesBar).
 */
export function HeaderNav({ onHome }: { onHome: boolean }) {
  const goHome = useGoHome();
  const go = useGo();
  const pages = usePages();
  return (
    <nav className="header-nav flex-none flex items-center gap-0.5" aria-label={PRODUCT_NAME}>
      <a href="/" className={`${item} max-desk:h-9 pl-1.5 max-[359px]:pr-1.5 [&&]:text-kit-ink`} aria-label={`${PRODUCT_NAME}: Home`} aria-current={onHome ? "page" : undefined} onClick={goHome} draggable={false}>
        <AltoFace size={20} />
        <span className="max-[359px]:hidden">{PRODUCT_NAME}</span>
      </a>
      {pages.map((p) => (
        <a key={p.href} href={p.href} className={`${item} max-desk:hidden`} aria-current={p.selected ? "page" : undefined} onClick={go(p.href)} draggable={false}>
          {p.media}
          {p.name}
          {p.badge && <span className="sidebar-badge">{p.badge}</span>}
        </a>
      ))}
    </nav>
  );
}

/**
 * A phone's pages' bar, at the foot of every page of the shell, where Home's dock was (Layout.tsx puts it there, and
 * keeps the page clear of it). It is drawn as a tab bar is: one pane of glass, as the
 * shell's menus are, and in it each page a picture over its name, 72px by 48, the one the person is at filled. Agents'
 * Beta is a small badge at its picture's corner. `end`: what stands after the pages, past a line: the assistant's
 * face. It is as wide as the screen and the pages share it evenly.
 */
export function PagesBar({ end }: { end?: ReactNode }) {
  const go = useGo();
  const pages = usePages();
  return (
    <nav className="pages-bar pointer-events-auto flex items-center gap-0.5 max-w-full p-1.5 rounded-[22px] bg-(color:--kit-glass) [backdrop-filter:var(--kit-menu-blur)] [-webkit-backdrop-filter:var(--kit-menu-blur)] shadow-kit-pill max-desk:w-full" aria-label="Pages">
      {pages.map((p) => (
        <a
          key={p.href}
          href={p.href}
          className="flex-none flex flex-col items-center justify-center gap-0.5 w-18 h-12 max-desk:flex-1 max-desk:w-auto max-desk:min-w-0 rounded-[16px] text-kit-ink-2 text-[length:11px] leading-[14px] no-underline outline-none select-none [transition:background-color_120ms_ease-out,color_120ms_ease-out] [&:is(:hover,:focus-visible)]:bg-[color-mix(in_srgb,var(--kit-hover)_70%,transparent)] [&:is(:hover,:focus-visible)]:text-kit-ink aria-[current=page]:bg-kit-hover! aria-[current=page]:text-kit-ink"
          aria-current={p.selected ? "page" : undefined}
          onClick={go(p.href)}
          draggable={false}
        >
          {/* Its picture at 20px, whatever it is: an icon, the agent's two dots, an app's own. */}
          <span className="relative flex-none grid place-items-center size-5 [--icon:20px] [&>svg]:size-5 [&>.agent-dots]:scale-125 [&_.icon-tile]:rounded-xs">
            {p.media}
            {p.badge && <span className="sidebar-badge absolute -top-1.5 left-[calc(100%_-_2px)] px-1! text-[length:9px]! leading-3!">{p.badge}</span>}
          </span>
          <span className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap">{p.name}</span>
        </a>
      ))}
      {end && (
        <>
          <span className="flex-none self-center w-px h-6 mx-1 bg-border" aria-hidden />
          {end}
        </>
      )}
    </nav>
  );
}
