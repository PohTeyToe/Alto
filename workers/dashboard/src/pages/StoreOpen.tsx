// /explore: the person's store opens in a tab of its own, an app they picked or Explore (lib/store-role.ts). With neither, and
// for someone signed out, it is the shell's own page. That page shows, too, until it is known who holds the role, the first
// time Explore is opened on a device (the app is added behind it, for the next time, so nobody waits for a list), and once
// the app didn't open.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { docsLink } from "../../explore/Explore";
import { appLoading, appMessage } from "../components/looks";
import { PageSkeleton } from "../components/SkeletonReveal";
import { openApp } from "../lib/files";
import { openAt } from "../lib/opening";
import { say } from "../lib/say";
import { STORE_WAIT_MS, giveUpStore, storeRole } from "../lib/store-role";
import { getTabs, replaceTab } from "../lib/tabs";
import { STORE_PATH, pageTabAt } from "../lib/tab-ids";
import { Explore } from "./Explore";

/** Explore's tab while it is a page. */
const PAGE = pageTabAt(STORE_PATH)!;

export function StoreOpen() {
  const navigate = useNavigate();
  const store = storeRole.use();
  /** Explore isn't on this device yet: this visit is the page's. */
  const [first, setFirst] = useState(false);
  useEffect(() => {
    // An old link to the docs, which the page follows.
    if (!store || first || docsLink()) return;
    if (!store.app) {
      setFirst(true);
      // One that can't be added now is tried again the next time.
      void storeRole.addOwn().catch(() => {});
      return;
    }
    const { id: appId } = store.app;
    let gone = false;
    const late = setTimeout(giveUpStore, STORE_WAIT_MS);
    void openApp(appId)
      .then((id) => !gone && id && openAt({ id, path: "/" }, (to) => {
        // The page's tab, from before the app was here.
        if (getTabs().includes(PAGE)) replaceTab(PAGE, id);
        navigate(to, { replace: true });
      }))
      .catch((e: unknown) => {
        if (gone) return;
        say(`${store.name} can't open: ${e instanceof Error ? e.message : String(e)}`, true);
        giveUpStore();
      });
    return () => {
      gone = true;
      clearTimeout(late);
    };
    // Its app read again is no second open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store?.did, first]);
  if (!store?.app || first || docsLink()) return <Explore />;
  return (
    <div className={`${appMessage} ${appLoading}`} role="status" aria-label={`Opening ${store.name}`}>
      <PageSkeleton />
    </div>
  );
}
