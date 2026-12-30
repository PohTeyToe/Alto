// Which of the two pages is open: the components, or everything about Alto (#alto), and there one of its docs
// (#alto/<slug>, #alto/<slug>/<heading>). The address's hash, so each can be linked to and Back works.
import { useSyncExternalStore } from "react";
import { listen, tell } from "../full";

const START = "#alto";
const now = () => (location.hash === START || location.hash.startsWith(`${START}/`) ? location.hash : "");

export const altoHref = (slug?: string, heading?: string) => [START, slug, heading].filter(Boolean).join("/");

export function useAltoPage(): { open: boolean; slug?: string; heading?: string } {
  const hash = useSyncExternalStore(listen, now);
  const [, slug, heading] = hash.split("/");
  return { open: !!hash, slug: slug || undefined, heading: heading || undefined };
}

export type Page = "components" | "alto";
export function openPage(page: Page) {
  history.pushState(null, "", page === "alto" ? START : location.pathname + location.search);
  tell();
}
