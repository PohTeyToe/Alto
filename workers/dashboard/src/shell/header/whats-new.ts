import { NEW_TAB_ID } from "../tabs/tab-ids";

/** What is new in Alto, newest first, under Help in its menu (header-menus.tsx): the three last things a person would notice, by their day, and the page of Alto where each is. A new one takes the place of the oldest. */
export const WHATS_NEW: { label: string; day: string; href: string }[] = [
  { label: "Search in a new tab", day: "28 Dec", href: `/apps/${NEW_TAB_ID}` },
  { label: "All files in one Library", day: "28 Dec", href: "/library" },
  { label: "Write in Pages", day: "25 Dec", href: "/a/did:web:alto-os.com:apps:pages" },
];
