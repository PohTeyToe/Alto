import { useSyncExternalStore } from "react";
import { docPath, type Doc } from "./doc-list";

function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

// The outline still works when an article fails. Carry the latest known section into a new tab,
// leaving the original shell and its other work in place.
export function FreshDocLink({ doc, children }: { doc?: Doc; children: string }) {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const section = doc?.headings.some((heading) => "#" + heading.id === hash) ? hash : "";
  return <a href={doc ? docPath(doc) + section : "/docs"} target="_blank" rel="noopener">{children}</a>;
}
