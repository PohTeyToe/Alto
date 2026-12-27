import { useEffect, useMemo, useState } from "react";
import { copyOf } from "../../app-moves";
import type { InShell } from "../../explore/Explore";
import type { App } from "../../explore/AppDetails";
import { listApps, onAppsChanged, type AppSummary } from "./apps";
import { mine as added } from "./brought";
import { loadCatalog, loadUnpublished, storeApp, type CatalogApp } from "./catalog";
import { useAccount } from "./cloud";
import { addedByPerson } from "./first-open";
import { say } from "./say";
import { rowsBeside } from "./store-lists";
import { useOpenApp } from "./use-open-app";

const failed = (e: unknown) => say(e instanceof Error ? e.message : String(e), true);

/**
 * The store behind the page's list, signed in: an app's + adds it to the person's apps, right there, and says so; one that
 * is here has a tick, which opens it. Undefined for a guest, whose + goes to Home or to sign-in as on the landing page.
 * The page's own list is everyone's. What only the team sees is among it for whoever may read it, marked (lib/store-lists.ts).
 */
export function useStore(): InShell["store"] {
  const signedIn = useAccount().status === "signed-in";
  const { launch } = useOpenApp(failed);
  const [catalog, setCatalog] = useState<CatalogApp[]>();
  const [unpublished, setUnpublished] = useState<CatalogApp[]>([]);
  const [mine, setMine] = useState<AppSummary[]>([]);
  /** The apps being added now, by their DIDs. */
  const [adding, setAdding] = useState<string[]>([]);
  useEffect(() => {
    if (!signedIn) return;
    let stale = false;
    // Neither is told of here: a + that needs the catalog reads it again, and says why it can't.
    void loadCatalog().then((list) => !stale && setCatalog(list), () => {});
    void loadUnpublished().then((list) => !stale && setUnpublished(list), () => {});
    const read = () => void listApps().then((list) => !stale && setMine(added(list)), () => {});
    read();
    const off = onAppsChanged(read);
    return () => {
      stale = true;
      off();
      setCatalog(undefined);
      setUnpublished([]);
    };
  }, [signedIn]);
  const more = useMemo(() => rowsBeside(catalog ?? [], unpublished, mine), [catalog, unpublished, mine]);
  if (!signedIn) return undefined;
  const entry = (list: CatalogApp[], did: string) => [...list, ...unpublished].find((c) => c.id === did);
  const add = async ({ did, name }: App) => {
    if (adding.includes(did)) return;
    setAdding((dids) => [...dids, did]);
    say(`Adding ${name}…`);
    try {
      const c = entry(catalog ?? (await loadCatalog()), did);
      if (!c) throw new Error(`${name} isn't open to your account yet.`);
      // Theirs from now on, also when a link had brought it here.
      await addedByPerson((await storeApp(c)).id);
      say(`${name} added`);
    } catch (e) {
      failed(e);
    } finally {
      setAdding((dids) => dids.filter((d) => d !== did));
    }
  };
  return {
    more,
    catalog: catalog && "/apps/catalog.json",
    adding: ({ did }) => adding.includes(did),
    has: ({ did }) => !!copyOf(mine, did),
    add: (app) => void add(app),
    open: ({ did }) => void launch(copyOf(mine, did)!.id),
  };
}
