// The person's files as a page shows them while their hosts answer: Search, App info, the assistant's files menu.
import { useEffect, useState } from "react";
import { watchListing } from "./partial-results";
import { filesSoFar, keepingFiles, type FileTree, type ListingState } from "./tree";
import { filesNow, keepFiles, keptFiles } from "./kept-files";
import { onLiveFilesChanged } from "../livefile/records";
import { askHostsAgain } from "../../runtime/live-workers/hosts";
import { onHostsChanged } from "../../runtime/live-workers/saved-hosts";

/** All that shows of a listing but its apps, which are new objects once one changed. */
const words = (t: FileTree) => JSON.stringify([t.files, t.folders, [...t.states], t.silentApps], (key, v: unknown) => (key === "app" ? undefined : v));
const same = (a: FileTree, b: FileTree) => a.files.length === b.files.length && a.files.every((f, i) => f.app === b.files[i]!.app) && words(a) === words(b);

/**
 * The files as they were last known (kept-files.ts), at once, then as each host answers and whenever they change;
 * undefined until there is something to show, and while not `on`. The person opened the page, so hosts that just ran out
 * of time are asked again.
 */
export function useFiles(on = true): FileTree | Error | undefined {
  const [tree, setTree] = useState<FileTree | Error | undefined>(() => (on ? filesNow() : undefined));
  useEffect(() => {
    if (!on) return;
    askHostsAgain();
    let was: FileTree | undefined;
    let over = false;
    const show = (now: FileTree) => {
      if (over || (was && same(was, now))) return;
      was = now;
      setTree(now);
    };
    let asked = false;
    const { refresh, stop } = watchListing(
      async () => {
        if (asked) return filesSoFar();
        asked = true;
        const kept = await keptFiles().catch(() => undefined);
        if (!kept) return filesSoFar();
        show(kept);
        // With those shown nothing waits for the hosts: what this device knows is right at once, and they come after.
        return filesSoFar(true, 0);
      },
      (t) => {
        const now = keepingFiles(t, was);
        keepFiles(now);
        show(now);
      },
      (e) => setTree(e instanceof Error ? e : new Error(String(e))),
    );
    const offFiles = onLiveFilesChanged(refresh);
    const offHosts = onHostsChanged(refresh);
    return () => {
      over = true;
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
