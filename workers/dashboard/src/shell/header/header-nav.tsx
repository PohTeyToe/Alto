// Where the shell's pages are named. Home is the first tab, always there (layout.tsx HomeTab). The
// others are Explore and Agents, which open as tabs (shell/tabs/tab-ids.ts PAGE_TABS), and Library, an app, which opens in its own
// (pages/browse-open.tsx), so the strip is where each shows while it is open; they are picked in the sidebar, under New,
// from a phone's menu (both nav-sidebar.tsx), and Explore from a new tab's page too (shell/tabs/new-tab-pane.tsx). Chat is not
// one of them: it opens in a tab too, and the assistant's face has it.
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { useStorePlace } from "../../lib/store-role";
import { isBrowseApp } from "../../lib/public-apps";
import { LIBRARY_PATH, PAGE_TABS, STORE_PATH } from "../tabs/tab-ids";
import { useTabInfo } from "../tabs/tabs";
import { activeAppId } from "../tabs/navigation/addresses";
import { AppIcon } from "../../components/app-icon";
import { Icon } from "../../components/icon";

type Page = { href: string; name: string; media: ReactNode; selected: boolean; badge?: string };

/** The shell's pages, in their order. */
export function usePages(): Page[] {
  const { pathname } = useLocation();
  const store = useStorePlace();
  const front = useTabInfo(activeAppId(pathname) ?? "");
  /** Whether the tab in front is this app itself, not a file of it. */
  const inFront = (did: string | undefined) => !!did && front?.app?.did === did && !front.file;
  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return [
    // An app that is the store is this page, with its own icon.
    { href: STORE_PATH, name: store.name, media: store.did ? <AppIcon name={store.name} icon={store.icon} appKey={store.appKey} /> : <Icon name="discover-circle" />, selected: pathname === STORE_PATH || inFront(store.did) },
    { href: LIBRARY_PATH, name: "Library", media: <Icon name="library" />, selected: at(LIBRARY_PATH) || (isBrowseApp(front?.app?.did) && !front?.file) },
    // Note from Ellie (Dec 28, 2026): I want Agents here while I'm designing, because I'm trying to design all the pages
    // consistently, and it's easiest when everything's in the same sidebar.
    { href: PAGE_TABS["page-agents"]!, name: "Agents", media: <Icon name="robot-01" />, selected: at(PAGE_TABS["page-agents"]!), badge: "Beta" },
  ];
}
