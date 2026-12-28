/** What More has (components/MorePanel.tsx), each a tab across its top. */
export const MORE_VIEWS = [
  { id: "tabs", label: "Tabs" },
  { id: "customize", label: "Customize" },
  { id: "settings", label: "Settings" },
] as const;
export type MoreView = (typeof MORE_VIEWS)[number]["id"];

export const OPEN_MORE = "alto:open-more";
/** Opens More, beside the page that is open, at `view`. `earlier`: at Customize's way back to the earlier Home. */
export const openMore = (view: MoreView, earlier?: boolean) => void window.dispatchEvent(new CustomEvent(OPEN_MORE, { detail: { view, earlier } }));
