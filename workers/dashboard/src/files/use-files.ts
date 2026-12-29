// The person's files as a page shows them while their hosts answer: Search, App info, the assistant's files menu.
import { useEffect, useState } from "react";
import { watchListing } from "./listing/partial-results";
import { filesSoFar, keepingFiles, type FileTree, type ListingState } from "./listing/tree";
import { onLiveFilesChanged } from "../lib/live-files";
import { askHostsAgain } from "../runtime/live-workers/hosts";
import { onHostsChanged } from "../runtime/live-workers/saved-hosts";

/**
 * The files so far, again as each host answers and whenever they change; undefined until there is something to show, and
 * while not `on`. The person opened the page, so hosts that just ran out of time are asked again.
 */
export function useFiles(on = true): FileTree | Error | undefined {
  const [tree, setTree] = useState<FileTree | Error>();
  useEffect(() => {
    if (!on) return;
    askHostsAgain();
    const { refresh, stop } = watchListing(
      filesSoFar,
      (t) => setTree((was) => keepingFiles(t, was instanceof Error ? undefined : was)),
      (e) => setTree(e instanceof Error ? e : new Error(String(e))),
    );
    const offFiles = onLiveFilesChanged(refresh);
    const offHosts = onHostsChanged(refresh);
    return () => {
      stop();
      offFiles();
      offHosts();
      setTree(undefined);
    };
  }, [on]);
  return tree;
}

/** The hosts whose files aren't all in the tree, for this reason. */
export const hostsThat = (tree: Pick<FileTree, "states"> | undefined, state: ListingState) => [...(tree?.states ?? [])].flatMap(([host, s]) => (s === state ? [host] : []));
