// Where the shell's pages are named. Home, which is Alto, is the first tab, always there (Layout.tsx HomeTab). The
// other, Explore, opens as a tab (tabs/tab-ids.ts PAGE_TABS), so the strip is where it shows while it is open; it is
// picked in the sidebar, under New, from a phone's menu (both NavSidebar.tsx), and from a new tab's page
// (start/NewTabPane.tsx). Two more open in a tab and are not listed here: Chat, which the assistant's face has, and
// Agents, which is in Settings (Settings.tsx AgentsSection).
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { useStorePlace } from "../lib/store-role";
import { STORE_PATH } from "../tabs/tab-ids";
import { useTabInfo } from "../tabs/tabs";
import { activeAppId } from "../tabs/navigation/addresses";
import { AppIcon } from "./AppIcon";
import { Icon } from "./Icon";

type Page = { href: string; name: string; media: ReactNode; selected: boolean };

/** The shell's pages, in their order. */
export function usePages(): Page[] {
  const { pathname } = useLocation();
  const store = useStorePlace();
  const front = useTabInfo(activeAppId(pathname) ?? "");
  /** Whether the tab in front is this app itself, not a file of it. */
  const inFront = (did: string | undefined) => !!did && front?.app?.did === did && !front.file;
  return [
    // An app that is the store is this page, with its own icon.
    { href: STORE_PATH, name: store.name, media: store.did ? <AppIcon name={store.name} icon={store.icon} appKey={store.appKey} /> : <Icon name="discover-circle" />, selected: pathname === STORE_PATH || inFront(store.did) },
  ];
}
